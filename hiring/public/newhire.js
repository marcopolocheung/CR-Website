// New hire form. Answers live only in this page's memory: never in storage, cookies or the URL.
const TOKEN_HEADER = 'X-Hire-Token' // same as TOKEN_HEADER in src/contract.ts

const T = {
  en: {
    stepOf: 'Step {n} of {total}', back: 'Back', next: 'Continue', toCheck: 'Return to check answers', edit: 'Edit', retry: 'Try again',
    loading: 'Loading', loadFailed: 'The form could not be loaded', loadFailedText: 'Check your internet connection and try again.',
    linkTitle: 'Link not working', linkText: 'This link no longer works. Ask your manager for a new one.', cleared: 'Your form was not accepted. The answers on this page have been cleared.',
    job: 'Check your job details', jobHint: 'If anything is wrong, stop and ask your manager to fix it.', name: 'Name', store: 'Store', position: 'Position', startDate: 'Start date', payRate: 'Pay rate',
    info: 'New Hire Information', infoHint: 'All fields are required unless marked optional.',
    firstName: 'First name', middleInitial: 'Middle initial (optional)', lastName: 'Last name', address: 'Address', city: 'City', state: 'State', zip: 'ZIP code',
    ssn: 'Social Security number', ssnHint: 'Payroll needs this to report your pay and taxes. Example: 000-00-0000', show: 'Show', hide: 'Hide', showSsn: 'Show Social Security number', hideSsn: 'Hide Social Security number',
    phone: 'Phone number', phoneHint: '10 digits, with area code', birthday: 'Birthday', maritalStatus: 'Marital status', dependents: 'Number of dependents', dependentsHint: 'Enter 0 if you have none.',
    choose: 'Choose one', single: 'Single', married: 'Married', other: 'Other',
    read: 'I have read this', signature: 'Type your full name to sign', signatureHint: 'Your typed name is your signature. The date is recorded when you send the form.', signed: 'Signed by',
    check: 'Check your answers', checkHint: 'Nothing is sent until you choose Send.', endsIn: 'Ends in {digits}', none: 'None', send: 'Send', sendAgain: 'Send again', sending: 'Sending',
    errors: 'Fix these answers', required: '{field}: enter an answer', select: '{field}: choose an answer', tooLong: '{field}: use {max} characters or fewer',
    zipError: 'ZIP code: enter 5 or 9 digits', ssnError: 'Social Security number: enter 9 digits', phoneError: 'Phone number: enter 10 digits', birthdayError: 'Birthday: enter a real date in the past', dependentsError: 'Number of dependents: enter a whole number from 0 to 20',
    readError: '{page}: read the page and check the box', signError: '{page}: type your full name to sign', serverError: '{field}: check this answer',
    unconfirmedTitle: 'Not confirmed', unconfirmed: 'We could not confirm that your form was sent. Your answers are still on this page. Keep it open, check your internet connection and choose Send again. You cannot change answers until this is confirmed.',
    refusedTitle: 'Not sent', refused: 'The form was not accepted. Check your answers and try again. If it keeps happening, tell your manager.',
    policyChangedTitle: 'The text changed', policyChanged: 'The text of these pages was updated, so your signatures were removed. Read and sign each page again. Your information was kept.',
    langChangedTitle: 'You changed the language', langChanged: 'You are signing the text in English. Read each page in English and check the box again.',
    sent: 'Sent', sentText: 'Your form was received.', nextTitle: 'What happens next', nextPaper: 'You will complete the W-4 and I-9 separately, on paper, with your manager.',
    nextDocs: 'For the I-9, bring original documents of your choice from the list of acceptable documents. You decide which ones to show.', i9Link: 'I-9 list of acceptable documents (opens in a new tab)', w4Link: 'About the W-4 (opens in a new tab)', close: 'You can close this page.',
  },
  es: {
    stepOf: 'Paso {n} de {total}', back: 'Atrás', next: 'Continuar', toCheck: 'Volver a revisar respuestas', edit: 'Editar', retry: 'Intentar de nuevo',
    loading: 'Cargando', loadFailed: 'No se pudo cargar el formulario', loadFailedText: 'Revise su conexión a internet e intente de nuevo.',
    linkTitle: 'El enlace no funciona', linkText: 'Este enlace ya no funciona. Pida uno nuevo a su gerente.', cleared: 'Su formulario no fue aceptado. Se borraron las respuestas de esta página.',
    job: 'Revise los datos de su trabajo', jobHint: 'Si algo está mal, deténgase y pida a su gerente que lo corrija.', name: 'Nombre', store: 'Tienda', position: 'Puesto', startDate: 'Fecha de inicio', payRate: 'Tarifa de pago',
    info: 'Información del nuevo empleado', infoHint: 'Todos los campos son obligatorios, excepto los marcados como opcionales.',
    firstName: 'Nombre', middleInitial: 'Inicial del segundo nombre (opcional)', lastName: 'Apellido', address: 'Dirección', city: 'Ciudad', state: 'Estado', zip: 'Código postal',
    ssn: 'Número de Seguro Social', ssnHint: 'Nómina lo necesita para reportar su pago e impuestos. Ejemplo: 000-00-0000', show: 'Mostrar', hide: 'Ocultar', showSsn: 'Mostrar número de Seguro Social', hideSsn: 'Ocultar número de Seguro Social',
    phone: 'Número de teléfono', phoneHint: '10 dígitos, con código de área', birthday: 'Fecha de nacimiento', maritalStatus: 'Estado civil', dependents: 'Número de dependientes', dependentsHint: 'Escriba 0 si no tiene.',
    choose: 'Elija una opción', single: 'Soltero/a', married: 'Casado/a', other: 'Otro',
    read: 'He leído esto', signature: 'Escriba su nombre completo para firmar', signatureHint: 'Su nombre escrito es su firma. La fecha se registra cuando envía el formulario.', signed: 'Firmado por',
    check: 'Revise sus respuestas', checkHint: 'No se envía nada hasta que elija Enviar.', endsIn: 'Termina en {digits}', none: 'Ninguna', send: 'Enviar', sendAgain: 'Enviar de nuevo', sending: 'Enviando',
    errors: 'Corrija estas respuestas', required: '{field}: escriba una respuesta', select: '{field}: elija una respuesta', tooLong: '{field}: use {max} caracteres o menos',
    zipError: 'Código postal: escriba 5 o 9 dígitos', ssnError: 'Número de Seguro Social: escriba 9 dígitos', phoneError: 'Número de teléfono: escriba 10 dígitos', birthdayError: 'Fecha de nacimiento: escriba una fecha real del pasado', dependentsError: 'Número de dependientes: escriba un número entero de 0 a 20',
    readError: '{page}: lea la página y marque la casilla', signError: '{page}: escriba su nombre completo para firmar', serverError: '{field}: revise esta respuesta',
    unconfirmedTitle: 'Sin confirmar', unconfirmed: 'No pudimos confirmar que su formulario se envió. Sus respuestas siguen en esta página. Manténgala abierta, revise su conexión a internet y elija Enviar de nuevo. No puede cambiar respuestas hasta que esto se confirme.',
    refusedTitle: 'No se envió', refused: 'El formulario no fue aceptado. Revise sus respuestas e intente de nuevo. Si sigue ocurriendo, avise a su gerente.',
    policyChangedTitle: 'El texto cambió', policyChanged: 'El texto de estas páginas se actualizó, por lo que se quitaron sus firmas. Lea y firme cada página otra vez. Su información se conservó.',
    langChangedTitle: 'Usted cambió el idioma', langChanged: 'Está firmando el texto en español. Lea cada página en español y marque la casilla otra vez.',
    sent: 'Enviado', sentText: 'Su formulario fue recibido.', nextTitle: 'Qué sigue', nextPaper: 'Completará el W-4 y el I-9 por separado, en papel, con su gerente.',
    nextDocs: 'Para el I-9, traiga documentos originales de su elección de la lista de documentos aceptables. Usted decide cuáles mostrar.', i9Link: 'Lista de documentos aceptables para el I-9 (se abre en otra pestaña)', w4Link: 'Acerca del W-4 (se abre en otra pestaña)', close: 'Puede cerrar esta página.',
  },
}
const STATES = 'AL Alabama|AK Alaska|AS American Samoa|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|GU Guam|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|MP Northern Mariana Islands|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|PR Puerto Rico|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VI U.S. Virgin Islands|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming'
  .split('|').map(entry => [entry.slice(0, 2), entry.slice(3)])

