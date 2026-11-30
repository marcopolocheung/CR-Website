# Bookkeeping

`/internal/bookkeeping` — `Bookkeeping.tsx`, `SalesConverter.tsx`, `HoursConverter.tsx`, `src/lib/converter/*`.

**Constraint (from the owner, 2026-10-10):** converter *behavior* is frozen: same fields, same cells, same output file. Restyling is allowed. Everything below respects that: the changes are to the inputs around the converter and the page it sits on, not to `fillTemplate.js` / `parseCSV.js` output.

## Job

1. **Daily sales report:** take the three Toast exports for a day (general, lunch, dinner), add the cash-out figures, and produce the bookkeeping workbook.
2. **Employee hours:** take Toast's time-entries CSV for a pay period and produce the grouped hour log for payroll.

## What exists

**Cash** (`/internal/bookkeeping`) covers the cash count, daily sales report, employee hours, and scheduled vs actual. All four follow the Forms steps: pick a card, fill in a short start box, complete the sheet, review it, then save or download. The gaps and ideas below are from before this redesign (November 2026).

- **Tabs:** Cash sheets (the cards) and Drafts & saved. `#cash-out` opens the cards, `#count` shows an open count, and `#sales`, `#hours` and `#comparison` open that sheet or its start box. Cash stays highlighted in the menu for all four.
- **Open sheets** stay mounted. **Still open** lists the others, and Forms uses the same button. Opening a second sheet of the same kind asks first and names the one already open; the comparison is replaced without asking.
- **Manager code:** needed for the cash count and comparison. Sales and hours can start without it, but saving to the server needs it.
- **Changing a count's store or date:** nothing changes until the user chooses to move the count, start a blank one, look up that day, or keep the current one. Review, Print and Fill from Toast stay off until then. Moving saves the new draft first. It removes the old one only if no save was ever attempted; this is the only place a draft is removed.
- **Saving a count:** nothing can be edited while a save is being sent. `useCashSave.ts` still compares with the saved day and guards against saving twice.
- **Cash amounts on the sales report:** changing the store or date clears any amounts filled from a cash count and not edited since. If none of the four were edited, they refill from the new day's count when Cash is unlocked. Typed amounts stay.
- **Drafts & saved:** shows device drafts, saved cash days from the last 30 days, and sales and hours reports saved or found since the page loaded. The Worker can only find saved reports by exact store and dates, so listing them all would need a Worker change.
- **Colors:** over is green with +, under is red with −, AM is gold and PM is dark blue. The Excel files don't use them.
- **Printing:** one AM drawer and one PM drawer fit on one page. Long cashier names wrap. The comparison's notes and combined hours always print, even when hidden on screen.
- After changing how a sheet looks, rerun `scripts/build-sheet-previews.py` to update its card picture.
- The browser tests share their steps in `scripts/cash_sheet_steps.py` and `scripts/import_browser_helpers.py`.

## Gaps

| Gap | Why it matters |
|---|---|
| First name / last name / day of week typed every time | Day of week is derivable from the date. Name is the same person most days |
| "Fill from cash out" only works if the code was entered on *this page's* cash tab | Hidden dependency. With one shared gate (platform.md) it just works |
| Three file pickers with no hint which Toast report goes where | Most common failure for a new person |
| Errors like `Sheet "Payments summary" missing.` | Accurate but not actionable: which file? which export? |
| Status messages like "Done! XLSX downloaded." vs "Error parsing file." | Inconsistent tone; the error doesn't say what to do |
| Hours converter: plant/location typed as full address strings from `LOCATIONS` | Should follow the shell's store switcher |

## Ideal

### Daily sales report

```
Daily sales report                                     CR3 · Mon, Oct 20
1  Toast reports                         How to export these from Toast ▸
   General (Sales summary)   [Choose file]  ✓ SalesSummary_2026-10-20.xlsx
   Lunch                     [Choose file]
   Dinner                    [Choose file]
2  Cash out                              ✓ Filled from saved cash out (CR3, Oct 20)
   AM deposit $612.00   PM deposit $672.00   AM over/short −$1.25   PM +$0.40   [Edit]
3  Prepared by   [Maria Lopez ▾]
                                                 [Download sales report]
```

- **Date and store come from the shell.** Day of week is computed from the date (still written to the same cell, so behavior is unchanged).
- **Prepared by** remembers the last name on this device.
- **Cash-out figures fill automatically** when a saved cash out exists for that store + date; "Edit" reveals the four fields. If none is saved: "! No cash out saved for Oct 20. [Do cash out] or enter the figures."
- **File pickers check the file on selection**: does it have the sheets this slot needs? Wrong file → "This looks like the Lunch report. Put it in Lunch?" with one button. Checking sheet names is a read of `wb.SheetNames`; the converter's own parse stays the same.
- **"How to export these from Toast ▸"** opens 3–4 numbered steps with screenshots. Collapsed by default (progressive disclosure).
- One primary button, labeled with what it does: "Download sales report".
- **Drag and drop** all three files at once onto the card and auto-sort them by sheet names. Nice to have.

### Employee hours

- Store from the shell; dates default to the **last completed pay period** (set the pay-period rule once: weekly/biweekly, start day).
- After download, show a short preview: number of employees, total hours, and **anyone over 40 hours in a week**, highlighted. That's an overtime check payroll needs anyway, and it costs one pass over rows already parsed. Output file unchanged.

## Later (needs owner decision)

- **Pull from Toast automatically** instead of uploading exports. Toast has partner APIs, but access requires an approved integration **(verify)**. Probably not worth it at two stores; the upload flow is fine if it's fast.
- **Send to the accountant**: if the bookkeeping workbook goes to someone every day, add "Email to bookkeeper" (needs an email-sending service on the Worker). Otherwise skip.
- **Monthly close page**: one month's sales reports + cash differences + hours in one zip. Do this only if the owner currently assembles that by hand.

## Why

- Asking for something the system already knows (day of week, store, cash figures) is the most common usability failure in forms (GOV.UK: "ask for each piece of information only once").
- Checking files at selection time moves the error to the moment of the mistake, with a fix attached (NN/g error guidelines).
- Overtime is the single most expensive payroll mistake for hourly restaurants. Surfacing it from data already in hand is cheap.
