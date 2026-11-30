# Cash works like Forms — November 29, 2026

The owner liked how easy Forms was and asked for the same in the cash count, daily sales report, employee hours, and scheduled vs actual. They reviewed three versions on the test page, then asked for a clearer confirmation message, the Still open button in Forms too, and a pull request ("this can go into pr, open it"). That followed an offer to update the older tests for the new screens. Built on `claude/cash-like-forms` from 5d1af35.

## What changed

- **Same steps for all four:** card, start box, sheet, review, then save or download. Drafts & saved has one search. [The module notes](../../dashboard/modules/bookkeeping.md) cover the rules.
- **Cash count:** every drawer is on one sheet, in the original's order. Each bill or coin has up and down arrows for both its count and its amount. At the owner's request, the keypad is gone. AM is gold and PM is dark blue.
- **Over and under:** green with + and red with −, in the cash count and for over/short and Delta on the sales report.
- **Changing a count's store or date:** nothing moves until the user chooses. A moved count's old draft is removed only after the new one is saved on the device, and only if no save was ever attempted.
- **Sales report:** amounts filled from another day's cash count and not edited since are cleared when the date or store changes. If none of the four were edited, they refill from the new day's count when Cash is unlocked. Typed amounts stay.
- **Saved reports** are found in Drafts & saved instead of on each sheet. The Worker still needs the exact store and dates.
- **Still open:** a small button opens a list of open work, in both Cash and Forms. Starting another cash count, sales report, hours sheet or unsaved form names the one already open.

Calculations, workbook files, saved-record formats, `useCashSave.ts` and the Worker are unchanged.

## Problems the older tests found

All are fixed. The first five are problems in this redesign. The sixth was a timing problem in the new start box.

1. Count boxes and arrows were 43px tall on touchscreens, 1px below the minimum.
2. Printing while filling in a count cut off long cashier names.
3. Printing a count could add a blank page. The site's minimum page height also applied to paper, so it's now turned off for printing on every page in that layout.
4. The comparison's notes, coverage and combined hours had stopped printing.
5. Two steps lost the user's place. Sales review jumped past the sheet to its checks, and editing a comparison discarded the finished report, so a failed reload could lose it.
6. The start box moved focus to its first field a moment late, which could put fast typing in the wrong field.

## Checks

| Check | Result |
| --- | --- |
| `npm run check:full` | Pass: 528 tests, 0 failures |
| `npm run build`, `npm run seo:check`, `npm run agent:test` | Pass |
| Browser tests, final build | 40 of 43 pass. The other three also fail on `main`, as described below |
| `scripts/test-cash-sheets.py` (new) | Pass. Two causes of random failures were reproduced: the start box was fixed, and the test now waits for the heading to take focus after changing tabs. It then passed eight times in a row, and once more in the final run |
| Printing, Chromium, Letter | One AM and one PM drawer fit on one page, both filling in and in review. `main` uses three pages |

To compare, the same tests (except the new one) ran on a separate build of `main`. Every test that passed there passes here. `test-cashout-entry.py`, `test-internal-language.py` and `test-internal-home-reports.py` fail on `main` and pass here. They were updated for the new screens, and where needed for an outdated Unlock step and an old Forms button.

| Still failing on both | Why |
| --- | --- |
| `test-back-navigation.py` | Stops at an inventory field before reaching Cash. Its Cash steps were updated. With the inventory field steps skipped, the rest passes |
| `test-digital-forms.py` | Needs a local Worker, which wasn't running |
| `test-special-hours.py` | Can't find the "Open the scheduler" button. Not related to Cash, and not changed |

Not run: `test-scheduling-agent.py`, `test-scheduler-prototype.py` and `test-internal-primitives.py`.

### Existing tests updated

27 tests and `import_browser_helpers.py` changed. Twenty-four cover Cash, imports and shared tools. The other three are Forms tests (`forms-workspace`, `forms-files-tab` and `forms-quick-start`) that now use Still open. Shared Cash steps are in the new `cash_sheet_steps.py`. Most changes only affect how a test reaches a screen, what that screen is called, or where a message or field appears. These checks changed because the design did:

| Old check | Now |
| --- | --- |
| Keypad entry, size and focus | Removed with the keypad. Arrows and the Up and Down keys are tested instead |
| Choosing one drawer at a time, including by keyboard | Removed, because every drawer is on one sheet. Tests check that all drawers show and print, and that a mistake in any drawer stops Review |
| "1 of 11 denomination counts entered" | That line is gone. Tests check that the draft stores blank and 0 differently |
| Arrow, Home and End keys on the old tabs | The tabs are now links. Tests use Tab, Enter and touch |
| Edits made while a save is being sent stay unsaved | Edits are blocked until the save finishes. Later edits are still marked unsaved |
| Save stops on an invalid entry | Review stops on it, so Save can't be reached |
| A count's store and date are locked | They can be changed, but nothing moves until the user makes a choice |
| A missing sales location is flagged | The start box requires a location, so a missing date is tested instead |
| An hours sheet with no preparer can't be locked | Still tested by clearing the name. A complete sheet must be saved on the device before locking |
| The Save button can be reached on a short screen | Review must be on screen with nothing covering it |
| Saved days show the raw UTC time | They show local time, including seconds |
| Sales, hours and the comparison highlight Reports | They highlight Cash |
| Locking or reloading Cash shows the code box | The cards show first. Drafts & saved asks for the code and shows no records until it's entered |
| The sheet lists and reopens saved reports | Drafts & saved finds and reopens them |

## Limits

- Real phones and tablets, a real printer, Safari, Firefox, staff use, real Toast files and live services weren't tested.
- Touchscreens put each bill or coin on its own line, so the count is longer to scroll through.
- Sales and hours reports leave the list when the page reloads. Listing them all needs a Worker change.
- Scheduled vs Actual stays for now. The owner asked whether they'd requested it, and no record of that was found. Whether to keep it is still undecided.
- The two Forms wording questions in [the earlier checkpoint](forms-original-layouts.md) are still open.
- Rollback: revert this change. Drafts and saved records keep their formats. Moved counts stay under their new store and date.
