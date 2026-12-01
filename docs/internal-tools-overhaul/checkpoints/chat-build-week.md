# Build the week from the chat: December 1, 2026

The first part of using AI as little as possible: it only picks which code to run and with what settings. Built on `claude/chat-build-week` from `main` `0d4778f` and ready for the owner's review. It hasn't been pushed, merged or deployed, and hasn't used live AI. **The Worker changed:** after merging, the owner needs to paste `worker/dashboard.js` into Cloudflare. Design bank 1.0.

## Result

- **Build a preview (no AI):** the chat's four buttons run the existing scheduler in the browser. The draft changes only after **Apply to draft**, as one Undo step. If the draft, week or station changes first, the preview can't be applied.
- **Typed requests (one AI call):** for "Like last week, but Ana is off Friday and gets at most 18 hours," the AI returns only a strategy and a list of changes. Code checks them and does all the scheduling. If any of the request isn't supported, the chat asks a question and builds nothing.
- **AM or PM? (no AI):** buttons finish the change in the browser, using the draft from the original request.
- **Call-outs:** Build week now follows "not this shift" marks, except where that person has a Keep. Before, rebuilding put people back on the day they called out in **10 of 28** sample call-outs. Now it's 0 of 28.
- **Hour limits:** these can only be lower than someone's saved limit. They're listed on the schedule with **Remove**, apply only to that week's draft, and are never saved to Staff & rules or published as a rule. Start over clears marks and limits. Undo restores both.
- **Failures:** the draft doesn't change. The message says no schedule was **found**, not that none exists. It also lists what to check, such as Keeps, people not picked for a shift and hour limits.

The AI gets the same data as before. It never gets assignments, availability or saved hour limits. Follow-ups include the build request, but no assignments from the preview. Nothing in this change saves records.

## Owner decision: search limit

Weeks with marks or hour limits use a shorter search. The plan used 5,000 steps per search profile, and said to ask the owner if a freeze was over 3 seconds. **It was, and the owner chose 1,000 on December 1.** Other weeks keep the 250,000-step limit.

Longest freeze in headless Chromium on this computer, with 24 made-up people and the built-in shifts. The 5,000-step results come from three runs, and the 1,000-step results come from two:

| Station and test | 5,000 steps | 1,000 steps |
| --- | --- | --- |
| Every successful preview, all three layouts | 0.2–0.45 s | 0.25–0.5 s |
| CR3 Kitchen, no schedule found | **4.5–4.7 s** | **1.0–1.1 s** |
| CR2 Kitchen, no schedule found | up to 1.0 s | up to 1.0 s |

The layouts were CR3 Dining Room, CR3 Kitchen and CR2 Kitchen. Every sample week that worked at 5,000 steps also worked at 1,000. In Node, those weeks also worked at 500. A harder real week could be missed. Phones and real staff lists weren't timed.

## Found and fixed during the work

- **Old browser tabs would crash.** The site build from Task 3 showed "Application error" when it received a `build` reply. The new Worker sends that reply only if the site says it can show it (`supports: ['build']`). Otherwise, it sends a question the old chat can show.
- **The Build week failure message was wrong.** It said "There is no way to fill every spot," which a limited search can't prove. It also didn't mention marks or hour limits.
- **Focus was lost after Apply.** It jumped to the top of the page. Apply, the preview buttons and the AM/PM buttons now move it to the chat messages. The message box could open a phone's keyboard over the answer. This also fixes Apply for the older chat suggestions.

Each fix has a test. The message and focus tests failed before their fixes. The Worker's `supports` tests failed before that code was added.

## Checks

| Check | Result |
| --- | --- |
| `npm run check:full`, with temporary Wrangler folders | **555 passed, 0 failed** on the final code. 27 are new. |
| `test-schedule-build-chat.py` (new: `buttons`, `typed`, `shifts`) | Pass on the final code |
| `test-schedule-assistant.py`, `test-scheduler-layout.py`, `test-internal-shell.py` | Pass on the final code |
| `test-scheduler-views.py`, `test-scheduler-planning.py`, `test-scheduler-workspace.py`, `test-schedule-snapshots.py`, `test-schedule-requests.py` | Pass at the 1,000-step limit, but not rerun after the final focus fix. That fix changed only `AssistantChat.tsx`. |
| `worker/dashboard.js` | Matches the source; repeat builds match. The scheduler isn't in it, and a search for common key formats found none. |

