# Employee-hours import compatibility checkpoint

December 3, 2026. Baseline: `0e6c57c`, existing working checkout. Unrelated inventory edits and original notes files preserved. No deployment or production writes.

## Implemented

- Review accepts a missing employee-ID column, retaining empty IDs and physical source rows. Strict export validation continues to require IDs.
- Explicit US two-digit years mean 2000–2099. Validation, review and chronological ordering use the shared parser, including invalid calendar/DST detection.
- Bulk matching shows the shifts for each trimmed name and assigns their exact fingerprint/row keys. Individual selectors remain available for same-name employees. Matches require the existing directory save before export; names are never saved as identity keys.
- Range mismatch warning shows source and selected dates in English/Spanish. Existing review acknowledgement remains required and invalidates on context/mapping changes.
- Generator independently rejects invalid metadata, empty input, excluded rows and unresolved IDs.
- Workbook widths, fonts, row heights, borders, separators, totals and merges follow the supplied reference. Dynamic print area, portrait margins, one-page width, unlimited height, store/pay-period header and page numbers replace missing print setup. Date headers and filename use selected metadata.

## Evidence

`npm run imports:test`: 59 passed, zero failures. Added name-only/two-digit-year and direct-generator boundary regressions. `npx tsc --noEmit` passed. Final `npm run build` and `npm run seo:check` passed after the date-header/sort adjustment.

Read-only local acceptance exercised the supplied CSV through parsing, review and serialized/reloaded ExcelJS output, using test-only IDs:

| Period | Included | Excluded | Total | Regular | Overtime |
| --- | --- | --- | --- | --- | --- |
| November 15–28 | 254 | 0 | 1689.31 | 1510.97 | 178.34 |
| November 14–27 | 238 | 16 | 1565.21 | 1431.88 | 133.33 |

Excluded hours for the second period: 124.10. Reload verified nonempty report, reference column width, print-height setting and period header. Original November 1–7 workbook was inspected as formatting evidence; no employee data copied to application assets.

## PR integration

Rebased the hours-only change onto `b3212b9` (current origin/main) in an isolated worktree. Retained the newer paper hours screen and applied parser changes in `source-rows.ts`, where main now owns row validation. Only the two hours translation keys were copied; inventory edits and notes are excluded. On this base, `npm run imports:test` passed all 61 tests, `npx tsc --noEmit`, `npm run build` and `npm run seo:check` passed.

## Review gates and limitations

Automated domain correctness passed. Browser/visual, keyboard/touch and printed-paper review remain pending: the current Python environment lacks `playwright` (`ModuleNotFoundError`). Workbook structure checks do not establish rendered pagination. Real employee identities still require manager matching; test-only identities were never persisted or distributed as a real payroll report. Directory API/schema unchanged; live backend readiness and conflict/persistence browser scenarios not verified in this checkpoint.

The supplied empty workbook's exact generating version is unknown. Current empty-export rejection was preserved and covered, not attributed to an unverified runtime cause.

Owner review and release remain pending. Roll back the hours compatibility patch through source control while retaining saved directories, drafts, history and original notes. Existing snapshot and directory formats remain unchanged.