const digits = value => value.replace(/\D/g, '')
const phoneDigits = value => digits(value).replace(/^1(?=\d{10}$)/, '')
const formatSsn = value => { const d = digits(value); return d.slice(0, 3) + (d.length > 3 ? `-${d.slice(3, 5)}` : '') + (d.length > 5 ? `-${d.slice(5)}` : '') }
const formatZip = value => { const d = digits(value); return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d }
const today = () => { const now = new Date(); return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }

// Limits match Submission.info in src/contract.ts. `bad` returns true for a wrong, non-empty value.
const FIELDS = [
  { key: 'firstName', max: 60 },
  { key: 'middleInitial', max: 5, optional: true },
  { key: 'lastName', max: 60, wide: true },
  { key: 'address', max: 160, wide: true },
  { key: 'city', max: 80 },
  { key: 'state', options: () => STATES },
  { key: 'zip', inputmode: 'numeric', format: formatZip, bad: v => !/^\d{5}(-\d{4})?$/.test(v), error: 'zipError' },
  { key: 'phone', type: 'tel', hint: 'phoneHint', bad: v => phoneDigits(v).length !== 10, error: 'phoneError' },
  { key: 'ssn', inputmode: 'numeric', format: formatSsn, hint: 'ssnHint', wide: true, bad: v => !/^\d{3}-\d{2}-\d{4}$/.test(v), error: 'ssnError' },
  { key: 'birthday', type: 'date', bad: v => v < '1900-01-01' || v >= today(), error: 'birthdayError' },
  { key: 'maritalStatus', options: () => ['single', 'married', 'other'].map(key => [key, t(key)]) },
  { key: 'dependents', inputmode: 'numeric', hint: 'dependentsHint', bad: v => !/^\d{1,2}$/.test(v) || Number(v) > 20, error: 'dependentsError' },
]

