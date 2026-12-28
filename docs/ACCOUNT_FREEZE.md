# Alert on bot-like traffic, and freeze one account

Draft. Nothing here is switched on in Google or Firebase, and nothing freezes
anyone by itself. Aidan or Tommy decides each freeze.

## The alert

`.github/workflows/abuse-watch.yml` and `scripts/abuseWatch.ts` run every 10
minutes. They ask Google Cloud Monitoring how many documents the database
served in each 10-minute slot over the last 7 days, then open one GitHub issue
("Database reads are far above normal") when either limit is crossed. The issue
holds counts only, never an account.

| Limit    | Floor         | And also                                         |
| -------- | ------------- | ------------------------------------------------ |
| One hour | 50,000 reads  | 5 times the busiest normal hour of the last week |
| 24 hours | 300,000 reads | 5 times the busiest normal day of the last week  |

- A free day is 50,000 reads, and roughly 100 active people make about 30,000
  a day [Guessing on the habit], so real traffic stays far under both floors.
- The day limit catches the slow script. 40,000 an hour is under the hourly
  floor but is 960,000 a day, about $17 a month; 300,000 a day catches it within
  about eight hours at that speed, and a faster one sooner.
- The "5 times normal" part stops a busy launch day from alerting, and it rises
  by itself as the site grows.
- Mondays 06:00 to 09:59 UTC are skipped for the hourly limit, and left out of
  the daily total, because the weekly backup reads the whole database then.
- Tune without code: repository variables `ABUSE_FLOOR`, `ABUSE_DAY_FLOOR`,
  `ABUSE_MULTIPLIER`. All three are guesses until the site has weeks of data.

While the issue is open the check comments again at most every 6 hours. Close
it when you have looked.

## The freeze

Review queue, Freeze tab, admin only. An admin types a username or an account
id, adds an optional note the person will see, and presses Freeze. Unfreeze is a
button in the same list.

- The freeze is one document, `frozen_accounts/<account id>` (`frozen_at`,
  `frozen_by`, `note`). Only an admin writes it, never for an admin account
  (the rules refuse). No field is added to any existing record.
- **At once, in the rules:** a frozen account cannot create follows, post in
  chat, send a review request, or ask to delete its account. These rules look the freeze up.
  That costs one billed read per such write, and nothing on reads.
- **Within about two minutes, by a job:** `scripts/freezeSync.ts` runs in
  `safety-review.yml`, which the Cloudflare timer already starts every minute (no
  new timer). It disables the person's sign-in, revokes their refresh tokens and
  marks the account with the custom claim `frozen`. Unfreeze re-enables the
  account on its next run.
- **What a frozen person can still do in that window.** Sign-in tokens already
  issued stay valid for up to an hour, and the security rules do not check
  whether a sign-in was disabled. So for up to an hour (usually less) they can
  still read through the site and through the connector (it uses their
  token), and they can still do writes that are not listed above: edit their
  profile, settings and stacks, and save or publish items (publishing is held
  by the AI review). After the token expires, every request fails. Freezing
  does not delete anything.
- Why not look the freeze up on every read: it would add one billed read to
  every signed-in request. The review of PR 241 puts one script at roughly $50
  to $125 a day, so the hour of reads that the lookup would prevent is worth
  about $2 to $5, less than the lookup costs once real traffic arrives.
  Skills, agents and councils also cannot take another lookup: their write
  rules are at Firestore's limit of 1,000 steps and valid uploads failed in
  tests when one was added.
- The frozen person can still open the site, and while their sign-in lasts they
  see a red notice with your note. Deleting and signing up again is no way
  out: a deletion request from a frozen account waits, untouched, until it is
  unfrozen. A second account with another email cannot be stopped by any freeze.

## What it costs

- The alert: free. Monitoring reads are free at this size, the Action takes
  seconds, and nothing is stored.
- The freeze: one extra read per follow, vote, chat post, report and delete
  request, by a verified person. About $0.03 to $0.06 per 100,000. At 100 people
  that is a few cents a month. The job reads the frozen list once a minute (a few
  documents) and the sign-in list once a minute.
- New permission: **Monitoring Viewer** on the service account. Disabling a
  sign-in, revoking tokens, setting a claim and listing accounts all fall under
  **Firebase Authentication Admin**, the role the account-deletion job needs
  for the same calls [Likely; not tested against real Google]. So Monitoring
  Viewer is the only new one if that role is added for deletion.

## How fast, compared with the $25 shutoff

Billing data can be hours late (up to about two days, says the spending limiter
README). Read counts in Monitoring arrive a few minutes late. The alert check
runs every 10 minutes on GitHub's own timer, which in this repository fires only
now and then, so expect 15 to 30 minutes when it is on time and a few hours when
it is not. For a steady 10 minutes, have the Cloudflare timer start
`abuse-watch.yml` too (a small change to the connector's timer, not made here).
[Likely; the GitHub delay is what this repo has shown.]

## False alarms

A false alarm is an issue with a count just over a floor and nobody to freeze:
a link going around, a launch, you or Tommy testing, a new job that reads a lot.
Close it, or raise a floor. It freezes no one and costs nothing. The miss to
know about: a script under both floors, below about 12,000 reads an hour, goes
unflagged. That costs about $5 a month at most and the $10 and $25 limits cover it.

## Find the account

Google can log who made each read, but only if "Data Read" audit logs for Cloud
Firestore are on, and they are off by default [Certain]. They may show the
signed-in person or only the app's address [Guessing: Google's docs were not
reachable from this session, so whether the log names the Firebase sign-in is
unproven; the request address is recorded either way].

1. Switch them on (Aidan only): Google Cloud console, IAM and Admin, Audit Logs,
   "Cloud Firestore API", tick **Data Read**, Save. They record from then on, not
   backward. Volume is about one log entry per request, well inside Google's free
   50 GiB a month of logs at this size [Likely]. You can also switch them on only
   when an alert arrives.
2. In Cloud Shell: `bash scripts/abuseWho.sh 2` (last 2 hours). It prints the top
   callers and addresses. Never run it in GitHub, the repository is public.
3. Match a caller or address to a username (Firebase console, Authentication),
   then freeze it in the Review queue.

## Order with PR 241 (sign-in to read)

Either can go first. They touch different lines of `firestore.rules`, and the
combined rules passed the full emulator suite. The freeze does not change reads,
so 241's sign-in-to-read stays as it is.

## Only Aidan can do

1. Give the service account (the `FIREBASE_SERVICE_ACCOUNT` key) **Monitoring
   Viewer**, and **Firebase Authentication Admin** if the deletion work has not
   already added it.
2. Optionally switch on Data Read audit logs.
3. Say yes to: the new `frozen_accounts` collection, the edit to protected
   `firestore.rules`, the new workflow and the step in `safety-review.yml`
   (protected `.github/workflows`), and the README row.
