# Alert on bot-like traffic, and freeze one account

Draft. Nothing here is switched on in Google or Firebase, and nothing freezes
anyone by itself. Aidan or Tommy decides each freeze.

## Two parts

**1. The alert** (`.github/workflows/abuse-watch.yml`, `scripts/abuseWatch.ts`).
Every 10 minutes it asks Google Cloud Monitoring how many documents the
database served in each 10-minute slot over the last 7 days. If the latest
hour is above both numbers below, it opens one GitHub issue ("Database reads
are far above normal"). The issue holds counts only, no account.

- **Floor: 50,000 reads in an hour.** That is a whole free day (the free
  allowance is 50,000 reads a day) used up in one hour. A person who is only
  active or annoying cannot get near it.
- **5 times the busiest normal hour** (the 95th percentile of the last week).
  The floor alone would fire on a busy launch day; this part stops that, and it
  rises by itself as the site grows.
- Mondays 06:00 to 09:59 UTC are skipped, because the weekly backup reads the
  whole database then.
- Tune without code: repository variables `ABUSE_FLOOR` and `ABUSE_MULTIPLIER`.
  Both numbers are guesses until the site has a few weeks of real traffic.

While the issue is open the check comments again at most every 6 hours. Close
it when you have looked.

**2. The freeze** (Review queue, Freeze tab). An admin types a username or an
account id, adds an optional note the person will see, and presses Freeze.
Unfreeze is a button in the same list.

- The freeze is a document, `frozen_accounts/<account id>` (`frozen_at`,
  `frozen_by`, `note`). Only an admin writes it, never for an admin account
  (the rules refuse). No field is added to any existing record.
- `firestore.rules`: `signedIn()` now also requires that no such document
  exists. Every rule that says "signed in" therefore treats a frozen account as
  signed out: reads, comments, votes, follows, chat, profile, settings, and the
  connector (it uses the person's own sign-in, so the same rules apply). This is
  immediate. It also blocks the person from asking to delete their account.
- One thing the rules cannot cover: publishing items (skills, agents,
  councils). Those rules sit at Firestore's limit of 1,000 steps and one more
  lookup makes valid uploads fail (tested). So a job does the second half:
  `scripts/freezeSync.ts`, run with the service account from
  `safety-watch.yml` every few minutes, disables the person's sign-in, revokes
  their tokens and marks the account with the claim `frozen`. An already
  issued token can still publish for up to an hour. Unfreeze re-enables the
  account on the next run.
- The frozen person can still open the site and sign in. They see a red notice
  with your note, and a pointer to the bug report link to ask for a review.
  (Sign-in is disabled by the job a few minutes later; the notice then shows
  only to a browser that is still signed in.)
- Deleting and signing up again does not get them out. A deletion request from a
  frozen account waits, untouched, until the account is unfrozen
  (`processAccountDeletions.ts`). Making a second account with another email
  cannot be stopped by any freeze.

## What it costs

- The alert: free. Monitoring reads are free at this size, the Action takes
  seconds, and nothing is stored.
- The freeze check in the rules adds **one document read to every request a
  signed-in person makes** (a lookup of `frozen_accounts/<their id>`; Firebase
  bills it once per request however many times the rules mention it, and bills
  it even when the request is refused). At about $0.03 to $0.06 per 100,000
  reads: 100 people making 300 requests a day is about 30,000 lookups a day,
  roughly $0.50 a month and inside the free daily 50,000 until the site is
  busier. 10,000 daily people at the same habit would be roughly $50 to $100 a
  month. [Guessing on how many requests a person makes; the rest is Firebase's
  published price.] Requests that never touch signed-in rules (the public
  catalog files) cost nothing extra.
- Cheaper option if that bill ever worries you: drop the lookup and rely on the
  job alone. Then a freeze takes effect when the sign-in is disabled and the
  current token expires, up to an hour.

## How fast, compared with the $25 shutoff

Google's billing data can be hours late (the spending limiter README says up to
about two days). The read counts in Monitoring arrive a few minutes late. The
check runs every 10 minutes on its own timer, but GitHub's own timer in this
repository fires only now and then. Expect an alert in roughly 15 to 30
minutes when GitHub is on time, and up to a few hours when it is not. For a
reliable 10 minutes, have the Cloudflare timer dispatch this workflow too
(a one-line change to the connector's timer; not made here because it is a
deploy of the connector). [Likely; the GitHub delay is the observed behavior in
this repo.]

## False alarms

A false alarm looks like an issue with a count just over the floor and no one to
freeze: a link going around, a launch, you or Tommy testing, a new job that
reads a lot. The fix is to close the issue, or raise `ABUSE_FLOOR`. It freezes
no one and costs nothing. A missed attack is the other risk: a slow bot below
50,000 an hour is not caught by this check. That is on purpose, since a slow
bot costs next to nothing and the $10 and $25 limits cover the money.

## Find the account

Google can log who made each read, but only if "Data Read" audit logs for Cloud
Firestore are on, and they are off by default. [Certain: off by default.]
They may show the signed-in person, or only the app's address. [Guessing:
the docs were not reachable from this session, so whether the log names the
Firebase sign-in is unproven. The request address is recorded either way.]

1. Switch them on: Google Cloud console, IAM and Admin, Audit Logs, "Cloud
   Firestore API", tick **Data Read**, Save. (Aidan only.) They record from that
   moment on, not backward. At this size the volume is small (about one log
   entry per request); Google's free allowance covers the first 50 GiB a month
   of logs [Likely], so leaving them on costs about nothing now. If you would
   rather not, switch them on when an alert arrives and off again after.
2. In Cloud Shell: `bash scripts/abuseWho.sh 2` (the last 2 hours). It prints
   the top callers and addresses. Do not run it in GitHub, the log is public.
3. Match a caller or address to a username (Firebase console, Authentication,
   search by email or uid), then freeze it in the Review queue.

The service account that runs the alert needs the **Monitoring Viewer** role.
Without it the job fails loudly (a red run), it does not stay quiet.

## Order with PR 241 (sign-in to read)

Either can go first. They touch different lines of `firestore.rules`. 241 adds
`signedIn() &&` in front of public reads, and the freeze makes `signedIn()`
stricter, so after both a frozen account cannot read public items either. The
combined rules pass the full emulator suite. Without 241, a frozen person can
still read the public catalog and items (those reads are open to everyone
today); freeze still stops everything that needs a sign-in.

## Only Aidan can do

1. Give the service account (the `FIREBASE_SERVICE_ACCOUNT` key) the
   **Monitoring Viewer** role.
2. Optionally switch on Data Read audit logs (above).
3. Say yes to: the new `frozen_accounts` collection, the edit to protected
   `firestore.rules`, the new workflow (protected `.github/workflows`), and the
   README row.
