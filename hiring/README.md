# New hire app

Replaces the paper new hire binder. Stef creates a packet and sends a one-time link. The new hire fills in and signs the packet in English or Spanish. Stef reviews it, adds the W-4 scan and ID copies, and HR can open the result.

It is two Cloudflare Workers from one codebase:

| Worker | Page | Who gets in |
| --- | --- | --- |
| `chinarose-hiring` | `public/manager.html` | Stef and HR only, through Cloudflare Access |
| `chinarose-newhire` | `public/newhire.html` | Anyone holding a working one-time link. It never returns saved answers or files |

Both use one D1 database and two private R2 buckets. Nothing is shared with the other China Rose Worker. The routes and field rules are in `src/contract.ts`.

**Status: in review. Not deployed. Do not enter real data until [the checklist](#before-real-use) is finished.**

## Owner setup

Run every command from the repository root, after `npm ci`. Cloudflare moves its dashboard labels now and then, so a menu may be named slightly differently.

**This repository is public.** Never commit real ids, emails or addresses. The steps below keep them in `hiring/wrangler.*.private.jsonc`, which `.gitignore` already lists.

### 1. Cloudflare account

1. Use an account the company owns, not a personal one.
2. Add a second administrator under **Manage Account > Members**. Turn on two-step login for both.
3. Sign in on this computer and check that the right account is shown:

```sh
npx wrangler login
npx wrangler whoami
```

### 2. Prove the login works, with fake data

Do this before anything else. It needs no database.

```sh
mkdir -p /tmp/access-proof/site
echo '<h1>Fake test page</h1>' > /tmp/access-proof/site/index.html
npx wrangler deploy --cwd /tmp/access-proof --assets site --name access-proof --compatibility-date 2026-05-03
```

1. Turn on Access for `access-proof` the way [step 5](#5-turn-on-cloudflare-access) describes, allowing one email.
2. In a private browser window, open its `workers.dev` address. It must ask for a login.
3. Sign in with the approved email. The page must open.
4. In a new private window, try an email that is not approved. It must not get in. The login page may still say a code was sent; none arrives.

**If any of this fails, stop.** Do not continue with `workers.dev`; the fallback in the plan is `hire.chinarosesa.com`. When it passes, remove the test:

```sh
npx wrangler delete --name access-proof
```

Delete its Access application in Zero Trust too.

### 3. Database, storage and private settings

Turn on R2 in the dashboard first. Cloudflare may ask for a payment card (not verified).

```sh
npx wrangler d1 create chinarose-hiring
npx wrangler r2 bucket create chinarose-hiring
npx wrangler r2 bucket create chinarose-hiring-backup
cp hiring/wrangler.manager.jsonc hiring/wrangler.manager.private.jsonc
cp hiring/wrangler.newhire.jsonc hiring/wrangler.newhire.private.jsonc
git check-ignore hiring/wrangler.manager.private.jsonc hiring/wrangler.newhire.private.jsonc
```

The last command must print both file names. If Wrangler offers to add the database or buckets to a config file, say no. Leave public access and custom domains **off** on both buckets.

Put the `database_id` that Wrangler printed in **both** private files. Keep the files in `hiring/`: `main`, `assets.directory` and `migrations_dir` are relative to the config file. Then create the tables:

```sh
npx wrangler d1 migrations apply chinarose-hiring --remote --config hiring/wrangler.manager.private.jsonc
```

### 4. First deploy

```sh
npx wrangler deploy --config hiring/wrangler.manager.private.jsonc
npx wrangler deploy --config hiring/wrangler.newhire.private.jsonc
```

Each command prints the Worker's address. The manager Worker refuses everyone until its settings are filled in, so it is never open in between.

### 5. Turn on Cloudflare Access

For the **`chinarose-hiring`** Worker only. The new hire Worker stays public.

1. In Zero Trust, add **One-time PIN** as an identity provider (**Integrations > Identity providers**), unless everyone will use another login you already set up. New accounts do not have it by default.
2. In **Workers & Pages**, open the Worker and its **Access** tab (or **Domains**), and protect all of its traffic, including the `workers.dev` address.
3. In Zero Trust, open the Access application this created and edit its policy:
   - Action **Allow**, with one **Include** rule: **Emails**, listing each approved address.
   - Do **not** add an Include rule for **Login Methods: One-time PIN**, **Everyone** or an email domain. Include rules are "any of these", so that rule would let in anyone with any email address.
   - Remove any other Allow or Bypass policy.
4. Copy two values: the **Application Audience (AUD) tag** from the application, and the team domain, `https://<team>.cloudflareaccess.com`.

### 6. Fill in the settings and deploy again

In `hiring/wrangler.manager.private.jsonc`:

| Setting | Value |
| --- | --- |
| `TEAM_DOMAIN` | `https://<team>.cloudflareaccess.com`, with no slash at the end |
| `POLICY_AUD` | The Application Audience tag |
| `ALLOWED_EMAILS` | The same addresses as the Access policy, separated by commas |
| `NEWHIRE_ORIGIN` | The `chinarose-newhire` address, starting with `https://` |

In `hiring/wrangler.newhire.private.jsonc`:

| Setting | Value |
| --- | --- |
| `MANAGER_ORIGIN` | The `chinarose-hiring` address, starting with `https://` |
| `NOTIFY_TO` | Who gets "A new hire packet is ready", separated by commas |
| `NOTIFY_FROM` | The sender, on the domain verified in step 7 |

Run both deploy commands from step 4 again.

### 7. Email notices

1. Create a Resend account the company owns. Check its current free limits and prices.
2. Add a sending domain in Resend. A subdomain such as `notify.chinarosesa.com` keeps it apart from normal company email.
3. Add the DNS records Resend shows in GoDaddy, under the domain's **DNS** page. GoDaddy adds `chinarosesa.com` to the record name itself, so leave that part out. Do not change existing records.
4. Wait for Resend to say the domain is verified.
5. Create an API key that can only send email. Paste it when this command asks, never into a file:

```sh
npx wrangler secret put RESEND_API_KEY --config hiring/wrangler.newhire.private.jsonc
```

The notice has no name or details. If it fails, the packet is still saved, shows under **Ready for review**, and its activity log says the notice was not sent.

### 8. Check it

Use a made-up person and private browser windows.

- [ ] An approved email gets in to the manager address.
- [ ] An email that is not approved is stopped **at the Cloudflare login page**. If it reaches the app and sees `{"error":"forbidden"}`, the Access policy is too broad: go back to step 5.
- [ ] The manager address without a login shows no page or data. This must be refused or sent to the login: `curl -i https://<manager address>/api/hires`
- [ ] No preview address is listed for either Worker.
- [ ] A one-time link opens the form, works once, and then stops.
- [ ] The email notice arrives and has no name in it.
- [ ] A real scan of 9 to 10 MB uploads. Local tests cannot check Cloudflare's processing limits. If it fails, use the paid Workers plan or lower `MAX_UPLOAD`, before real use.
- [ ] The packet opens and prints, an upload downloads again, and deleting the test packet works.

## Storage procedure

Keep this section current. It describes how the records are kept, for the I-9 rules and for whoever takes over.

This is not a compliance certification. **Paper I-9s stay on paper. Keep paper W-4s until HR approves scan-only storage.**

### What is stored where

| Place | Holds |
| --- | --- |
| R2 bucket `chinarose-hiring` | Files: signed packets (these contain the SSN), W-4 scans, ID copies, other uploads |
| R2 bucket `chinarose-hiring-backup` | A second copy of every file, under the same key |
| D1 database `chinarose-hiring`, `hires` | Name, store, position, start and end dates, pay rate, assigned pages, uniform items, status, and a hash of the link |
| `files` | File name, type, size, SHA-256 fingerprint, storage key, who added it and when |
| `events` | The activity log |

SSNs and form answers are only in the R2 files. They are not in the database, email or addresses. Do not put them in file names or reasons, which are stored in the database.

### Who has access

- **Through the app:** only the emails in both the Access policy and `ALLOWED_EMAILS`. Everyone on the list can do everything. There are no per-store limits.
- **New hires:** can send a packet once. They cannot open a saved one.
- **Cloudflare account administrators:** can reach the database and both buckets directly, without the app and without an entry in the activity log. Keep that list to the two administrators.

### Known limits

- The new hire page is public and has no request limit. Someone could use up the account's free daily requests, which would stop both Workers until the next day.
- The new hire Worker returns no saved answers, but it shares the database and buckets, so a mistake in a future change to it could expose them. Have changes to it reviewed.

### Creating, changing and finding records

- **Create:** choose **New packet**, then send the link or have the person scan the QR code. It works for 72 hours or until the form is sent.
- **Review:** compare the packet with the person, upload the signed W-4 and any ID copies, finish the checklist and mark it complete.
- **Change:** a sent packet cannot be edited. **Needs changes** makes a new link, the person fills in everything again, and the earlier version is kept. A wrong upload is deleted with a reason and uploaded again.
- **Start date:** it cannot be changed after the packet is created. If the person starts on another day, delete the packet and make a new one before they fill it in. The I-9 disposal date is counted from it.
- **Find:** the list is grouped by status. Use the browser's Find command for a name.
- **Print:** open the packet and use the browser's Print command, which can also save a PDF. Download uploads and print them. Delete downloaded copies from the computer afterward.

### Activity log

Creating, sending, viewing, opening, uploading, changing the status and deleting are recorded with the email and time. If an open cannot be recorded, the file is not shown. The list page shows names and is not recorded.

The app can only add entries, and the database blocks edits and deletions of them. **An account administrator could still remove that block and alter the database.** The log is strong evidence, not proof against an administrator.

A deleted packet keeps its log. Read it at `https://<manager address>/#/hire/<id>`.

### Backup

Every file is written to both buckets before the app says it is saved. **Both buckets are in the same Cloudflare account**, so this protects against a lost or damaged file, not against losing the account. D1 keeps its own history, called Time Travel: 7 days on the free Workers plan and 30 days on the paid plan.

### Monthly check

Do this on the first working day of the month, and write down the date, who did it and the result.

1. Compare the approved list with who should have access: the Access policy, `ALLOWED_EMAILS`, and the Cloudflare account members.
2. In the app, look for old packets under **Ready for review** and **Waiting for the new hire**.
3. Count the files the database expects:

```sh
npx wrangler d1 execute chinarose-hiring --remote --config hiring/wrangler.manager.private.jsonc --command "SELECT count(*) AS files FROM files WHERE deleted_at IS NULL"
```

4. In the dashboard, compare that number with the object count in **both** buckets. The dashboard can lag. A **missing** object needs restoring. An interrupted save can leave an **extra** one: find it by comparing the bucket's keys with `SELECT object_key FROM files WHERE deleted_at IS NULL`, and delete it, because it may hold an SSN.
5. Pick one file. This lists a random one with its key and fingerprint:

```sh
npx wrangler d1 execute chinarose-hiring --remote --config hiring/wrangler.manager.private.jsonc --command "SELECT object_key, kind, sha256 FROM files WHERE deleted_at IS NULL ORDER BY random() LIMIT 1"
```

6. Download both copies and compare. Both fingerprints must match the one listed:

```sh
KEY='paste the object_key here'
mkdir -m 700 -p "$HOME/hiring-check"
npx wrangler r2 object get "chinarose-hiring/$KEY" --remote --file "$HOME/hiring-check/main"
npx wrangler r2 object get "chinarose-hiring-backup/$KEY" --remote --file "$HOME/hiring-check/backup"
sha256sum "$HOME/hiring-check/main" "$HOME/hiring-check/backup"
```

7. Open a packet in the app and check that it is readable and prints.
8. Delete the downloaded copies: `rm -r "$HOME/hiring-check"`

### Restoring

**One file is missing or damaged in the main bucket.** Copy it from the backup. Find the key with the fingerprint shown under **File details** in the app:

```sh
npx wrangler d1 execute chinarose-hiring --remote --config hiring/wrangler.manager.private.jsonc --command "SELECT object_key, sha256 FROM files WHERE sha256='paste the fingerprint here'"
KEY='paste the object_key here'
mkdir -m 700 -p "$HOME/hiring-check"
npx wrangler r2 object get "chinarose-hiring-backup/$KEY" --remote --file "$HOME/hiring-check/restore"
sha256sum "$HOME/hiring-check/restore"
npx wrangler r2 object put "chinarose-hiring/$KEY" --remote --file "$HOME/hiring-check/restore"
rm -r "$HOME/hiring-check"
```

Only run the `put` line if the fingerprint matches. To repair the backup instead, swap the two bucket names.

**The database is damaged.** Time Travel replaces the whole database with an earlier moment. Everything recorded after it is lost, including log entries. Ask people to stop using the app, then:

```sh
npx wrangler d1 time-travel info chinarose-hiring --config hiring/wrangler.manager.private.jsonc --timestamp "2027-01-31T15:00:00Z"
npx wrangler d1 time-travel restore chinarose-hiring --config hiring/wrangler.manager.private.jsonc --timestamp "2027-01-31T15:00:00Z"
```

Save the bookmark it prints; restoring to that bookmark undoes the restore. Before anyone uses the app again, stop every open link, because used or canceled links can start working again:

```sh
npx wrangler d1 execute chinarose-hiring --remote --config hiring/wrangler.manager.private.jsonc --command "UPDATE hires SET token_hash=NULL, link_expires_at=NULL WHERE status='waiting'"
```

Then make new links for the people still waiting. Compare the files with the buckets: a packet sent after that moment is still in the buckets but no longer in the app. Repeat any deletion made after that moment, because its records come back. Write down what was restored and why.

### Deleting

- Nothing is deleted automatically.
- Record the employment end date first. The app then shows the earliest I-9 disposal date: 3 years after the start date or 1 year after the end date, whichever is later. **That is the I-9 rule only.** HR confirms how long to keep everything else.
- Uploads can be deleted one at a time. Packets are deleted only with the whole record. Both need a reason.
- Deleting erases the files from both buckets at once, and the app cannot bring them back. Deleting a whole packet also erases the name and job details. The log, dates and reasons stay.
- Database history can still hold the name and job details until Time Travel expires. It never holds the files.
- Delete printed and downloaded copies separately.

### When someone leaves the approved list

Do all of this the same day:

1. Remove the email from the Access policy, and revoke that person's sessions in Zero Trust under their user entry.
2. Remove it from `ALLOWED_EMAILS` in the private config and from `NOTIFY_TO` if listed, then deploy both Workers. This stops the app even if a session is still open.
3. If they were a Cloudflare administrator, remove them from the account members and revoke API tokens they made. Do the same in Resend. Name a new second administrator.
4. Ask for any printed or downloaded copies back.

### If a link or packet is exposed

**A link went to the wrong person.** Open the packet and choose **Cancel link** right away. The link shows the name, store, position, start date and pay rate, but no saved answers. If someone else already sent the form, choose **Needs changes** and give the new link to the right person.

**A packet, file, email account or login was exposed:**

1. Remove access first, as in the section above. To close the manager page to everyone, set `ALLOWED_EMAILS` to `""` and deploy the manager Worker.
2. Do not delete the packet or the log. They show what was opened, by whom and when.
3. Write down what happened, whose records are involved and when it was noticed.
4. Tell the owner and HR the same day. State law can require notices to the people affected by a deadline, so get legal advice at once.

## Tests

```sh
npm run hiring:test
```

They run against a local database and storage, with made-up data.

`python3 scripts/test-hiring.py` runs the whole flow in a browser, in both languages. It needs Python Playwright
and starts its own local server (`scripts/hiring-dev.mjs`); nothing is sent outside the computer.

## Before real use

- [ ] Approved emails for Stef and HR, and who receives notices
- [ ] Stef approves the policy wording in **both** languages, including whether the cashier contract still needs its two witness lines
- [ ] HR or an employment adviser reviews the cashier pay-deduction wording, the ID-copy practice and how long to keep each record
- [ ] The Cloudflare account belongs to the company and has a second administrator
- [ ] Setup steps 1 to 8 are done
- [ ] The storage procedure above has been read by everyone on the approved list
- [ ] One made-up hire goes from link to download on the live address
- [ ] One real hire is done alongside paper
