# Full width, schedule board and Staff & rules — November 28, 2026

Implemented for owner review on `claude/full-width-internal`, from `0dab58e`. This is part 1 of 2. Part 2 is the combined chat, its Worker changes and one small live AI test; it hasn't been started. No Worker, API, saved-data or prompt change. Not merged or deployed.

## Approved changes

The owner approved these from a preview made with the app's own components and made-up data, then said: "whole cell, that's okay to open it, just make it movable, go".

- **Full width:** internal tools fill the space beside the menu. Form pages, cash-counting tables, dialogs, code entry and long text keep their limits.
- **Schedule:** the week fills the tab. The open count sits beside the draft message, with **Review** when something needs attention. AM and PM color the whole cell.
- **Changed:** this replaces "Adjusted" with a green pill. It marks every spot whose person differs from the week as it was last built or opened (the existing `changedSlotIds`), including changes made by hand.
- **Movable panel:** the person/spot panel floats over the board and opens on the side away from the spot.
  - Drag **Move panel**, or use its arrow keys. Double-click it to put the panel back. Its position is kept until the page reloads and always stays inside the window, below the sticky header.
  - It hides while the manager chooses where someone goes, and closes when **Publish to staff** is chosen. A move never opens it. Escape closes it when focus is inside.
  - On phones it's a bottom sheet. The tapped spot and its menu scroll above it, and the page has room to scroll clear of it.
- **Staff & rules:** the staff list is never its own scroll area. Adding or editing someone, and the shift rules, open in a side panel that stays in view on wide screens. Role chips use the schedule's role colors. Introductory text is gone. **All weeks** / **This week** show what a save affects: kitchen crew saves apply to every week, while dining-room staff and all shift rules apply to the selected week.
- **Hours hover:** each day square shows available and scheduled hours for that date, by mouse, keyboard or tap. Only one is open at a time. It uses the week's resolved spots (including special hours), approved requests and unsaved edits. Suspended or off-the-list people are never shown as available, but any assigned shifts still appear.

A square gets the AM, PM or all-day color only when the person's hours cover that whole standard shift. Other hours show as custom. Longer kitchen hours, such as 6 AM–11 PM, count as all day.

## Palette extension

Approved design bank 1.0 is unchanged. This is a schedule-only extension. Text and an icon always repeat the meaning, so color is never the only cue.

| Meaning | Staff & rules square | Schedule cell |
| --- | --- | --- |
| AM | `#f6c945`, border `#8a6500` | `#fff3c6` |
| PM | `#1b2f66` | `#dbe4f7` |
| All day | `--cr-accent`, border `--cr-accent-ink` | Not used |

## Problems found while building

Each was fixed in the app:

- Returning to the scheduler could reopen the last requested editor and close a half-filled **Add employee** form. Found in review. A regression check passes, and fails when the bug is put back.
- A Staff & rules panel opened from another view didn't get focus. `test-scheduler-views.py` caught it.
- The floating panel covered the Publish panel's **Close**. `test-scheduler-planning.py` caught it.
- Every move opened the panel. On phones, it also covered the end of the page. `test-scheduler-planning.py` exposed both; each has a check that failed before its fix.
- The panel opened over the **Requests** tab and could cover **Set hours**. `test-scheduler-planning.py` exposed it. It now opens from the bottom, below those controls; its check failed before the fix.
- On phones, the panel could cover the tapped spot and its menu. Found in a screenshot. Its check failed before the fix.

## Tests changed

The owner approved updating tests tied to the old layouts. The behavior they check is kept, but the new design changes how they find things:

- `test-scheduler-views.py`: opens the editor and shift rules in the side panel. Checks **All weeks** / **This week** instead of "One crew for every week", and the shorter weekly hours text.
- `test-scheduler-planning.py`: a `coverage()` helper checks the new open count, the number of spots on the board and, where the old assertion did, the kept count.
- `test-schedule-snapshots.py`: opens shift rules with the shared helper.

New: `scripts/test-scheduler-layout.py` (board, panel, staff list and hours hover) and `src/components/scheduler/day-hours.test.ts`, which is included in `npm run check`.

## Checks

Browser tests ran in Chromium 159 against a static build, with made-up data and the API address set to a local one. No live service or AI was used.

| Check | Result |
| --- | --- |
| `npm run check:full` | Pass: 501 passed, 0 failed. Temporary folders were set for Wrangler's config, registry and logs, because its default folder is read-only in the sandbox. Before that, the Worker tests couldn't start. |
| `test-scheduler-layout.py` (new) | Pass. Staff list at 1920×950, 1440×800 and 390×844. Every day's hours checked against the weekly totals shown (70 hovers), plus suspension, approved time off, Spanish, keyboard and tap. Panel dragging, keyboard, window limits, resizing and phone layout. |
| `test-scheduler-views.py`, `test-scheduler-planning.py`, `test-scheduler-workspace.py` | Pass |
| `test-schedule-snapshots.py`, `test-schedule-requests.py`, `test-schedule-assistant.py` | Pass |
| `test-internal-shell.py`, `test-internal-primitives.py` | Pass |
| Full width only, before the schedule changes: cash history, Files, Inventory views, import history, hours stages and import review | Pass. Not rerun after the schedule changes. |

An `agent/` test failed once in an earlier fast check that ran alongside browser tests. It passed on its own every time after that, including in the final full check. This work doesn't change `agent/`.

Screenshots (made-up data): [schedule](../evidence/schedule-staff-layout/board-desktop.png), [moved panel](../evidence/schedule-staff-layout/panel-moved.png), [editing near the bottom of a long list](../evidence/schedule-staff-layout/staff-editor.png), [hours hover](../evidence/schedule-staff-layout/hours-hover.png).

## Known limits

- `test-special-hours.py`, `test-internal-home-reports.py` and `test-back-navigation.py` also fail with the original tests and the build from before the schedule changes. That build already had the full-width change. They were left unchanged:
  - **Home/reports** finds two **Unlock** buttons. **Back navigation** looks for an inventory field that's no longer there. Each fails with the same error before and after.
  - **Special hours** expects an old unlock button. With its unlock step and the renamed **Build week** button updated in a temporary copy, the same 7 checks pass and the same 3 fail before and after. Those 3 stop at other outdated steps, so they don't cover the rest of their workflows.
- "Changed" compares with the week as last built or opened, so publishing doesn't clear it.
- Real phones, Safari and screen readers haven't been tested.
- The current AI boxes stay until part 2 replaces them.

## Next

Owner review. Part 2 is approved, but starts only after this review. Pushing, merging and deploying each need a separate request.
