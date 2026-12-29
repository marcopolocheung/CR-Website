// Manager page. Entered values live only in the form; nothing goes into browser storage.
// Routes and document titles never hold names, because the browser keeps both in its history.
const MAX_UPLOAD = 10 * 1024 * 1024
const PAGE_NAMES = { rules: 'Rules and time clock', alcohol: 'Serving alcohol', uniform: 'Uniform agreement', cashier: 'Cashier contract' }
const KIND_NAMES = { packet: 'Packet', w4: 'W-4 scan', id: 'ID copy', other: 'Other file' }
const STATUS_NAMES = { ready: ['Ready for review', 'i-warning'], waiting: ['Waiting for the new hire', 'i-clock'], complete: ['Complete', 'i-check'] }
const ACTIONS = {
  create: 'Created the packet', link: 'Made a new link', revoke: 'Canceled the link', submit: 'Submitted the packet', notify_failed: 'Email notice was not sent',
  view: 'Viewed this page', open: 'Opened a file', upload: 'Uploaded a file', file_delete: 'Deleted a file', complete: 'Marked complete',
  end: 'Recorded the employment end date', delete: 'Deleted the packet',
}
const MESSAGES = {
  signin: 'Your sign-in ended. Reload to sign in again.',
  offline: 'No answer from the server. Check the connection and try again.',
  unavailable: 'The server could not finish this. Try again in a minute.',
  not_found: 'This is no longer here. It may have been deleted.',
  conflict: 'This packet changed since the page loaded. Reload to see it as it is now.',
  delete_unfinished: 'A file arrived during the deletion. The earlier files are already erased. Choose Delete packet again to finish.',
  invalid: 'The server did not accept these entries. Check them and try again.',
  too_large: 'This file is over 10 MB. Scan it at a lower quality or split it.',
  bad_type: 'This file is not a real PDF, JPEG or PNG. Save it again as one of those types.',
}
const HEIC = 'This is an HEIC photo, the usual iPhone type, and it cannot be uploaded. Save it as a JPEG or PDF first. On an iPhone, Settings > Camera > Formats > Most Compatible makes new photos JPEG.'
const NO_DETAILS = 'Do not put personal details here. The activity log keeps this text permanently.'

const view = document.getElementById('view'), statusLine = document.getElementById('status')
let visit = 0 // goes up on every page change, so a late answer cannot draw over a newer page
let firstVisit = true
let nextStatus = '' // said after the next page change
let fresh = null // { id, link, qr, expiresAt }: shown once, forgotten on leaving the packet
let ticks = { id: undefined, names: new Set() } // review ticks survive the redraw after an upload
const uploadIds = new Map() // the same file tried again keeps its operation id

/* ---------- Building blocks ---------- */
function h(tag, props, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else node.setAttribute(key, value === true ? '' : value)
  }
  node.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false))
  return node
}
function icon(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  use.setAttribute('href', `#${id}`)
  svg.append(use)
  return svg
}
const outside = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text)
const button = (text, onclick, kind = 'btn') => h('button', { type: 'button', class: kind, onclick }, text)
const submitButton = (text, kind = 'btn btn-primary') => h('button', { type: 'submit', class: kind }, text)
const heading = text => h('h1', { tabindex: '-1' }, text)
const back = () => h('p', {}, h('a', { class: 'link', href: '#/' }, 'All packets'))
const section = (title, ...content) => h('section', { class: 'stack section' }, h('h2', {}, title), ...content)
const say = text => { statusLine.textContent = text }
function show(title, ...content) {
  document.title = title
  view.replaceChildren(...content.filter(Boolean))
}

const dayFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })
const timeFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' })
const day = date => dayFormat.format(new Date(`${date}T00:00:00Z`))
const time = at => timeFormat.format(new Date(at))
const size = bytes => bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`
const linkState = hire => !hire.linkExpiresAt ? 'No working link'
  : new Date(hire.linkExpiresAt) <= new Date() ? 'Link expired' : `Link expires ${time(hire.linkExpiresAt)}`

/* ---------- Server ---------- */
class Failed extends Error {
  constructor(code, fields = []) { super(code); this.code = code; this.fields = fields }
}
async function api(path, options) {
  let response
  try { response = await fetch(path, { redirect: 'manual', cache: 'no-store', ...options }) } catch { throw new Failed('offline') }
  if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403) throw new Failed('signin')
  // An HTML answer comes from the login service, except when the server itself is down.
  if (!response.headers.get('Content-Type')?.includes('json')) throw new Failed(response.status >= 500 ? 'unavailable' : 'signin')
  let data
  try { data = await response.json() } catch { throw new Failed('offline') }
  if (!response.ok) throw new Failed(data.error, data.fields)
  return data
}
const post = (path, body) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const message = error => MESSAGES[error.code] ?? MESSAGES.unavailable

/* ---------- Forms ---------- */
let fieldCount = 0
/** A labelled control named by the server's field path. `error` is the message for any problem with it. */
function field({ label, hint, error, tag = 'input', options = [], value, ...props }) {
  const id = `f${++fieldCount}`, check = props.type === 'checkbox'
  const control = h(tag, { id, 'data-error': error, 'aria-describedby': `${hint ? `${id}-hint ` : ''}${id}-error`, ...props },
    options.map(([key, text]) => h('option', { value: key }, text)))
  if (value) control.value = value
  return h('div', { class: 'field' },
    check ? h('label', { class: 'check' }, control, h('span', {}, label)) : h('label', { for: id }, label),
    hint && h('p', { id: `${id}-hint`, class: 'hint' }, hint), !check && control, h('p', { id: `${id}-error`, class: 'error' }))
}
const controls = form => [...form.elements].filter(control => control.dataset.error)
const summaryBox = () => h('div', { class: 'error-summary', tabindex: '-1', hidden: true })
const entry = (data, name) => String(data.get(name) ?? '').trim()

function mark(control, text) {
  document.getElementById(`${control.id}-error`).textContent = text
  if (text) control.setAttribute('aria-invalid', 'true')
  else control.removeAttribute('aria-invalid')
}
function clearErrors(form) {
  form.querySelector('.error-summary').hidden = true
  for (const control of controls(form)) mark(control, '')
}
function showProblem(form, text, wrong = [], action = '') {
  for (const control of wrong) mark(control, control.dataset.error)
  const box = form.querySelector('.error-summary')
  box.replaceChildren(h('p', {}, text), wrong.length
    ? h('ul', {}, wrong.map(control => h('li', {}, button(control.dataset.error, () => control.focus(), 'link')))) : '', action)
  box.hidden = false
  box.focus()
}
function showFailure(form, error) {
  const wrong = error.code === 'invalid' ? controls(form).filter(control => error.fields?.includes(control.name)) : []
  showProblem(form, wrong.length ? 'Fix these entries:' : message(error), wrong,
    ['signin', 'conflict', 'not_found'].includes(error.code) ? button('Reload', () => location.reload()) : '')
}
/** Checks the form, then runs `send`, never twice at once. Entries stay as they are when it fails. */
function onSubmit(form, busyText, send, failed = error => showFailure(form, error)) {
  form.noValidate = true
  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (form.dataset.busy) return
    clearErrors(form)
    const wrong = controls(form).filter(control => control.willValidate && (!control.validity.valid || (control.required && !control.value.trim())))
    if (wrong.length) return showProblem(form, 'Fix these entries:', wrong)
    const submit = form.querySelector('[type="submit"]'), label = submit.textContent
    form.dataset.busy = 'yes'
    form.setAttribute('aria-busy', 'true')
    // Not `disabled`: that would drop keyboard focus.
    submit.setAttribute('aria-disabled', 'true')
    submit.textContent = busyText
    try { await send(new FormData(form)) } catch (error) {
      if (form.isConnected) failed(error)
    } finally {
      delete form.dataset.busy
      form.removeAttribute('aria-busy')
      submit.removeAttribute('aria-disabled')
      submit.textContent = label
    }
  })
}
const redrawOnConflict = form => error => error.code === 'conflict' ? changedElsewhere() : showFailure(form, error)
const changedElsewhere = () => route('This packet changed since the page loaded, so nothing was done. The page now shows it as it is. Check it and try again.')

/** Asks in a native dialog and runs `send` on confirm. */
function ask({ title, text, fields = [], confirm, busy, send }) {
  const form = h('form', { class: 'stack' }, h('h2', { id: 'ask-title' }, title), text.map(line => h('p', {}, line)), summaryBox(), fields,
    h('div', { class: 'row' }, submitButton(confirm), button('Go back', () => { if (!form.dataset.busy) dialog.close() })))
  const dialog = h('dialog', { 'aria-labelledby': 'ask-title', oncancel: event => { if (form.dataset.busy) event.preventDefault() }, onclose: () => dialog.remove() }, form)
  onSubmit(form, busy, send, redrawOnConflict(form)) // every success and conflict ends in route(), which closes the dialog
  document.body.append(dialog)
  dialog.showModal()
}
const reasonField = () => field({ name: 'reason', label: 'Reason', hint: NO_DETAILS, error: 'Enter a reason, up to 300 characters.', required: true, maxlength: 300, autocomplete: 'off' })

/* ---------- List ---------- */
async function listPage(current) {
  const { hires } = await api('/api/hires')
  if (current !== visit) return
  const line = hire => h('li', {},
    h('div', {}, h('a', { class: 'link name', href: `#/hire/${hire.id}` }, hire.name), h('p', {}, `${hire.store} · ${hire.position} · starts ${day(hire.startDate)}`)),
    h('p', { class: 'status' }, icon(STATUS_NAMES[hire.status][1]),
      hire.status === 'waiting' ? linkState(hire) : hire.status === 'ready' ? `Sent ${time(hire.submittedAt)}` : `Completed ${time(hire.completedAt)}`))
  show('New hire packets', h('div', { class: 'paper stack' },
    h('div', { class: 'row between' }, heading('New hire packets'), h('a', { class: 'btn btn-primary', href: '#/new' }, 'New packet')),
    Object.entries(STATUS_NAMES).map(([status, [title]]) => {
      const group = hires.filter(hire => hire.status === status)
      return section(`${title} (${group.length})`, group.length ? h('ul', { class: 'plain' }, group.map(line)) : h('p', { class: 'hint' }, 'None'))
    })))
}

