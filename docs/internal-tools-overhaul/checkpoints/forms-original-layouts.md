# Quick New form and original form layouts — November 29, 2026

The owner reviewed both changes on the test page and asked for a pull request ("good open a r for this design"). That followed a question asking whether the forms looked right and whether to update the seven tests below and open the PR. Built on `claude/quick-new-form`, from `1c4a2a9` (main). Owner-requested change outside the numbered steps; Step 14b isn't started. No Worker, API or saved-data change. Not merged or deployed.

## What changed

- **New form:** one dialog (date, your name, store, plus type from the header button) goes straight into the form. The store is required the first time, then remembered on the device (`cr-forms-store`). It isn't defaulted because a saved digital form's store can't be changed. The name is never remembered. Open work is checked before the dialog opens, so nothing typed there is lost.
- **Existing drafts:** resumed only from Drafts & saved. New form no longer lists drafts for the same store and date.
- **Original layouts:** all five digital forms copy their originals for filling in, review, saved records and print. This reverses the Step 13 / FORM-03 sectioned editor at the owner's request, as with the inventory sheet. It also overrides, for these forms, the design-bank guidance that entry screens needn't copy the paper. `PaperForm` replaces `FormContent`, `WriteUpPaper` and `DigitalForm`. The section shortcuts and per-section Edit buttons are removed; **Edit answers** remains.
- **Extra details:** complaint `resolution` and pay raise `payBasis` and `reason` aren't on the originals. The owner kept them, so they appear below the form and print. Printouts of the four digital types also show store, form date and preparer.
- **Not typed in:** the pay raise SSN (never stored) and the injury "Others" blank (no stored field).
- **Where (injury):** the three lines share one stored answer. Typing on a line ticks its box, and changing the box keeps the text. If no box is ticked, the text shows beside "Location of Incidence:".
- **Clock fix:** form drafts stopped saving if the device clock moved back to before the draft was created. This could also lose the already-saved marker that guards against saving twice. `updatedAt` is now never earlier than `createdAt`. A simulated clock change reproduced the failure on this branch before the fix; main has the same save line. Cash counts had the same bug. It was reproduced later and is fixed separately: see [the cash clock checkpoint](cash-clock-fix.md).

## Wording to confirm

Obvious misspellings are corrected. Two corrections could be read another way, and the owner hasn't confirmed them:

| Original | Now |
| --- | --- |
| "I have reveived the performance record" (pay raise) | "reviewed" (could be "received") |
| "Incorrect Changes on Credit Card" (complaint) | "Charges" (stored value unchanged) |

## Checks

| Check | Result |
| --- | --- |
| `npm run check:full` | Pass: 522 tests, 0 failures |
| `npm run build` | Pass |
| `scripts/test-forms-quick-start.py` (new) | Pass: code in the dialog, required fields, remembered store, clock moving back, full storage, Spanish at 390px and 320px (200% text at 320px) |
| `scripts/test-forms-paper.py` (new) | Pass: original wording, logos, each text answer saved in its own field and reviewed, English print, stored choices, Where lines, errors, no SSN entry, Spanish at 390px and 320px (200% text at 320px) |
| `test-forms-list.py`, `test-internal-files.py`, unmodified | Pass |
| PDF review, Chromium, Letter, 0.4in margins | The write-up is two pages with short answers; the others are one. Injury and payroll answers at about the 3,000-character limit were checked page by page, and the lines stay aligned with the text onto page 2. |

### Existing tests updated

All seven pass against the local static build. They cover the same behavior unless noted.

| Test | What changed |
| --- | --- |
| `test-forms-compat.py` | Original capital letters (ATTENDANCE, VERBAL) |
| `test-forms-workspace.py` | Original wording, and **Edit answers** replaces the removed per-section Edit button and its focus check. 14 groups |
| `test-forms-files-tab.py` | Checks the dialog after unlocking and the form heading after starting. Also checks that the store is remembered |
| `test-forms-drafts.py` | Drafts are resumed, filtered by store, recovered and checked for already-saved copies in Drafts & saved. Closing a form must focus the heading and select the Draft filter; it no longer returns focus to the old start page |
| `test-internal-shell.py` | Resumes from Drafts & saved. 11 scenarios |
| `test-internal-session.py` | Resumes from Drafts & saved. 14 scenarios |
| `test-digital-forms.py` | Uses the dialog, resumes from Drafts & saved, and uses the original wording. Ran against a temporary local Worker with `--compatibility-date 2026-05-03`, as in the [earlier checkpoint](forms-files-tab.md) |

`test-internal-home-reports.py` also uses the removed start page. It was already outdated, so it wasn't changed or run.

## Limits

- Layouts were compared with both PDFs and with approximate drawings of the Excel files, made without Office. The test computer doesn't have Arial, so text may wrap differently elsewhere.
- The letterhead is cropped from the scanned injury report. The other three forms use the website's logo, which has the same lettering.
- Rows are taller than on paper, especially on touchscreens.
- Not tested: physical phones and tablets, a real printer, Safari, Firefox, staff use, live services.
- Rollback: revert this change. Drafts and saved records keep their formats.
