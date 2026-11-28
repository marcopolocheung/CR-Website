# Inventory form restoration: local artifact and browser evidence

November 28, 2026. See the [implementation checkpoint](../internal-tools-overhaul/checkpoints/inventory-form-restoration.md) and [source/build manifest](../internal-tools-overhaul/evidence/inventory-form-restoration/source-hashes.json).

## Target and evidence identity

The final artifact is `/tmp/cr-inventory-review/out`, built from `0e6c57cbd2b70a2792b6f31bca00857d11374817` plus the scoped [inventory patch](../internal-tools-overhaul/evidence/inventory-form-restoration/implementation.patch.gz). Inventory components/tests match the working tree byte-for-byte; translation entries match, with base-specific full-file hashes retained separately. The separate checkout excludes concurrent scheduler-assistant edits that failed a shared build; those edits were preserved. The frontend was statically served at `http://127.0.0.1:3049`. API responses were intercepted at loopback port 8787 using disposable Chromium contexts and synthetic records; external requests were blocked.

REA 6.8.0 ran `rea-project analyze /tmp/cr-inventory-review/out --source-path _next/static/chunks/1e8e09701e26cc99.js --project /home/unusn/CR`. Raw static results remain in `.rea/runs/20261128T190711.883294Z-ffe753fd/`; the summary was read first.

- Export SHA-256: `6353cc5c0d0831690f8b702050505b9eb2ee7c0bb31e7b54bfd4dca67d960953`.
- Selected inventory chunk SHA-256: `265671b98252c91544a4e6466bb58a56aa7c34b5ff6a8ceec31de8f5078b2f06`; 53659 bytes.
- Parent Evidence: `ev_e9e55c2345e752a5013d12126e7a02126dc8a5ea4d956b75eb3ad7db57176f7e`; summary Evidence: `ev_4a014a472153ee3ec0a0126d84fee89df80a498cb8abe8c7851e5c75b2458901`.
- Parsed one selected JavaScript file, 15,205 AST nodes, zero parse failures. Eighty inventoried files remain outside static scope; application and semantic graphs are partial, with 80 application and 3,963 semantic unknowns. Complete-within-view summary coverage does not establish complete application coverage or runtime correctness.

Portable [summary](../internal-tools-overhaul/evidence/inventory-form-restoration/rea/artifact-summary.json) and [run](../internal-tools-overhaul/evidence/inventory-form-restoration/rea/artifact-run.json) retain the full limits. Earlier runs under `.rea/runs/` correspond to intermediate CSS/builds and are superseded for final identity.

## Runtime observations and independent checks

Playwright performed the declared synthetic interactions and assertions. REA passively observed the selected browser pages after those actions; it did not click, edit, save or establish the earlier interaction history.

- Count: Evidence `ev_21e569b4b4da967bc7b8ca674e0d23c0704e7dee25ccb46e7530dfd33933c094`, target `108EDCB1F3AA2B919EDF02FA686CB8E3`, URL `http://127.0.0.1:3049/internal/inventory/#count`. Raw run `.rea/runs/20261128T190725.833741Z-872ea890/`; portable [page](../internal-tools-overhaul/evidence/inventory-form-restoration/rea/count-page.json) and [run](../internal-tools-overhaul/evidence/inventory-form-restoration/rea/count-run.json).
- History: Evidence `ev_cc30cd7364778c31d455d9aa0baf2e19e2d728a6018bda939a4a07fc3dff0b29`, target `ED8F340C7E22C0AE2A0C3CBAF592FC77`, URL `http://127.0.0.1:3049/internal/inventory/#history`. Raw run `.rea/runs/20261128T190732.622209Z-fe1e71e5/`; portable [page](../internal-tools-overhaul/evidence/inventory-form-restoration/rea/history-page.json) and [run](../internal-tools-overhaul/evidence/inventory-form-restoration/rea/history-run.json).

The inventory suites assert the restored table's direct raw INV/ORDER fields, four prior date pairs, old metadata compatibility, catalog identity/recovery, unchanged write fields, failed/late reads and saves, and independent server-only history browsing. Print assertions independently check full/saved/checklist PDFs and all date/value pairs. The built-in 134-item catalog additionally verifies original gray shading and suggestions; screenshots and a full report use synthetic counts. See the checkpoint for commands and observed results.

## Limits and unknowns

Passive captures have no artifact digest identity. They are attach-window observations with policy filtering, not a record of prior network/console activity; raw credentials, header/body collections and storage values are excluded. Requested accessibility text and storage key names do not prove persistence. Script URLs associate captures with the local test run; no runtime/source digest reconciliation is claimed.

Evidence is limited to local Chromium 159.0.8154.6, synthetic APIs, the requested viewports/languages, keyboard interaction and generated PDFs. Physical touch/software keyboards, printer margins, staff acceptance, live persistence and deployed behavior remain unverified. No backend capability, Worker schema or API changed. No merge or deployment occurred.

## Main-based PR follow-up

The inventory PR is based directly on main, independently of the unmerged AI work used as the original verification base. See [PR validation](../internal-tools-overhaul/checkpoints/inventory-form-restoration.md#independent-pr-validation--november-28-2026) and [PR source hashes](../internal-tools-overhaul/evidence/inventory-form-restoration/pr-source-hashes.json). Types, build, SEO, all 438 repository tests and all 11 inventory view/history browser groups pass on this base.

Passive History Evidence `ev_142a4d5789d6ec2a3ad8c94a04b1f68e42c07a7a1669d99885e615b625428398` observes target `78B7E21B7E814AE3B44CD9B8D4B0B182` at `http://127.0.0.1:3050/internal/inventory/#history`. The [page](../internal-tools-overhaul/evidence/inventory-form-restoration/rea/pr-history-page.json) and [run](../internal-tools-overhaul/evidence/inventory-form-restoration/rea/pr-history-run.json) retain attach-window limits. This follow-up does not replace the earlier static artifact identity or claim digest reconciliation.
