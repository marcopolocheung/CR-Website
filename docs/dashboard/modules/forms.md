# Forms

`/internal/forms` has three tabs: **Blank forms** (opens first, no code needed),
**Drafts & saved**, and **Files** (the company library; `/internal/files` redirects
here). Blank forms shows a preview of each of the eleven originals. The employee
write-up, injury report, customer complaint, payroll change request, and pay rate
increase also have **New form**, which asks for the manager code in the same dialog if needed.
The new hire packet has no W-4 or I-9: its copies were from 2005 and 1991, so the
tab links to the current official forms instead of keeping copies.
After replacing a blank form, rerun `scripts/build-form-previews.py`.

## Digital workflow

1. **New form** opens one dialog: date (today), your name and store, plus the form type
   from the header button. The store is chosen once, then remembered on that device.
   The form opens next. **Still open** returns to an open form, and starting another
   names it if it has unsaved changes. Resume existing drafts from **Drafts & saved**;
   **Choose another draft** goes there with the Draft filter on.
2. Complete the form. It copies the original's layout and wording (obvious typos
   corrected), and review, saved forms and printing use the same layout. Long
   answers add ruled lines; on narrow screens the fields stack in the same order. Drafts save on the device while typing, scoped by form type,
   store, and date; the manager credential stays in memory.
3. For the four new types, review the completed answers and choose **Save form**.
   This creates a permanent server record. Existing write-up saving remains compatible.
4. Open saved records to read or print them and update their manager-only label.
   Form answers are immutable. Print for any required handwritten signatures.
5. Use **Delete** on any table row or **Delete form** in an opened record. The
   confirmation identifies the form, person, and date. A successful deletion
   removes the document and the metadata used by every saved-forms list. Errors
   keep the record visible and allow retry; cancel and Escape do not delete it.

Drafts and saved forms share one list, with All / Saved / Draft, type, store and
date filters. Search matches person, store or date, plus labels on saved forms and
preparers on drafts. Saved write-ups have no store, so a store filter hides them. Complaints can be anonymous, and injury reports can describe an
employee, customer, or other injured person. Empty lists, no matches, loading,
and failed loads have distinct states. Device drafts and downloaded or printed
copies are separate from saved server records, as the deletion dialog explains.

## Storage and compatibility

- Existing write-ups retain their `/api/writeups` endpoints and `writeup:{id}` KV
  records. No migration or rewrite is necessary; DELETE is additive.
- New records use `/api/forms` and `form:{id}` in the existing `SCHEDULES` KV
  binding. A versioned document contains its type, form date, store, preparer,
  answers, manager label, and timestamps. There is no expiration.
- Key metadata contains only the list summary (type, date, person, store, label).
  There is no second table or separate index to leave behind when deleting.
  Lists paginate through KV; the browser merges them with write-up summaries
  and orders by date, newest first, then person.
- Reads, creates, label changes, and deletes all require the manager token.
  Mutations use the existing rate limit. Shared field definitions validate both
  editor payloads and Worker writes, including required fields, calendar dates,
  money, and checkbox choices. Unknown fields and credentials are rejected.
- `isDigitalForm` requires the exact set of fields. Adding or removing one needs a Worker
  update and a plan for existing device drafts. The paper wording is separate from the
  stored option values, which must not change.
- Complaint `resolution` and pay raise `payBasis` and `reason` aren't on the originals.
  The owner kept them, so they appear under **Extra details** below the form.
- The injury form stores one location and one "Where" answer. The answer moves to the
  ticked location's line. The injury "Others" blank and pay raise SSN are for
  handwriting only.
- Injury, complaint, and payroll fields follow the original templates. Pay rate
  applications use an employee number; SSNs are deliberately not collected.
  These saved requests do not automatically apply changes to payroll.
- KV list propagation can briefly lag writes. This is the same storage model as
  write-ups; the page keeps confirmed saves/labels visible and suppresses successfully
  deleted rows for the current session.

No new database binding, dependency, or migration is needed. Deploy the Worker
before the frontend so `/api/forms` and DELETE exist when the new page loads.
Use `npm run worker:build` to regenerate the self-contained dashboard paste file.
The Worker entry module exports only the handler; test helpers stay in `index.ts`.

## Implementation and verification

- `src/components/internal/FormsList.tsx`: the combined drafts and saved list.
- `src/components/internal/WriteUps.tsx`: tabs, blank cards, manager gate, existing
  write-up editor, label editing, and deletion confirmation.
- `src/components/internal/PaperForm.tsx`, `paper-form.module.css`: one layout per
  form for filling in, reading and printing. Wording: `i18n/forms-paper.ts`.
- `src/lib/digital-forms.ts`: shared four-type schemas and draft validation.
- `src/components/internal/FormDraftWorkspace.tsx`: reusable device draft workflow.
- `src/lib/digital-form-store.ts`, `worker/src/index.ts`: authenticated persistence.

Run `npm run forms:test`, `node --import jiti/register --test worker/src/index.test.ts`,
`npx tsc --noEmit`, `npm run worker:build`, `npm run build`, and `npm run seo:check`.
`scripts/test-digital-forms.py` exercises the complete local browser/Worker flow
with synthetic data, including reload/resume, review, print, labels, all five
kinds of deletion, cancellation, failed deletion/retry, and mobile widths.
`scripts/test-forms-quick-start.py` covers the New form dialog.
`scripts/test-forms-paper.py` covers the layouts, saved values, review, print and phone widths.
`scripts/test-forms-files-tab.py` covers the tabs, previews and shared list. The forms
list, workspace, compatibility, draft and Files browser scripts cover the rest.