const main = document.getElementById('main'), langs = document.getElementById('langs'), status = document.getElementById('status')
const token = location.hash.slice(1)
let lang = 'en', chosen = false, step = 0, reached = 0, editing = false, showSsn = false, busy = false
/** screen: '' while filling in, then 'link' or 'sent'. */
let screen = '', cleared = false, loadFailed = false
let hire = null, policies = null, policyVersion = ''
/** signatures: page -> { name, read: { en, es } }. A tick in one language does not say the other text was read. */
let info = {}, signatures = {}
/** Dotted path -> [message key, limit], so messages follow the language. */
let errors = {}, notice = ''
/** An attempt whose result is unknown. It is sent again unchanged, so edits are never mistaken for the saved form. */
let pending = null
let operationId = '', lastAnswers = ''

const t = (key, values = {}) => T[lang][key].replace(/\{(\w+)\}/g, (_, name) => values[name])
const steps = () => ['language', 'job', 'info', ...(hire?.pages ?? []), 'check']
const last = () => steps().length - 1
const isPage = name => !!hire?.pages.includes(name)
const signatureOf = page => signatures[page] ??= { name: '', read: {} }
const dirty = () => Object.values(info).some(Boolean) || Object.values(signatures).some(s => s.name || s.read.en || s.read.es)

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else node.setAttribute(key, value)
  }
  node.append(...children.filter(child => child !== null))
  return node
}
const button = (label, onclick, props = {}) => el('button', { type: 'button', class: 'btn', onclick, ...props }, label)

/* ---------- Validation ---------- */

function pathsOf(name) {
  if (name === 'info') return FIELDS.map(field => `info.${field.key}`)
  return isPage(name) ? [`signatures.${name}.read`, `signatures.${name}`] : []
}

