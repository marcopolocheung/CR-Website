import type { HireInput, Page, PolicyText, Submission } from './contract'

type Job = Omit<HireInput, 'operationId' | 'pages'>
const esc = (value: unknown) => String(value).replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`)
const MARITAL = { single: 'Single / Soltero/a', married: 'Married / Casado/a', other: 'Other / Otro' }

function policy(text: PolicyText) {
  const blocks = text.blocks.map(block => block.type === 'table'
    ? `<table><thead><tr>${block.head.map(cell => `<th>${esc(cell)}</th>`).join('')}</tr></thead><tbody>${
      block.rows.map(row => `<tr>${row.map(cell => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : block.type === 'h' ? `<h3>${esc(block.text)}</h3>` : `<p>${esc(block.text)}</p>`)
  return `<h2>${esc(text.title)}</h2>${blocks.join('')}<p><b>${esc(text.agree)}</b></p>`
}

/** The signed record: one printable page with no scripts and nothing loaded from elsewhere. */
export function renderPacket(job: Job, pages: Page[], policies: Record<Page, PolicyText>, submission: Submission, at: Date): string {
  const { info, lang } = submission
  const label = (en: string, es: string) => esc(lang === 'es' ? `${en} / ${es}` : en)
  const rows = (list: [string, string, unknown][]) => `<table class="facts">${list.map(([en, es, value]) =>
    `<tr><th>${label(en, es)}</th><td>${esc(value)}</td></tr>`).join('')}</table>`
  const time = `${at.toISOString()} (UTC) · ${new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', dateStyle: 'long', timeStyle: 'long' }).format(at)} (America/Chicago)`
  const { shirts, caps, other } = job.uniform
  const signature = (page: Page) => rows([
    ['Statement ticked', 'Declaración marcada', lang === 'es' ? 'I have read this / He leído esto' : 'I have read this'],
    ['Signed (typed name)', 'Firma (nombre escrito)', submission.signatures.find(signed => signed.page === page)!.name],
    ['Signed at', 'Fecha y hora de la firma', time]])
  return `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>New hire packet</title><style>
body{font:12pt/1.45 system-ui,sans-serif;color:#111;background:#fff;max-width:48rem;margin:2rem auto;padding:0 1rem;overflow-wrap:anywhere}
h1{font-size:20pt}h2{font-size:15pt;margin-top:2rem}h3{font-size:12pt}table{border-collapse:collapse;width:100%;margin:.75rem 0}
th,td{border:1px solid #888;padding:.3rem .5rem;text-align:left;vertical-align:top}.facts th{width:40%;font-weight:600}
tr{break-inside:avoid}h2,h3{break-after:avoid}section{break-before:page}@media print{body{margin:0;max-width:none}}
</style></head><body><h1>${label('New hire packet', 'Paquete de nuevo empleado')}</h1>
${rows([['Submitted', 'Enviado', time], ['Language read', 'Idioma leído', lang === 'es' ? 'Spanish / Español' : 'English'],
    ['Policy version', 'Versión de las políticas', submission.policyVersion]])}
<h2>${label('New hire information', 'Información del nuevo empleado')}</h2>
${rows([['First name', 'Nombre', info.firstName], ['Middle initial', 'Inicial del segundo nombre', info.middleInitial], ['Last name', 'Apellido', info.lastName],
    ['Address', 'Dirección', info.address], ['City', 'Ciudad', info.city], ['State', 'Estado', info.state], ['ZIP code', 'Código postal', info.zip],
    ['Social Security number', 'Número de Seguro Social', info.ssn], ['Phone', 'Teléfono', info.phone.replace(/(...)(...)(....)/, '($1) $2-$3')],
    ['Birthday', 'Fecha de nacimiento', info.birthday], ['Marital status', 'Estado civil', lang === 'es' ? MARITAL[info.maritalStatus] : MARITAL[info.maritalStatus].split(' / ')[0]],
    ['Dependents', 'Dependientes', info.dependents]])}
<h2>${label('Job details', 'Detalles del trabajo')}</h2>
${rows([['Name entered by manager', 'Nombre registrado por el gerente', job.name], ['Store', 'Restaurante', job.store], ['Position', 'Puesto', job.position],
    ['Start date', 'Fecha de inicio', job.startDate], ['Pay rate', 'Salario', `$${job.payRate}`], ['Uniform shirts', 'Camisas de uniforme', shirts],
    ['Uniform caps', 'Gorras de uniforme', caps], ['Other uniform items', 'Otros artículos de uniforme', other]])}
${pages.map(page => `<section>${policy(policies[page])}${signature(page)}</section>`).join('\n')}
</body></html>`
}
