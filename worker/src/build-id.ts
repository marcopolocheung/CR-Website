// The Worker's build stamp, reported by GET /api/health as `build`.
//
// scripts/build-worker.mjs replaces this placeholder in worker/dashboard.js with
// a hash of the bundle, and writes the same hash to worker/build.json, which the
// site reads. When the stamps differ, the live Worker is not the one this site
// was built for. The placeholder stays when the Worker runs from source (tests,
// `wrangler dev`), which the site treats as a local build.
export const WORKER_BUILD: string = '__WORKER_BUILD__'
