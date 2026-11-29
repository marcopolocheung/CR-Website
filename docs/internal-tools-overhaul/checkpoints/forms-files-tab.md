# Forms and Files in one tab — November 29, 2026

The owner reviewed the test page ("Looks really good") and approved updating the six browser tests and opening a pull request. Built on `claude/forms-files-tab`, from `55db294` (main). Owner-requested change outside the numbered steps; Step 14b isn't started. No Worker, API or saved-data change. Not merged or deployed.

## What changed

- **One menu item:** Files moved from the menu to a Forms tab. `/internal/files` redirects to `/internal/forms#files`. Files stays loaded after its first visit, so switching tabs keeps uploads and filters.
- **Blank forms open first**, without a code. `#saved` opens the shared list. Old `#drafts` links open it showing drafts only.
- **Previews:** each card shows the form's first page. `scripts/build-form-previews.py` makes the pictures in `public/internal/form-previews/`; rerun it after replacing a form.
- **New form on cards:** the five blanks with a digital version start that form. If locked, the code prompt comes first.
- **Drafts & saved:** one list with the same search, type, store and date filters, plus All / Saved / Draft. Search matches person, store and date for both, labels on saved forms, and preparers on drafts (the saved list doesn't include preparers). Recovery copies and already-saved device copies stay below the list.
- **Store filter:** saved write-ups don't record a store. Choosing a store hides them, and a note says so.
- **Re-selecting Forms:** a menu link that only drops the hash used to reload the page, which locked the session. `NavigationProtection` now handles it without a reload, for every internal page.

## Palette extension

Approved design bank 1.0 is unchanged. File badges in Blank forms and Files use these colors and always spell out the extension.

| Type | Token | Color |
| --- | --- | --- |
| PDF | `--cr-file-pdf` | `#b3261e` |
| Word (`.doc`, `.docx`) | `--cr-file-word` | `#1a5fb4` |
| Excel (`.xls`, `.xlsx`) | `--cr-file-excel` | `#1b7a43` |
| Everything else, including CSV and photos | `--cr-file-other` | `#5f6368` |

## Checks

| Check | Result |
| --- | --- |
| `npm run check:full` | Pass: 522 tests, 0 failures |
| `npm run build` | Pass |
| `scripts/test-forms-files-tab.py` (new) | Pass: 1440px English; 390px and 320px Spanish |
| `scripts/test-forms-compat.py`, unmodified | Pass |

### Existing tests updated for the new layout

The owner approved these six updates on November 29, 2026. All six pass against the local static build.

| Test | What changed |
| --- | --- |
| `test-forms-list.py` | Opens `#saved`; new wording and column order |
| `test-forms-workspace.py` | Drafts are checked in the shared list; bare and unknown links open Blank forms; `#saved` and `#drafts` open the shared list, and `#drafts` must select the Draft filter. 14 groups, including 320px Spanish at 200% text |
| `test-internal-files.py` | Files is a Forms tab. It still opens `/internal/files`, which also checks the redirect. 7 groups |
| `test-internal-shell.py` | Six menu items. 11 scenarios |
| `test-forms-drafts.py` | Opens `#saved`; new wording. The leave-page check now uses `/menu`: the schedule opens inside the shared shell, so it no longer triggers the warning. The old check also failed on unmodified main (line 109) |
| `test-digital-forms.py` | The unfinished injury draft is now in the list, so saved and draft rows are counted separately. Ran against a temporary local Worker |

The local Worker needed `--compatibility-date 2026-05-03`. `worker/wrangler.local.jsonc` asks for 2026-09-01, which the installed Wrangler 4.86.0 doesn't support, so `wrangler dev` fails with that config on main too. The config is unchanged.

## Limits

- Previews are approximate. PDFs are exact, but Excel and Word pages are redrawn without Office, and logos stored as WMF/EMF are missing. Downloads are the original files.
- The Files tab still needs the owner's D1/R2 setup; without it, it shows the existing "not set up" message.
- Not tested: physical phones and tablets, staff use, live services.
- The review page uses the real screens with made-up data. It leaves out the AI chat and the other tools, replaces menu navigation, and can't open or download files or print.
- Rollback: revert this change. Drafts, records and files keep their formats.
