import type { Env } from './contract'
import { logEvent } from './store'

/** Says only that something is ready. Never throws: the packet is already saved. */
export async function notify(env: Env, hireId: string): Promise<void> {
  let problem = 'not configured'
  try {
    const to = (env.NOTIFY_TO ?? '').split(',').map(email => email.trim()).filter(Boolean)
    if (env.RESEND_API_KEY && env.NOTIFY_FROM && env.MANAGER_ORIGIN && to.length) {
      problem = 'no answer'
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(10_000),
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env.NOTIFY_FROM, to, subject: 'A new hire packet is ready', text: `Sign in to review it: ${env.MANAGER_ORIGIN}` }),
      })
      if (response.ok) return
      problem = `status ${response.status}`
    }
  } catch { /* recorded below */ }
  await logEvent(env.DB, { hireId, actor: 'system', action: 'notify_failed', detail: problem }).catch(() => {})
}
