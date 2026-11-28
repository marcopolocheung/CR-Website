# Inventory form restoration — November 28, 2026

Implemented for owner review. No merge, deployment, Worker, API, migration or design-bank change.

## Approved correction and result

The owner selected the original sheet layout and original everyday controls. The pre-overhaul implementation at `a0c7e58` supplies the presentation reference; current persistence and access safeguards remain authoritative.

- Restored ITEM / SUP / Use / INV / ORDER tables, original names/order, gray shading, blue entries, accounts and notes. INV and ORDER are directly editable; ✓ and the existing suggestion calculation remain. The default built-in CR3 catalog contains 134 items.
- Kept Count date, Save count, Print, supplier selection and the supplier-grouped checklist with Copy and manual Marked ordered checkboxes. Supplier selection now consistently filters the sheet and its checklist. The full printed report always includes all rows.
- Removed the four-tab bar, tall counting rows, progress panel, search, section/state filters, Skip actions, per-row ORDER disclosures and routine explanatory paragraphs. Save state appears once; actual problems retain actionable messages.
- More contains secondary navigation, checklist print, Clear count and device recovery. Item editing/history retain their existing behavior and have Back to inventory links. `#orders` reaches the checklist on the same sheet; existing hashes, Back/Forward and route variants remain compatible.
- Desktop shows up to four preceding count dates. Below 1024px those columns are hidden; tables retain their form structure inside keyboard-accessible horizontal scroll regions. Entry fields and ✓ targets are at least 44px high.
- Existing device envelopes, catalog snapshots/archives, unknown IDs and skip/section metadata remain readable. A saved section never narrows the restored sheet; entering INV removes an old skip marker. Server writes remain only existing `counts` fields (`inv`, `order`, optional `done`).

## Review evidence

- Before: [overhaul Count screen](../evidence/step-12a/screens/count-desktop.png).
- After with the real built-in item list and synthetic values: [desktop](../evidence/inventory-form-restoration/screens/original-sheet-desktop.png), [phone](../evidence/inventory-form-restoration/screens/original-sheet-phone.png), [full printed form](../evidence/inventory-form-restoration/screens/original-catalog-full.pdf).
- [Fixture screenshots and reports](../evidence/inventory-form-restoration/screens/), [counting scenarios](../evidence/inventory-form-restoration/counting/results.json), [view/history scenarios](../evidence/inventory-form-restoration/screens/results.json).
- [Build identity, REA evidence and limitations](../../investigations/inventory-form-restoration-2026-11-28.md); [source hashes](../evidence/inventory-form-restoration/source-hashes.json).

The final validation build uses `/tmp/cr-inventory-review`, a detached checkout of `0e6c57cbd2b70a2792b6f31bca00857d11374817` plus only the inventory correction. Inventory components/tests and inventory translation entries match this working tree; full-file hashes retain the original verification base. Other scheduler-assistant changes arrived concurrently in the shared checkout; an attempted shared build failed on unrelated `assistant.busy` / `assistant.quota` translation-key types in CashHistory. Those changes were preserved. The isolated build passes with the same installed dependencies; [the shared failure](../evidence/inventory-form-restoration/checks/shared-build-unrelated.txt) is retained separately.

## Checks and observed behavior

Logs are under [checks](../evidence/inventory-form-restoration/checks/). Browser runner: Playwright 1.65.2 / Chromium 159.0.8154.6, disposable contexts, synthetic loopback API responses, external requests blocked. No live service or real staff records were used.

| Check | Result |
| --- | --- |
| `npm run cashout:test` | 54 pass, including inventory calculations, metadata and history contracts |
| `npm run internal:session:test`; `npm run recovery:test` | 7 + 7 pass |
| `node --import jiti/register --test src/lib/internal-tools/i18n/i18n.test.ts src/lib/internal-tools/contracts.test.ts` | 9 pass |
| `npx tsc --noEmit`; loopback `npm run build`; `npm run seo:check`; tracker check | Pass in isolated checkout |
| `scripts/test-inventory-counting.py` | 10 scenario groups pass |
| `scripts/test-inventory-views.py` | 11 scenario groups pass |
| Guarded `scripts/test-internal-recovery.py` | Route/reload cancellation, offline/auth retention, original-base 409 recovery, bilingual compare/export, one in-flight save and quota recovery pass |
| `scripts/test-internal-shell.py`; guarded `scripts/test-internal-session.py` | 11 + 14 scenario groups pass |
| Built-in catalog capture | 134 original items, shading, suggestion, bounded phone layout and full PDF pass |

The browser scenarios cover blank/zero/fraction/text/✓ fields, legacy skips/section restoration and skip removal on entry, direct ORDER overrides, checklist marks/copy/save/reload, supplier filtering, clear cancellation and draft-only clearing, failed baseline loads, late saves/reads, date cancellation, denied storage, unreadable-byte downloads, stable IDs, catalog conflicts/adoption, independent saved-history browsing, stale/expired lookups and print isolation.

Layouts cover 1440/768/375px and 320px with 200% text and Spanish, keyboard focus/scrolling and reduced motion. Reports preserve original English output despite Spanish screen language. Independent PDF assertions cover selected server fields, raw notation, unknown IDs, all five date pairs and checklist supplier selection. The built-in catalog report is seven pages; synthetic full/saved/checklist reports are four/four/one pages. Rendered first pages were visually inspected.

Existing recovery/session tests were adapted to the More trigger and renamed editing action. The recovery departure fixture now points to public Home: Schedule is inside the retained shell, so it no longer tests leaving that shell. No behavioral assertion was removed to hide a failure.

## Review boundary and rollback

Review the restored sheet, direct INV/ORDER editing, supplier checklist, phone scrolling and paper output before further overhaul work. Physical devices/software keyboards, staff acceptance and live persistence remain unverified. No new service capability is asserted.

Rollback only the scoped inventory UI, translation and browser-selector changes through reviewed Git history. Retain existing device keys/envelopes, archives, original recovery bytes, item identities and shared records. Do not reset unrelated working-tree changes or erase data. Stop here for review.

## Independent PR validation — November 28, 2026

The PR branch `fix/inventory-original-form` is based directly on main `d125670a0107ffdf80b21bddbd35487576628c33`, excluding the unmerged AI-assistant work. It applies the same inventory correction; components/tests and inventory translation entries match the original verified implementation. Full-file hashes for this base are in [the PR manifest](../evidence/inventory-form-restoration/pr-source-hashes.json). The earlier artifact manifest and REA evidence retain their original `0e6c57c` base identity.

- `npm run check`: **438 tests pass**, including types and tracker checks ([log](../evidence/inventory-form-restoration/checks/pr-check.txt)).
- Production build with the explicit loopback overrides: pass ([log](../evidence/inventory-form-restoration/checks/pr-build.txt)).
- `npm run seo:check`: pass ([log](../evidence/inventory-form-restoration/checks/pr-seo.txt)).
- `scripts/test-inventory-views.py http://127.0.0.1:3050 --artifacts /tmp/cr-inventory-pr-views`: all 11 scenario groups pass, zero page errors/external attempts ([log](../evidence/inventory-form-restoration/checks/pr-views.txt)).

The shared-checkout type error described above is absent from this independent branch. No merge or deployment occurred.
