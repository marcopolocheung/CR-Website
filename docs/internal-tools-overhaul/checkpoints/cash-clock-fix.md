# Cash count clock fix — November 29, 2026

The owner asked for this fix in its own pull request. Built on `claude/cash-clock-fix`, from `3b3e485` (main, after PR #213). Owner-requested change outside the numbered steps. No Worker, API, calculation or saved-data format change. Not merged or deployed.

## Problem

If the device clock moved back to before the open count was started or resumed, `CashOut.tsx` set the draft's `updatedAt` earlier than `createdAt`. `validDraft` then refused every device copy until a change was made after the clock passed the start time. Reproduced with synthetic data and the clock moved back one hour:

- The screen showed the new count (7), but the device copy kept the old one (3). Reloading and resuming brought back 3.
- **Save drafts & lock** was refused, even after Save day.
- The "Could not save" box appeared. The second warning was hidden inside the collapsed draft section.
- **Save day** sent the right count. Pressing it again asked for a review and sent nothing. Its recovery data doesn't check draft timestamps.
- With no clock change, or with the clock moved back one second four seconds into a count, the copy saved normally.

## Fix

`updatedAt` is now never earlier than `createdAt`, the same rule form drafts use. The draft validation itself is unchanged. Inventory progress doesn't compare these times. The collapsed-section warning wasn't changed.

## Checks

| Check | Result |
| --- | --- |
| `scripts/test-cashout-clock.py` (new) | Failed on main (device copy 3, expected 7). Passes with the fix: changes, stored times, reload and resume, locking an unfinished count, Save day once, and locking afterward |
| `test-cashout-context.py`, `test-cashout-focused.py` (10 scenarios), `test-cashout-history.py` (16), unmodified | Pass |
| `test-internal-session.py` (14 scenarios), `test-internal-shell.py` (11), unmodified | Pass |
| `npm run check:full` | Pass: 522 tests, 0 failures |
| `npm run build`, `npm run seo:check` | Pass |
| `test-cashout-entry.py` | **Fails with and without this fix**, at line 199. The cash entry steps before it pass. It then waits for "Fill from cash-out" in the daily sales report; the sales report steps after that didn't run. The cause wasn't investigated and the test wasn't changed. Because the sandbox blocks writing to `/tmp`, both results come from a temporary copy with only its three output paths changed. |

## Limits

- Tested in Chromium with a simulated clock. Not tested on physical tablets, in other browsers or with live services.
- It isn't known whether this has happened in the stores. The fix can't recover changes that were never saved.
- After the clock moves back, the draft's "Saved" time can show when the count was started or resumed until the clock catches up.
- Rollback: revert this change. Draft and saved-day formats are unchanged.
