import type { ExecutionContext } from '@cloudflare/workers-types'
import { LANGS, Submission, TOKEN_HEADER, type Env, type Lang, type Page, type PolicyText } from './contract'
import { answer, asset, check, checkOrigin, json, readJson, Refused } from './http'
import { notify } from './notify'
import { renderPacket } from './packet'
import { fillPolicy, POLICIES, POLICY_VERSION } from './policies'
import { hashToken, hireByToken, jobOf, pagesOf, saveSubmission, type HireRow } from './store'

const usable = (row: HireRow) => row.status === 'waiting' && !!row.link_expires_at && row.link_expires_at > new Date().toISOString()
const filled = (row: HireRow, lang: Lang) =>
  Object.fromEntries(pagesOf(row).map(page => [page, fillPolicy(POLICIES[lang][page], jobOf(row))])) as Record<Page, PolicyText>

async function submit(request: Request, env: Env, ctx: Partial<ExecutionContext>, row: HireRow, hash: string) {
  const body = await readJson(request)
  if (!usable(row)) {
    // Only the same submission sent again, after its answer was lost, hears that it was saved.
    const again = Submission.safeParse(body)
    if (again.success && row.submission_id === again.data.operationId) return json({ ok: true })
    throw new Refused('link_invalid')
  }
  const submission = check(Submission, body)
  if (submission.policyVersion !== POLICY_VERSION) throw new Refused('policy_changed')
  const pages = pagesOf(row), signed = submission.signatures.map(signature => signature.page)
  const wrong = [...pages.filter(page => !signed.includes(page)), ...signed.filter((page, at) => !pages.includes(page) || signed.indexOf(page) !== at)]
  if (wrong.length) throw new Refused('invalid', [...new Set(wrong)].map(page => `signatures.${page}`))

  const at = new Date(), html = renderPacket(jobOf(row), pages, filled(row, submission.lang), submission, at)
  const saving = saveSubmission(env, row.id, hash, submission.operationId, html, at.toISOString())
  // One promise for both, handed over before waiting: if the phone disconnects, the save and its notice still finish.
  const finishing = saving.then(saved => saved ? notify(env, row.id) : undefined, () => {})
  ctx.waitUntil?.(finishing)
  if (!await saving) {
    const latest = await hireByToken(env.DB, hash)
    if (latest?.submission_id !== submission.operationId) throw new Refused('link_invalid')
    return json({ ok: true })
  }
  if (!ctx.waitUntil) await finishing
  return json({ ok: true })
}

const worker = {
  fetch: (request: Request, env: Env, ctx: Partial<ExecutionContext>) => answer(async () => {
    const url = new URL(request.url)
    checkOrigin(request, url)
    if (request.method === 'GET') return asset(env, url, 'newhire')
    if (request.method !== 'POST' || !['/api/open', '/api/submit'].includes(url.pathname)) throw new Refused('not_found')
    const hash = await hashToken(request.headers.get(TOKEN_HEADER) ?? ''), row = await hireByToken(env.DB, hash)
    if (!row) throw new Refused('link_invalid')
    if (url.pathname === '/api/submit') return submit(request, env, ctx, row, hash)
    if (!usable(row)) throw new Refused('link_invalid')
    return json({ hire: { ...jobOf(row), pages: pagesOf(row) }, policyVersion: POLICY_VERSION,
      policies: Object.fromEntries(LANGS.map(lang => [lang, filled(row, lang)])) })
  }),
}
export default worker