function validate(name) {
  for (const path of pathsOf(name)) delete errors[path]
  if (name === 'info') for (const field of FIELDS) {
    const value = (info[field.key] ?? '').trim(), path = `info.${field.key}`
    if (!value) { if (!field.optional) errors[path] = [field.error ?? (field.options ? 'select' : 'required')] }
    else if (field.max && value.length > field.max) errors[path] = ['tooLong', field.max]
    else if (field.bad?.(value)) errors[path] = [field.error]
  }
  if (isPage(name)) {
    const { name: signed, read } = signatureOf(name), path = `signatures.${name}`
    if (!read[lang]) errors[`${path}.read`] = ['readError']
    if (!signed.trim()) errors[path] = ['signError']
    else if (signed.trim().length > 120) errors[path] = ['tooLong', 120]
  }
  return pathsOf(name).every(path => !errors[path])
}

function message(path) {
  const [key, max] = errors[path], [group, name] = path.split('.')
  return group === 'info' ? t(key, { field: t(name).replace(/ \(.*\)$/, ''), max })
    : t(key, { page: policies[lang][name].title, field: `${policies[lang][name].title}, ${t('signature')}`, max })
}

/* ---------- Moving between steps ---------- */

/** `focus` is a selector; null leaves focus to the caller. */
function show(next, focus = 'h1') {
  if (next !== step) showSsn = false
  step = next
  reached = Math.max(reached, step)
  if (step === last()) editing = false
  render()
  scrollTo(0, 0)
  if (focus) (main.querySelector(focus) ?? main.querySelector('h1')).focus()
}
function go(next, focus) {
  if (pending) next = last()
  if (next !== step) history.pushState({ step: next }, '')
  show(next, focus)
}
function goToPath(path) {
  const [group, page] = path.split('.'), next = steps().indexOf(group === 'info' ? 'info' : page)
  if (next !== step) { editing = true; go(next, null) }
  document.getElementById(path).focus()
}
function submitStep(event) {
  event.preventDefault()
  if (step === last()) return send()
  if (!validate(steps()[step])) { render(); return main.querySelector('.error-summary').focus() }
  const next = editing ? last() : step + 1
  if (next === last()) notice = ''
  go(next)
}
function setLang(next) {
  lang = next
  chosen = true
  document.documentElement.lang = lang
  langs.hidden = false
  for (const item of langs.children) item.setAttribute('aria-pressed', String(item.dataset.lang === lang))
  if (notice === 'langChanged') notice = ''
  // Whether a page counts as read depends on the language, so refresh errors already on screen.
  for (const name of steps()) if (isPage(name) && pathsOf(name).some(path => errors[path])) validate(name)
}

/* ---------- Server ---------- */

/** Returns { data } or { error, fields }. 'unknown' means the answer never arrived, or does not say what happened. */
async function post(path, body) {
  try {
    const response = await fetch(path, { method: 'POST', body, headers: { [TOKEN_HEADER]: token, 'Content-Type': 'application/json' },
      cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout?.(30000) })
    const data = await response.json()
    if (response.ok) return { data }
    if (response.status < 500 && typeof data.error === 'string') return { error: data.error, fields: data.fields ?? [] }
  } catch { /* fall through: the result is unknown */ }
  return { error: 'unknown' }
}

/** Ends the form and drops every answer from memory and the page. */
function finish(result) {
  cleared = dirty()
  info = {}; signatures = {}; errors = {}; hire = policies = pending = null
  operationId = lastAnswers = notice = ''
  screen = result
  step = reached = 0
}

async function load() {
  loadFailed = false
  const result = /^[\w-]+$/.test(token) ? await post('/api/open', '{}') : { error: 'link_invalid' }
  if (result.data?.hire && result.data.policies) ({ hire, policies, policyVersion } = result.data)
  else if (result.error === 'link_invalid') finish('link')
  else loadFailed = true
  if (chosen && (step > 0 || screen)) show(step, notice ? '.notice' : 'h1')
}

function answers() {
  const text = key => (info[key] ?? '').trim()
  return {
    lang, policyVersion,
    info: { ...Object.fromEntries(FIELDS.map(({ key }) => [key, text(key)])), phone: phoneDigits(text('phone')), dependents: Number(text('dependents')) },
    signatures: hire.pages.map(page => ({ page, read: true, name: signatureOf(page).name.trim() })),
  }
}