/* ---------- New packet ---------- */
function newPage() {
  const operationId = crypto.randomUUID()
  const count = (name, label) => field({ name, label, type: 'number', min: 0, max: 20, step: 1, required: true, inputmode: 'numeric', hint: 'Enter 0 if none.', error: `${label}: enter a whole number from 0 to 20.` })
  const issued = h('fieldset', { class: 'stack', hidden: true, disabled: true }, h('legend', {}, 'What the company supplies'),
    h('div', { class: 'two' }, count('uniform.shirts', 'Shirts'), count('uniform.caps', 'Caps')),
    field({ name: 'uniform.other', label: 'Other items (optional)', maxlength: 200, autocomplete: 'off', error: 'Other items: use up to 200 characters.' }))
  const page = (name, props) => h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'pages', value: name, ...props }), h('span', {}, PAGE_NAMES[name]))
  const form = h('form', { class: 'paper stack' }, heading('New packet'), summaryBox(),
    field({ name: 'name', label: 'New hire’s full name', required: true, maxlength: 120, autocomplete: 'off', error: 'Enter the new hire’s name.' }),
    h('div', { class: 'two' },
      field({ name: 'store', label: 'Store', tag: 'select', required: true, options: [['', 'Choose a store'], ['CR2', 'CR2'], ['CR3', 'CR3']], error: 'Choose a store.' }),
      field({ name: 'position', label: 'Position', required: true, maxlength: 80, autocomplete: 'off', error: 'Enter the position.' }),
      field({ name: 'startDate', label: 'Start date', type: 'date', required: true, min: '2000-01-01', max: '2100-12-31', error: 'Enter the start date with a four-digit year.' }),
      field({ name: 'payRate', label: 'Pay rate, dollars per hour', required: true, inputmode: 'decimal', pattern: '\\d{1,3}(\\.\\d{1,2})?', autocomplete: 'off', error: 'Enter the pay rate as a number, such as 12.50.' })),
    h('fieldset', {}, h('legend', {}, 'Pages to sign'), h('p', { class: 'hint' }, 'Everyone signs the rules and time clock page.'),
      page('rules', { checked: true, disabled: true }), page('alcohol'), page('cashier'),
      page('uniform', { onchange: event => { issued.hidden = issued.disabled = !event.target.checked } })),
    issued,
    h('div', { class: 'row' }, submitButton('Create packet and link'), h('a', { class: 'btn', href: '#/' }, 'Go back')))
  onSubmit(form, 'Creating…', async data => {
    // The fixed "rules" box and an unticked uniform section are disabled, so FormData leaves them out.
    const made = await post('/api/hires', {
      operationId, name: entry(data, 'name'), store: entry(data, 'store'), position: entry(data, 'position'), startDate: entry(data, 'startDate'), payRate: entry(data, 'payRate'),
      pages: ['rules', ...data.getAll('pages')],
      uniform: { shirts: Number(data.get('uniform.shirts')), caps: Number(data.get('uniform.caps')), other: entry(data, 'uniform.other') },
    })
    showLink(made.id, made)
  }, error => error.code === 'conflict'
    ? showProblem(form, 'This packet was already created, but its link did not reach this page. Open it from the list, check it, and choose New link.', [], h('a', { class: 'btn', href: '#/' }, 'All packets'))
    : showFailure(form, error))
  show('New packet', back(), form)
}

