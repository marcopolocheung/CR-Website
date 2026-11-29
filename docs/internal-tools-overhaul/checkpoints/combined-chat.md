# One AI chat for the schedule and cash — November 28, 2026

Part 2 of 2, built on part 1 (PR #209, `b4fc683`) on `claude/combined-chat`. Implemented for owner review. Not merged or deployed. **The Worker changed:** after merging, the owner needs to paste `worker/dashboard.js` into Cloudflare.

## What was approved

The owner approved one chat with memory ("go"), answers about who's working and anyone's hours, updating tests tied to the old AI boxes, and one small live AI test. After reviewing part 1, the owner asked to continue in another worktree.

## Result

- **One chat** replaces both AI boxes: Quick changes (AI) and Ask about cash. A round bulb appears on every internal tool once the manager code is entered.
- **Window:** it opens at a quarter of the screen, or full width and half height on phones. Drag its top-left corner or use the arrow keys for any size, up to the full window. Double-click resets it. Only its size is stored on the device.
- **Same chat:** closing, reopening or switching tools keeps the messages, the place in the chat and any unsent text. A reply that arrives while it's closed shows on the bulb. **New chat** clears everything and drops any reply still on its way. Locking or reloading also clears it. Messages are never stored.
- **Colors and bold:** each person has the same color as on the schedule. A name shared by two employees, or a cashier who doesn't match exactly one employee at the open station, is bold instead. Days, dates, stores and amounts are bold. Cash differences aren't colored as good or bad.
- **Hours:** AM/PM labels for exact shifts show those hours on hover, focus or tap. Labels in written text and cash answers have no hours. Older messages keep the names, colors and hours they were sent with.
- **Applying changes:** suggestions use the same checks and Undo as a manual edit. They can be applied only once, to the same unchanged draft, while its station is on screen. **Open {station}** goes back to it. Publishing and saving time-off requests are still done by the manager.

## How a message is answered

1. The first AI call reads the message, up to 6 recent messages and, if a station is open, its names, dates and positions. **It doesn't see who works when or any saved cash sheets**, apart from anything in those messages. It returns the requested changes, hours questions, cash question and date. It doesn't choose spots, hours or figures.
2. Code finds the spots and hours in the submitted draft. If a request includes anyone who isn't in that draft, it asks a question and suggests nothing.
3. Only a cash question loads the saved sheets and makes a second call, using the **unchanged** cash instructions. That call doesn't get the conversation or staff list. Code adds the date the first call picked, if it's one of the last 14 dates and isn't already in the question.
4. If only the cash call fails, the rest of the answer is still shown.

`/api/assistant/cash` and `/api/assistant/schedule` stay, with their instructions unchanged, for older site builds. Remove them after the new site is live. If the new site reaches an older Worker, the chat says it isn't set up yet.

## Privacy

With memory, recent messages go to Cloudflare Workers AI with each request. They can include staff and cashier names and cash figures. `worker/README.md` lists what each call sends. Staff availability and other staff details stay in the browser.

## Live AI test

The test used the real model (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) with made-up people and cash, and **42 AI calls in total**. No more are approved.

| Run | Result |
| --- | --- |
| First: 18 messages, 24 calls | **15 of 18 correct.** There were no wrong schedule changes. The script reported 16, but its check of the Z-difference answer was too weak. |
| After fixing how cash dates are handled: 12 messages, 18 calls | **12 of 12 correct**, including two new cash follow-ups, one of them in Spanish. Answers were compared with the made-up sheets. |

- **Covered:** call-outs, swaps, follow-ups such as "PM" and "And Sunday?", a schedule and cash request in one message, hours questions, Spanish, no station open, off-topic messages, and not repeating an earlier change.
- **Fixed:** a cash question could lose its date. The AI now picks the date from a list, and code checks it and adds it.
- **Not fixed here:** "Which days had a Z difference?" listed days with a $0.00 difference. The follow-up below fixes it.
- **Ambiguous:** "Are we short on Friday?" was read as a cash question.
- **Speed:** the median was 3.2–4.1 seconds, and the slowest took 9.9 seconds. Cash questions make two AI calls.
- **Key handling:** in the first run, the AI token was briefly visible in this computer's process list as a command argument. It wasn't printed or saved. The second run passed it privately.

## Follow-up: Z-difference days

The owner approved this fix in its own PR (`claude/z-difference-days`) and another small live test. This changes the cash data and instructions used by both the chat and the older `/api/assistant/cash` route. The sections above describe the chat before this fix.

- Code now lists each store's days whose Z difference isn't $0.00 (`totals.zDifferenceDays`). The cash instructions say to name only those days and pick their figures. Days without a Z report are left out, because a missing report isn't $0.00. The existing totals are unchanged.
- **Live test:** 5 AI calls with made-up cash. All 5 answers were correct: the original question, which days one store was short, Z differences in Spanish, a store with no over days, and a normal one-day question. The check compared the dates in each answer and the figures shown. For "Was CR3 over on any day?", the correct answer was no. The check flagged its figure, which showed CR3's real -$5.00 (short) day and doesn't contradict the answer. No more live calls are approved.
- **Not fixed:** none of the three answers about several days mentioned that Nov 25 had no Z report. "CR3 was not over on any day" therefore sounds more certain than it should. The AI is told to mention missing reports but doesn't always do it. Code could show those days under the answer instead.
- **Checks:** the new unit test failed first, then passed. `npm run check:full`: 518 passed, 0 failed. `worker/dashboard.js` was rebuilt and matches the source. The site code didn't change, so browser tests weren't rerun.

## Tests

`scripts/test-schedule-assistant.py` was rewritten for the chat, as approved. It keeps the old checks for applying suggestions, invalid steps, swaps, Undo, stale drafts, questions, errors, missing cash figures and time-off forms. It also covers the window, the chat staying the same, New chat, locking, storage, colors, hours and phones. New unit tests cover the chat route, hours lookups and name coloring. Each new group failed before its code was written.

| Check (final build) | Result |
| --- | --- |
| `npm run check:full` | Pass: 517 passed, 0 failed. Wrangler's config, registry and log folders were temporary, as in part 1. |
| `test-schedule-assistant.py` (chat) | Pass: schedule, hours questions, window and cash |
| `test-scheduler-layout.py`, `test-scheduler-views.py`, `test-scheduler-planning.py`, `test-scheduler-workspace.py` | Pass |
| `test-schedule-snapshots.py`, `test-schedule-requests.py`, `test-cashout-history.py`, `test-internal-files.py` | Pass |
| `test-internal-shell.py`, `test-internal-primitives.py` | Pass |
| `worker/dashboard.js` | Built from this source. Two builds in a row matched. No keys found in it. |

After these checks, "and suggest again" was removed from the chat's questions, because there's no Suggest button now. "Suggest again" in the stale-draft message became "Ask again". The site was rebuilt, and the chat, layout and planning browser tests and `npm run check` (487 passed) were rerun and passed. `worker/dashboard.js` includes this wording, so it was rebuilt too. Only those four English lines changed in it. `check:full` was then rerun on the final code: 517 passed, 0 failed.

Except for the live AI test above, these used made-up data and no live services or AI. Screenshots: [suggestion and hours](../evidence/combined-chat/chat-suggestion-desktop.png), [hours questions](../evidence/combined-chat/chat-lookup.png), [cash](../evidence/combined-chat/chat-cash-desktop.png), [phone](../evidence/combined-chat/chat-phone.png). Some show the chat's short opening animation.

## Known limits

- Real phones, Safari, screen readers and a real phone keyboard haven't been tested.
- A cashier can share a name with one employee and still be a different person. In that case, the name gets that employee's color.
- Each conversation uses the station opened most recently. With no station open, schedule questions ask for one first.
- The three outdated browser tests listed in the part 1 checkpoint are still outdated and weren't changed.

## Release order

1. Merge part 1 (#209), then part 2. #207 and #208 didn't start a deploy run, so check that each merge starts one.
2. Paste `worker/dashboard.js` from `main` into Cloudflare and deploy it. The old routes are still there, so this can be done before or after the site updates. Until both are done, the new chat isn't available.
3. Ask one schedule question and one cash question on the live site. Check the cash answer against the saved record.