async function send() {
  if (busy) return
  if (!pending) {
    const valid = steps().map(validate).every(Boolean)
    const otherLang = hire.pages.map(signatureOf).some(({ read }) => !read[lang] && (read.en || read.es))
    notice = otherLang ? 'langChanged' : ''
    if (!valid) { render(); return main.querySelector('.error-summary').focus() }
    const body = answers(), now = JSON.stringify(body)
    if (now !== lastAnswers) { operationId = crypto.randomUUID(); lastAnswers = now }
    pending = JSON.stringify({ operationId, ...body })
  }
  busy = true
  notice = ''
  render()
  main.querySelector('[type=submit]').focus()
  status.textContent = t('sending')
  const result = await post('/api/submit', pending)
  busy = false
  status.textContent = ''

  if (result.data?.ok === true) {
    finish('sent')
    history.replaceState({ step: 0 }, '', location.pathname)
    return show(0)
  }
  if (result.data || result.error === 'unknown') notice = 'unconfirmed' // pending stays, so the retry is identical
  else {
    pending = null
    if (result.error === 'link_invalid') { finish('link'); return show(0) }
    if (result.error === 'policy_changed') {
      signatures = {}; errors = {}; hire = policies = null
      notice = 'policyChanged'
      step = reached = 3 // the first policy page
      history.pushState({ step }, '')
      show(step)
      return load()
    }
    const known = result.fields.filter(path => steps().some(name => pathsOf(name).includes(path)))
    for (const path of known) errors[path] = ['serverError']
    if (!known.length) notice = 'refused'
  }
  show(last(), '.error-summary, .notice')
}

/* ---------- Screens ---------- */

const heading = (title, counted = true) => el('div', { class: 'heading' },
  counted ? el('p', { class: 'step' }, t('stepOf', { n: step, total: last() })) : null, el('h1', { tabindex: -1 }, title))

function summary(paths) {
  const found = paths.filter(path => errors[path])
  return found.length ? el('div', { class: 'error-summary', role: 'group', tabindex: -1, 'aria-labelledby': 'summary-title' },
    el('h2', { id: 'summary-title' }, t('errors')),
    // Buttons, not #links: the part of the address after # holds the one-time link.
    el('ul', {}, ...found.map(path => el('li', {}, el('button', { type: 'button', class: 'link', onclick: () => goToPath(path) }, message(path)))))) : null
}
const noticeBox = () => notice ? el('div', { class: 'notice', role: 'group', tabindex: -1, 'aria-labelledby': 'notice-title' },
  el('h2', { id: 'notice-title' }, t(`${notice}Title`)), el('p', {}, t(notice))) : null
const errorText = path => errors[path] ? el('p', { class: 'error', id: `${path}-error` }, message(path)) : null
/** Attributes that tie a control to its hint and error. */
const described = (path, hint) => ({ id: path, 'aria-invalid': errors[path] ? 'true' : null,
  'aria-describedby': [hint && `${path}-hint`, errors[path] && `${path}-error`].filter(Boolean).join(' ') || null })
