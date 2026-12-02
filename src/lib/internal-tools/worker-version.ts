import stamp from '../../../worker/build.json'
import { getScheduleApiBase } from '../schedule-store'

/**
 * The site and the Worker deploy separately: merging to main publishes the
 * site at once, but the Worker changes only when someone pastes
 * worker/dashboard.js into Cloudflare. Until then, features that need the new
 * Worker fail in ways that look like ordinary errors.
 *
 * scripts/build-worker.mjs stamps the bundle with a hash and writes the same
 * hash to worker/build.json. GET /api/health reports the live stamp; comparing
 * the two tells whether the live Worker is the one this site was built for.
 */
export const EXPECTED_WORKER_BUILD: string = stamp.build

/** Left in place when the Worker runs from source (tests, `wrangler dev`). */
const SOURCE_BUILD = '__WORKER_BUILD__'

export type WorkerVersion =
  /** The live Worker is the one this site was built for. */
  | { state: 'current'; expected: string; live: string }
  /** A local Worker run from source, or a loopback API: nothing to paste. */
  | { state: 'local'; expected: string }
  /** The live Worker predates build stamps, so it is older than this site. */
  | { state: 'behind'; expected: string; live: null }
  /** The live Worker came from a different build. */
  | { state: 'different'; expected: string; live: string }
  /** The health check failed; say nothing rather than guess. */
  | { state: 'unknown'; expected: string }

export function compareWorkerBuild(expected: string, health: unknown): WorkerVersion {
  if (!health || typeof health !== 'object' || (health as { ok?: unknown }).ok !== true) return { state: 'unknown', expected }
  const live = (health as { build?: unknown }).build
  if (live === undefined) return { state: 'behind', expected, live: null }
  if (typeof live !== 'string' || !live) return { state: 'unknown', expected }
  if (live === SOURCE_BUILD) return { state: 'local', expected }
  return live === expected ? { state: 'current', expected, live } : { state: 'different', expected, live }
}

/** Shows whether a version needs someone to paste worker/dashboard.js. */
export function needsWorkerUpdate(version: WorkerVersion): version is Extract<WorkerVersion, { state: 'behind' | 'different' }> {
  return version.state === 'behind' || version.state === 'different'
}

function isLoopback(base: string): boolean {
  try {
    const host = new URL(base).hostname
    return host === 'localhost' || host === '[::1]' || /^127\./.test(host)
  } catch { return false }
}

let pending: Promise<WorkerVersion> | null = null

/**
 * Asks the Worker once per page load. Local and loopback APIs are never asked:
 * they serve source builds and browser fixtures.
 */
export function checkWorkerVersion(options: { base?: string; fetch?: typeof fetch; expected?: string; fresh?: boolean } = {}): Promise<WorkerVersion> {
  const base = options.base ?? getScheduleApiBase()
  const expected = options.expected ?? EXPECTED_WORKER_BUILD
  if (isLoopback(base)) return Promise.resolve({ state: 'local', expected })
  if (pending && !options.fresh) return pending
  const request = (options.fetch ?? fetch)(`${base}/api/health`, { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    .then(response => response.ok ? response.json() : null)
    .then(body => compareWorkerBuild(expected, body))
    .catch((): WorkerVersion => ({ state: 'unknown', expected }))
  if (!options.fresh) pending = request
  return request
}
