import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { Env } from './contract'
import { Refused } from './http'

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>()

/** The signed-in manager's email. Anything missing or wrong, settings included, refuses. */
export async function requireManager(request: Request, env: Env): Promise<string> {
  const { TEAM_DOMAIN: team, POLICY_AUD: audience } = env
  const allowed = (env.ALLOWED_EMAILS ?? '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean)
  const token = request.headers.get('Cf-Access-Jwt-Assertion')
  if (!team?.startsWith('https://') || !audience || !allowed.length || !token) throw new Refused('unauthorized')
  let email: unknown
  try {
    let keys = keySets.get(team)
    if (!keys) keySets.set(team, keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', team)))
    email = (await jwtVerify(token, keys, { issuer: team, audience, algorithms: ['RS256'], requiredClaims: ['exp'] })).payload.email
  } catch { throw new Refused('unauthorized') }
  if (typeof email !== 'string' || !allowed.includes(email.toLowerCase())) throw new Refused('forbidden')
  return email.toLowerCase()
}