- **Existing tests:** none were changed or removed. Two existing unit test files needed an updated import line. The rest is new tests.
- **How the browser tests ran:** Python Playwright 1.65.2 and Chromium build 1255, with the libraries in `~/.local/chromium-libs` and made-up API replies. The final site was built with `NEXT_PUBLIC_SCHEDULE_API=http://127.0.0.1:8787`. The workspace and shell scripts need that setting and `pypdf`. Before I used that setting, both scripts stopped at the manager code screen. The workspace script also passes on unchanged `main`. The shell script stopped on that copy only because it had no Git history.
- **Wording in `dashboard.js`:** it also includes English wording added in #212–#215, because the file hadn't been rebuilt since.
- **Screens checked:** 375px and 1440px. The failure message and hour limits were checked in both languages at both sizes. The preview card was checked in English at both sizes and in Spanish on a phone. The open preview buttons were checked on a phone in both languages. The AM/PM buttons were checked in English on desktop and Spanish on a phone. Screenshots cover most of these, and nothing scrolled sideways in the automated checks. The preview, AM/PM and limit buttons are at least 44px tall once the chat's opening animation ends.
- **Keyboard:** checked for the strategy buttons, AM, Apply, Close and Remove. Focus was checked after each one.

Screenshots: [typed preview](../evidence/chat-build-week/build-typed-desktop.png), [preview on a phone, Spanish](../evidence/chat-build-week/build-preview-phone-es.png), [failure](../evidence/chat-build-week/failure-1440-en.png), [failure on a phone, Spanish](../evidence/chat-build-week/failure-375-es.png), [hour limits](../evidence/chat-build-week/limits-1440-en.png), [hour limits on a phone, Spanish](../evidence/chat-build-week/limits-375-es.png), [AM/PM buttons on a phone, Spanish](../evidence/chat-build-week/shift-buttons-phone-es.png).

## Review

The author reviewed the changes, because the plan said not to use subagents unless the owner asked. This is weaker than an independent review.

## Known limits

- **The real AI hasn't been tested on build requests.** Mock replies can't show how well it understands them, or whether the longer instructions affect its other answers. If it wrongly adds build limits to a normal call-out, the chat asks a question instead of suggesting a change. Include normal call-outs in the live test.
- **Older bug, not fixed:** a Keep on an *optional* spot makes Build week and previews fail. This was confirmed with sample data. CR3 Kitchen's built-in schedule has 28 optional spots.
- If someone with an hour limit is removed from the staff list, the limit shows "Open" instead of their name. It can still be removed.
- **Clear week** keeps marks and hour limits. **Start over** clears both.
- Marks and limits are lost on reload, like the rest of the draft.
- The optional scheduling assistant (`agent/`) doesn't use marks or hour limits.
- After Start over, the browser test checks that marks and limits are cleared, but doesn't build again. The sample staff can't fill the built-in shifts.
- Real phones, their keyboards, Safari, screen readers and reduced-motion settings weren't tested.

## Gates

| Gate | State | Evidence or reason |
| --- | --- | --- |
| Local implementation and behavior | pass | Results above |
| Local automated checks | pass | Checks above |
| Visual and task review | pending | The author checked the screens above. The owner hasn't reviewed them. |
| Owner review | pending | |
| Live AI test | pending | Needs approval, for up to 20 calls |
| Release and live check | pending | Needs approval |

## Release, after approval

1. Test the live AI with made-up data, up to 20 calls. Cover all four strategies, English and Spanish, days off, hour limits, follow-ups, unsupported rules, normal call-outs, and current schedule, hours and cash questions. No schedule request may be wrong or incomplete.
2. Merge the PR, which deploys the site, and paste `worker/dashboard.js` from `main` into Cloudflare. Either can go first. Preview buttons work without the new Worker. Typed builds and AM/PM buttons need both updates.
3. On the live site, try a preview button and a typed build without publishing. Then ask one cash question.

**Rollback:** revert the site and Worker changes. There are no migrations or new saved data, and old and new versions can be used together.

**Next:** plan Cash separately, including whether to stop supporting open-ended answers. Don't start without the owner's OK.