/* ---------- One-time link ---------- */
/** Opens the packet with its link on top, even if the manager moved elsewhere meanwhile: the link cannot be shown again. */
function showLink(id, { link, qr, expiresAt }) {
  fresh = { id, link, qr, expiresAt }
  if (location.hash === `#/hire/${id}`) return route('New link ready.')
  nextStatus = 'New link ready.'
  location.hash = `#/hire/${id}`
}
function linkPanel({ link, qr, expiresAt }) {
  // An SVG used as an image must name its namespace, which inline SVG markup may leave out.
  const image = qr.includes('xmlns=') ? qr : qr.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
  const input = h('input', { id: 'one-time-link', type: 'text', readonly: true, value: link, onfocus: () => input.select() })
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      say('Link copied.')
    } catch {
      input.focus()
      say('The browser did not allow copying. The link is selected; copy it with the keyboard or menu.')
    }
  }
  return h('section', { class: 'notice stack' }, h('h2', {}, 'One-time link'),
    h('p', {}, h('strong', {}, 'This link is shown only once. '), 'Copy it before you leave this page. If it is lost, choose New link.'),
    h('p', {}, 'Whoever has the link can open the form. Send it only to this person, or scan the QR code with a device you hand them. Do not hand over a device that is signed in here.'),
    h('div', { class: 'field' }, h('label', { for: 'one-time-link' }, 'Link'), input),
    h('div', { class: 'row' }, button('Copy link', copy, 'btn btn-primary'), h('span', {}, `Expires ${time(expiresAt)}`)),
    h('img', { class: 'qr', alt: 'QR code that opens the one-time link', width: 240, height: 240, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(image)}` }))
}
const askLink = (hire, needsChanges) => ask({
  title: needsChanges ? 'Send back for changes?' : 'Make a new link?',
  text: [needsChanges ? 'This makes a new link. The person fills in and signs everything again. The version they already sent is kept.' : 'Any earlier link stops working. The new one is shown once.'],
  fields: [reasonField()], confirm: 'Make new link', busy: 'Making the link…',
  send: async data => showLink(hire.id, await post(`/api/hires/${hire.id}/link`, { reason: entry(data, 'reason') })),
})
const askRevoke = hire => ask({
  title: 'Cancel this link?', text: ['The link stops working right away. The packet stays in the list, and you can make a new link later.'], confirm: 'Cancel link', busy: 'Canceling…',
  send: async () => {
    await post(`/api/hires/${hire.id}/revoke`, {})
    fresh = null
    route('Link canceled.')
  },
})

/* ---------- Deleting ---------- */
function today() {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-')
}
const keepWarning = hire => !hire.i9DisposalDate
  ? 'Warning: no employment end date is recorded, so the I-9 disposal date is not known. If this person was hired, keep these records.'
  : today() < hire.i9DisposalDate ? `Warning: this is before the earliest I-9 disposal date, ${day(hire.i9DisposalDate)}.`
    : 'The earliest I-9 disposal date has passed. HR must confirm that the other records can go too.'
const askDeleteFile = (hire, file) => ask({
  title: `Delete this ${KIND_NAMES[file.kind]}?`, text: [file.name, keepWarning(hire), 'This cannot be undone. The file is erased from the main storage and the backup.'],
  fields: [reasonField()], confirm: 'Delete file', busy: 'Deleting…',
  send: async data => {
    await post(`/api/files/${file.id}/delete`, { reason: entry(data, 'reason') })
    route('File deleted.')
  },
})
const oneSpaced = text => text.trim().replace(/\s+/g, ' ')
const askDeletePacket = hire => ask({
  title: 'Delete the whole packet?',
  text: [keepWarning(hire), 'This cannot be undone. Every file is erased from the main storage and the backup, along with the name and job details. The activity log stays.'],
  fields: [reasonField(), field({ name: 'confirmName', label: `Type the name to confirm: ${hire.name}`, required: true, autocomplete: 'off', error: 'Type the name exactly as shown.' })],
  confirm: 'Delete packet', busy: 'Deleting…',
  send: async data => {
    if (oneSpaced(entry(data, 'confirmName')) !== oneSpaced(hire.name)) throw new Failed('invalid', ['confirmName'])
    await post(`/api/hires/${hire.id}/delete`, { reason: entry(data, 'reason'), confirmName: hire.name })
    nextStatus = 'Packet deleted.'
    location.hash = '#/'
  },
})

/* ---------- Packet ---------- */
function filesSection(hire, files) {
  const packets = files.filter(file => file.kind === 'packet'), current = hire.status === 'waiting' ? null : packets.at(-1)
  const line = file => {
    const packet = file.kind === 'packet', verb = packet ? 'Open' : 'Download'
    return h('li', {},
      h('div', {}, h('p', { class: 'name' }, !packet ? KIND_NAMES[file.kind] : file === current ? 'Packet, current version' : 'Packet, earlier version'),
        h('p', {}, `${file.name} · ${size(file.size)} · ${time(file.addedAt)}`),
        h('details', {}, h('summary', {}, 'File details'), h('p', {}, `Added by ${file.addedBy}`), h('p', { class: 'code' }, `SHA-256: ${file.sha256}`))),
      h('div', { class: 'row' },
        h('a', { class: 'btn', href: `/api/files/${file.id}`, target: '_blank', rel: 'noopener', 'aria-label': `${verb} ${file.name}, new tab` }, verb),
        !packet && h('button', { type: 'button', class: 'btn', 'aria-label': `Delete ${file.name}`, onclick: () => askDeleteFile(hire, file) }, 'Delete')))
  }
  return section('Files', files.length ? h('ul', { class: 'plain' }, files.map(line)) : h('p', { class: 'hint' }, 'None'),
    packets.length > 0 && h('p', { class: 'hint' }, 'To print a packet or save it as a PDF, open it and use the browser’s Print command.'))
}

function uploadSection(hire) {
  const form = h('form', { class: 'stack' }, summaryBox(), h('div', { class: 'two' },
    field({ name: 'kind', label: 'What it is', tag: 'select', required: true, options: [['', 'Choose one'], ['w4', 'Signed W-4 scan'], ['id', 'ID copy'], ['other', 'Other file']], error: 'Choose what the file is.' }),
    field({ name: 'file', label: 'File', type: 'file', required: true, accept: '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png', hint: 'PDF, JPEG or PNG, up to 10 MB. Do not put a Social Security number in the file name.', error: 'Choose a file.' })),
    h('div', { class: 'row' }, submitButton('Upload file', 'btn')))
  onSubmit(form, 'Uploading…', async data => {
    const file = data.get('file'), kind = data.get('kind')
    const problem = /\.hei[cf]$/i.test(file.name) || /^image\/hei[cf]/.test(file.type) ? HEIC
      : !/\.(pdf|jpe?g|png)$/i.test(file.name) ? 'Choose a PDF, JPEG or PNG file.'
        : !file.size ? 'This file is empty. Choose another file.' : file.size > MAX_UPLOAD && MESSAGES.too_large
    if (problem) return showProblem(form, problem)
    const key = JSON.stringify([hire.id, kind, file.name, file.size, file.lastModified]), current = visit
    if (!uploadIds.has(key)) uploadIds.set(key, crypto.randomUUID())
    say('Uploading the file…')
    try {
      await api(`/api/hires/${hire.id}/files?${new URLSearchParams({ kind })}`,
        { method: 'PUT', headers: { 'X-Operation-Id': uploadIds.get(key), 'X-File-Name': encodeURIComponent(file.name.toWellFormed?.() ?? file.name), 'Content-Type': 'application/octet-stream' }, body: file })
    } catch (error) {
      if (current === visit) say('')
      throw error
    }
    uploadIds.delete(key)
    if (current === visit) route('File uploaded.')
  }, redrawOnConflict(form))
  return section('Upload the W\u20114 and ID copies',
    h('p', {}, 'Print the current ', outside('https://www.irs.gov/forms-pubs/about-form-w-4', 'Form W-4'), ' and ', outside('https://www.uscis.gov/i-9', 'Form I-9'), ' from the official sites. Scan the signed W-4 and upload it. The I-9 stays on paper.'),
    h('p', {}, 'The employee chooses which acceptable documents to show for the I-9. Do not ask for specific ones. Copy documents for every hire or for none.'), form)
}

function reviewSection(hire, files) {
  ticks.id = hire.id
  const tick = ([name, label]) => {
    const line = field({ type: 'checkbox', name, label, required: true, error: `Not checked: ${label}` }), box = line.querySelector('input')
    box.checked = ticks.names.has(name)
    box.addEventListener('change', () => ticks.names[box.checked ? 'add' : 'delete'](name))
    return line
  }
  const employeeFile = [
    ['identityConfirmed', 'I confirmed in person that this is the person who filled in the packet'],
    ['w4Received', 'The signed W-4 is received and its scan is uploaded'],
    ['i9OnPaper', 'The current I-9 is complete on paper, and I examined the original documents'],
  ]
  // Section B of the paper New Employee Checklist, in its order.
  const orientation = [
    ['uniformCompany', 'Uniform supplied by the company'], ['uniformEmployee', 'Uniform supplied by the employee'], ['uniformCare', 'Care of the uniform'],
    ['uniformReturn', 'How the uniform is returned at the end of employment'], ['payDays', 'Pay day and pay periods'],
    ['payRate', `Rate of pay: $${hire.payRate} per hour as ${hire.position}`], ['firstDay', `First day of employment: ${day(hire.startDate)}`],
    ['belongings', 'Where to place coats and other personal belongings'], ['schedule', 'Work schedule and changes'], ['timeOff', 'Time off and vacations'],
    ['jobDescription', 'Job description or area of employment'], ['clocking', 'Clocking in and out'], ['termination', 'Acts or events that will lead to termination'],
  ]
  const form = h('form', { class: 'stack' }, summaryBox(),
    h('fieldset', {}, h('legend', {}, 'Employee file'), employeeFile.map(tick)),
    h('fieldset', {}, h('legend', {}, 'Orientation covered with the employee'), orientation.map(tick)),
    h('div', { class: 'row' }, submitButton('Mark complete'), button('Needs changes', () => askLink(hire, true))))
  onSubmit(form, 'Saving…', async () => {
    if (!files.some(file => file.kind === 'w4')) return showProblem(form, 'Upload the signed W-4 scan first.')
    await post(`/api/hires/${hire.id}/complete`, { submittedAt: hire.submittedAt, identityConfirmed: true, w4Received: true, i9OnPaper: true, orientation: orientation.map(([name]) => name) })
    route('Marked complete.')
  }, redrawOnConflict(form))
  return section('Review checklist', h('p', {}, 'Open the packet and check it first. Every line is required.'), form)
}

function endSection(hire) {
  const form = h('form', { class: 'stack' }, summaryBox(),
    field({ name: 'endDate', label: 'Employment end date', type: 'date', required: true, min: hire.startDate, max: '2100-12-31', value: hire.endDate, error: 'Enter an end date on or after the start date.' }),
    h('div', { class: 'row' }, submitButton('Save end date', 'btn')))
  onSubmit(form, 'Saving…', async data => {
    await post(`/api/hires/${hire.id}/end`, { endDate: entry(data, 'endDate') })
    route('End date saved.')
  }, redrawOnConflict(form))
  return section('When employment ends', form,
    h('p', {}, h('strong', {}, 'Earliest I-9 disposal date: '), hire.i9DisposalDate ? day(hire.i9DisposalDate) : 'not known until an end date is saved'),
    h('p', { class: 'hint' }, 'This date is the I-9 rule only: 3 years after the start date or 1 year after the end date, whichever is later. HR confirms how long to keep the other records.'))
}

function logSection(events, files) {
  const names = new Map(files.map(file => [file.id, file.name]))
  return section('Activity log', h('details', {}, h('summary', {}, `Show the log (${events.length}), newest first`),
    h('ol', { class: 'plain log' }, events.toReversed().map(event => h('li', {}, h('div', {},
      h('p', {}, h('strong', {}, ACTIONS[event.action] ?? event.action), event.fileId ? `: ${names.get(event.fileId) ?? 'a file that was deleted'}` : ''),
      event.detail && h('p', {}, event.detail), h('p', { class: 'hint' }, `${time(event.at)} · ${event.actor}`)))))))
}

async function hirePage(current, id) {
  const { hire, files, events } = await api(`/api/hires/${id}`)
  if (current !== visit) return
  if (hire.status === 'deleted') return show('Packet', back(), h('article', { class: 'paper stack' }, heading('Deleted packet'),
    h('p', {}, 'The name, job details and files were erased. Only this log remains.'), logSection(events, files)))
  const [title, symbol] = STATUS_NAMES[hire.status], waiting = hire.status === 'waiting', { shirts, caps, other } = hire.uniform
  const facts = [
    ['Store', hire.store], ['Position', hire.position], ['Start date', day(hire.startDate)], ['Pay rate', `$${hire.payRate} per hour`],
    ['Pages to sign', hire.pages.map(page => PAGE_NAMES[page]).join(', ')],
    hire.pages.includes('uniform') && ['Company supplies', `Shirts: ${shirts}. Caps: ${caps}.${other && ` Other: ${other}`}`],
    ['Created', `${time(hire.createdAt)} by ${hire.createdBy}`],
    hire.submittedAt && ['Last sent by the new hire', time(hire.submittedAt)],
    hire.completedAt && ['Completed', `${time(hire.completedAt)} by ${hire.completedBy}`],
  ].filter(Boolean)
  show('Packet', back(), h('article', { class: 'paper stack' }, heading(hire.name),
    h('p', { class: 'status' }, icon(symbol), waiting ? `${title}. ${linkState(hire)}` : title), fresh && linkPanel(fresh),
    waiting && h('div', { class: 'row' }, button('New link', () => askLink(hire, false), fresh ? 'btn' : 'btn btn-primary'), hire.linkExpiresAt && button('Cancel link', () => askRevoke(hire))),
    h('dl', { class: 'facts' }, facts.map(([term, value]) => h('div', {}, h('dt', {}, term), h('dd', {}, value)))),
    filesSection(hire, files), !waiting && uploadSection(hire),
    hire.status === 'ready' && reviewSection(hire, files), hire.status === 'complete' && endSection(hire), logSection(events, files),
    section('Delete this packet', h('div', { class: 'row' }, button('Delete packet', () => askDeletePacket(hire))))))
}

/* ---------- Routing ---------- */
async function route(text = nextStatus) {
  const current = ++visit, id = /^#\/hire\/([\w-]+)$/.exec(location.hash)?.[1], title = id ? 'Packet' : 'New hire packets', moveFocus = !firstVisit
  firstVisit = false
  nextStatus = ''
  document.querySelector('dialog')?.close()
  if (fresh?.id !== id) fresh = null
  if (ticks.id !== id) ticks = { id, names: new Set() }
  say(text)
  if (location.hash === '#/new') newPage()
  else {
    show(title, h('p', {}, 'Loading…'))
    try { await (id ? hirePage(current, id) : listPage(current)) } catch (error) {
      if (current !== visit) return
      // A new link still shows when the rest of the packet cannot load.
      show(title, id && back(), heading(title), fresh && linkPanel(fresh), h('div', { class: 'error-summary stack', role: 'alert' }, h('p', {}, message(error)),
        h('div', { class: 'row' }, error.code === 'signin' ? button('Reload', () => location.reload()) : button('Try again', () => route()))))
    }
  }
  if (current === visit && moveFocus) view.querySelector('h1').focus()
}
addEventListener('hashchange', () => route())
route()
// A sign-in problem already shows in the page itself.
api('/api/me').then(({ email }) => { document.getElementById('email').textContent = email }, () => {})
