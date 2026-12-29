---
id: DEC-03-HIRING
parent: DEC-03
title: "Allow SSNs and ID documents only in the separate hiring app"
priority: P1
delivery_class: DECISION
status: complete
owner: Claude
implementation_dependencies: []
activation_dependencies: []
implementation: done
local_verification: done
external_activation: not_applicable
live_verification: not_applicable
---

# DEC-03-HIRING — Allow SSNs and ID documents only in the separate hiring app

This independently deliverable slice keeps [DEC-03](DEC-03.md) as its stable parent. It covers new hire packets only and does not complete the parent's wider policy. The owner decided it on 2026-12-29.

Decision:

- **Content:** SSNs, signed W-4 scans and copies of ID documents may be stored **only** in the separate hiring app in `hiring/`, inside its private R2 files. They never go in its database, logs, email, URLs or browser storage.
- **Separation:** the hiring app has its own two Workers, D1 database and R2 buckets. It shares none of them with the existing Worker.
- **Access:** only Stef and HR, by named email through Cloudflare Access. The new hire can submit through a one-time link and cannot read anything back.
- **I-9 and W-4:** the I-9 stays on paper. Paper W-4s are kept until HR approves scan-only storage.
- **Retention:** nothing is deleted automatically. The app shows the earliest I-9 disposal date: 3 years after the start date or 1 year after employment ends, whichever is later. How long to keep every other record is **pending HR**.
- **Unchanged ban:** the existing Worker, its KV and D1 data, and the company Files library still must not hold SSNs, medical details, bank details or ID documents. [DEC-03-FILES](DEC-03-FILES.md) stands as written.

Setup, storage procedure and the checklist before real use: [hiring/README.md](../../../hiring/README.md).

## Milestones

These cover the decision record. The app itself is in review and has not been deployed or activated.

| Milestone | State | Evidence required |
| --- | --- | --- |
| Implementation | done | Decision recorded here. |
| Local verification | done | Owner decision of 2026-12-29; tracker check passes. |
| External activation | not_applicable | None for the decision. The app needs the owner's setup in its README. |
| Live verification | not_applicable | No live claim. No real data may be entered before the README checklist is finished. |

## Handoff evidence

- Scope/artifacts: `hiring/` and [its README](../../../hiring/README.md).
- Checks: `python3 scripts/check-overhaul-tracker.py`. App tests: `npm run hiring:test`.
- Next owner/action: review the app; HR confirms retention for records other than the I-9; the owner completes the README setup and checklist.