const facts = rows => el('dl', { class: 'facts' }, ...rows.map(([label, value]) => el('div', {}, el('dt', {}, label), el('dd', {}, value))))
const submitButton = (label, props) => el('button', { type: 'submit', class: 'btn btn-primary', ...props }, label)
const backButton = () => button(t('back'), () => go(step - 1))
const actions = () => el('div', { class: 'actions' }, submitButton(t(editing ? 'toCheck' : 'next')), backButton())
const showDate = value => new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`))

function languageScreen() {
  const choose = next => () => { setLang(next); if (screen) show(0); else go(1) }
  return el('div', { class: 'paper' },
    el('h1', { tabindex: -1 }, el('span', { lang: 'en' }, 'Choose a language'), ' / ', el('span', { lang: 'es' }, 'Elija un idioma')),
    el('div', { class: 'choices' }, button('English', choose('en'), { lang: 'en' }), button('Español', choose('es'), { lang: 'es' })))
}

/** Reformats while typing and keeps the caret after the same digit. */
function reformat(input, format) {
  const formatted = format(input.value)
  if (formatted === input.value) return
  const before = digits(input.value.slice(0, input.selectionStart)).length
  input.value = formatted
  let at = 0
  for (let seen = 0; seen < before; at++) if (/\d/.test(formatted[at])) seen++
  input.setSelectionRange(at, at)
}

function field(spec) {
  const path = `info.${spec.key}`
  const common = { ...described(path, spec.hint), autocomplete: 'off', 'aria-required': spec.optional ? null : 'true' }
  const input = spec.options
    ? el('select', common, el('option', { value: '' }, t('choose')), ...spec.options().map(([code, label]) => el('option', { value: code }, label)))
    : el('input', { ...common, type: spec.type ?? 'text', inputmode: spec.inputmode, spellcheck: 'false', max: spec.type === 'date' ? today() : null })
  input.value = info[spec.key] ?? ''
  input.addEventListener('input', () => {
    if (spec.format) reformat(input, spec.format)
    info[spec.key] = input.value
  })
  let control = input
  if (spec.key === 'ssn') {
    // Not type=password where the browser can mask text: password managers would offer to save the number.
    const canMask = CSS.supports('-webkit-text-security', 'disc')
    const paint = () => {
      if (canMask) input.classList.toggle('masked', !showSsn)
      else input.type = showSsn ? 'text' : 'password'
      toggle.textContent = t(showSsn ? 'hide' : 'show')
      toggle.setAttribute('aria-label', t(showSsn ? 'hideSsn' : 'showSsn'))
    }
    const toggle = button('', () => { showSsn = !showSsn; paint() })
    paint()
    control = el('div', { class: 'with-button' }, input, toggle)
  }
  return el('div', { class: spec.wide ? 'field wide' : 'field' }, el('label', { for: path }, t(spec.key)),
    spec.hint ? el('p', { class: 'hint', id: `${path}-hint` }, t(spec.hint)) : null, control, errorText(path))
}

function table({ head, rows }) {
  // Explicit roles: stacking the table with CSS on phones would otherwise remove its meaning for screen readers.
  return el('table', { role: 'table' },
    el('thead', { role: 'rowgroup' }, el('tr', { role: 'row' }, ...head.map(text => el('th', { role: 'columnheader', scope: 'col' }, text)))),
    el('tbody', { role: 'rowgroup' }, ...rows.map(([first, second]) => el('tr', { role: 'row' }, ...(second
      ? [el('td', { role: 'cell' }, first), el('td', { role: 'cell' }, el('span', { class: 'cell-label', 'aria-hidden': 'true' }, head[1]), second)]
      : [el('td', { role: 'cell', colspan: 2, class: 'group' }, first)])))))
}

function policyScreen(page) {
  const text = policies[lang][page], signature = signatureOf(page), path = `signatures.${page}`, readPath = `${path}.read`
  const box = el('input', { ...described(readPath), type: 'checkbox', onchange: () => { signature.read[lang] = box.checked } })
  box.checked = !!signature.read[lang]
  const input = el('input', { ...described(path, true), type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-required': 'true', oninput: () => { signature.name = input.value } })
  input.value = signature.name
  return [heading(text.title), notice.endsWith('Changed') ? noticeBox() : null, summary(pathsOf(page)),
    el('div', { class: 'policy' }, ...text.blocks.map(block => block.type === 'table' ? table(block) : el(block.type === 'h' ? 'h2' : 'p', {}, block.text))),
    el('div', { class: 'sign' }, el('p', { class: 'agree' }, text.agree),
      el('div', {}, el('label', { class: 'check' }, box, t('read')), errorText(readPath)),
      el('div', { class: 'field' }, el('label', { for: path }, t('signature')), el('p', { class: 'hint', id: `${path}-hint` }, t('signatureHint')), input, errorText(path))),
    actions()]
}

function checkScreen() {
  const edit = (name, title) => pending ? null : button(t('edit'), () => { editing = true; go(steps().indexOf(name)) }, { class: 'link', 'aria-label': `${t('edit')}: ${title}` })
  const section = (name, title, rows) => el('section', {}, el('div', { class: 'section-title' }, el('h2', {}, title), edit(name, title)), facts(rows))
  const shown = {
    ...info, state: STATES.find(([code]) => code === info.state)?.[1], ssn: info.ssn && t('endsIn', { digits: digits(info.ssn).slice(-4) }),
    birthday: info.birthday && showDate(info.birthday), maritalStatus: info.maritalStatus && t(info.maritalStatus), middleInitial: info.middleInitial?.trim() || t('none'),
  }
  return [heading(t('check')), noticeBox(), summary(steps().flatMap(pathsOf)), pending ? null : el('p', {}, t('checkHint')),
    section('info', t('info'), FIELDS.map(({ key }) => [t(key), shown[key] || '-'])),
    ...hire.pages.map(page => section(page, policies[lang][page].title, [[t('signed'), signatureOf(page).name || '-']])),
    el('div', { class: 'actions' }, submitButton(t(busy ? 'sending' : pending ? 'sendAgain' : 'send'), { 'aria-disabled': busy ? 'true' : null }), pending ? null : backButton())]
}

const messageScreen = (title, ...children) => el('div', { class: 'paper' }, heading(title, false), ...children)
const paragraph = key => el('p', {}, t(key))
const external = (href, key) => el('p', {}, el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, t(key)))

function currentScreen() {
  if (!chosen) return languageScreen()
  if (screen === 'link') return messageScreen(t('linkTitle'), cleared ? paragraph('cleared') : null, paragraph('linkText'))
  if (screen === 'sent') return messageScreen(t('sent'), paragraph('sentText'), el('h2', {}, t('nextTitle')), paragraph('nextPaper'), paragraph('nextDocs'),
    external('https://www.uscis.gov/i-9-central/acceptable-documents', 'i9Link'), external('https://www.irs.gov/forms-pubs/about-form-w-4', 'w4Link'), paragraph('close'))
  if (step === 0) return languageScreen()
  if (loadFailed) return messageScreen(t('loadFailed'), paragraph('loadFailedText'),
    el('div', { class: 'actions' }, button(t('retry'), () => { loadFailed = false; show(step); load() }, { class: 'btn btn-primary' })))
  if (!hire) return messageScreen(t('loading'))
  const name = steps()[step]
  const content = name === 'job' ? [heading(t('job')), facts([[t('name'), hire.name], [t('store'), hire.store], [t('position'), hire.position],
    [t('startDate'), showDate(hire.startDate)], [t('payRate'), `$${hire.payRate}`]]), paragraph('jobHint'), actions()]
    : name === 'info' ? [heading(t('info')), summary(pathsOf('info')), paragraph('infoHint'), el('div', { class: 'fields' }, ...FIELDS.map(field)), actions()]
    : name === 'check' ? checkScreen() : policyScreen(name)
  return el('form', { class: 'paper', novalidate: '', autocomplete: 'off', onsubmit: submitStep }, ...content.filter(Boolean))
}

function render() {
  main.replaceChildren(currentScreen())
  document.title = `${main.querySelector('h1').textContent} - China Rose`
}

/* ---------- Start ---------- */

langs.addEventListener('click', event => {
  const next = event.target.closest('button')?.dataset.lang
  if (next && next !== lang) { setLang(next); render() }
})
addEventListener('popstate', event => {
  // Earlier history entries still hold the used link.
  if (screen === 'sent' && location.hash.slice(1) === token) return history.replaceState({ step: 0 }, '', location.pathname)
  if (screen || !event.state) return
  // While a send is unconfirmed the check step stays open, so its answers cannot change.
  show(pending ? last() : Math.min(event.state.step, reached))
})
// Opening another link in the same tab changes only the part after #, so start again.
addEventListener('hashchange', () => { if (location.hash && location.hash.slice(1) !== token) location.reload() })
addEventListener('beforeunload', event => { if (dirty()) { event.preventDefault(); event.returnValue = '' } })

history.replaceState({ step: 0 }, '')
render()
load()
