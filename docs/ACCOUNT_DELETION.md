# Account deletion

A person can erase their own account from Settings, Account, Delete your
account. This page says what happens, why it works this way, and what is not
decided yet. Decision row: README section 4, 2026-12-27 (proposed).

## How it works

1. The person types `DELETE` and confirms. They must have signed in within the
   last 10 minutes, so a borrowed, still-open session cannot erase an account.
   The security rules check the same thing (`auth_time`). Admin accounts cannot
   ask (the rules refuse, the button is hidden, and the job refuses too).
2. The browser writes one document, `account_deletions/<account id>`, holding
   only `requested_at`, then signs the person out and clears this browser's
   memory of them. It deletes nothing itself.
3. `.github/workflows/account-deletion.yml` is started every 30 minutes by the
   connector Worker's timer, so a deletion takes about two hours. GitHub's own
   timer is the backup; **in practice it fires only every few hours here**, so
   the page promises "within a day". Each run handles up to 10
   requests, oldest first. A request that fails is retried an hour later and
   never blocks the others.
4. **Pass 1.** Before anything is erased the job runs every query it needs
   read-only, then disables the sign-in and revokes its tokens. If either
   fails it stops with nothing erased. Then it erases the data and marks the
   request `erased_at`. The request stays.
5. **Pass 2**, at least 65 minutes later: a sign-in token stays valid up to an
   hour after the account is disabled and could still write, so the job erases
   again, deletes the sign-in, and removes the request.

Every step is safe to repeat.

## The list of deleted accounts

So that restoring a backup cannot bring a deleted account back, the job writes
`deleted_accounts/<account id>` once an account is erased. The document is
empty: the id is all that is kept (owner decision, README section 4,
2026-12-30). The rules give no browser access to it.

A list kept only in the database would be lost with the database, so the private
backups repository copies it into its own `deleted-accounts.txt` every 6 hours.
That copy only grows. After a restore, `restore.mjs` there puts the list back,
leaves those sign-ins disabled and files a new `account_deletions` request for
each, and this job erases them again. A listed account is erased even if the
backup brings back an old freeze on it. The backups README has the steps,
including for a restore made with Google's own tools.

Limits: if the whole database is lost, a deletion from the last few hours before
the loss may not have been copied yet. Accounts deleted before this list existed
are not on it. The repository is public, so job logs carry step
names and error codes only.

**When a run fails** (an error, a time limit or a missing key), the workflow
opens one issue, "Account deletion failed", assigned to Aidan, unless one is
already open. It names no account. Close it only once the stuck request is gone from `account_deletions`:
runs between retries skip that request and pass. Left open after that, the
next failure stays quiet. It cannot notice that no timer is starting the job.

Why a job and not the browser: the security rules rightly stop a browser from
deleting other people's copies of a person's votes, follows and comments, from
reading or deleting old version snapshots, and from deleting connector grants.
Loosening them would weaken them for everyone. The job uses Admin access.

## What is erased

- The sign-in account (email, name, photo link), the profile, the username (only
  if it is still theirs, deleted in the same write as the profile), profile
  details, privacy setting, bookmarks, public stacks, private settings (stacks,
  bell, categories, saved Terms agreement), connected AI apps.
- Every agent, skill and council they own, with its pending edit, old version
  snapshots, votes, comments, reports, roster checks, safety-review notes,
  review requests, report holds, Verified/Unverified list entry and search
  name. The item and its export marker are written in one batch, so the next
  catalog export drops a live public item. Review notes for items they deleted
  earlier, and for their stack names, go too.
- Their votes and old stars on other items (counters go down by one, in a
  transaction), their reports on items, their comments on other people's items
  (the whole comment).
- Their room messages, room reports, mutes and rate records. A chat ban is not
  erased: if it is still active it is copied to `chat_bans/<SHA-256 of the
lower-case email>` (the longer of two bans wins; an expired ban is not
  copied), and the rule for posting in rooms refuses anyone whose email hashes
  to an active ban. Only the scrambled email is kept. Admins see the copy in
  the muted and banned list (as a long code, with no profile) and lift it like
  any ban. Limit: another spelling of the same mailbox (Gmail dots or `+tags`)
  is a different hash, as it is for any email check. The delete page says this.
- Follows in both directions, blocks other people made of them, old friend
  links, bug reports they filed.
- Content reports from the report form: a report they filed stays, because it
  may be a legal notice, but their account id and contact email are removed from
  it, and their rate record is deleted. A report about their content stays as
  written.
- Company workspaces: their membership and join requests, their own demo
  workspace with its files and invites, invites sent to their email, and a test
  account entry for their email.

Other people's votes, comments and items are never touched.

**Kept on purpose.** Files someone added to a company library
(`enterprise_orgs/*/items`) stay with the company. Their `creator` field can hold
the person's email. The page tells the person so. See open question 1. Also kept:
items other people made from a copy of theirs, and councils of other people that
name one of their items (the member shows as missing, as after any deletion).
Search names of the sample items are never touched (they are not in the database).

## One item or comment at a time

- A deleted comment now loses its text as well as being hidden (rules: the
  update must set `deleted: true` and `body: ''`).
- Old versions of a deleted item cannot be removed by the browser. The **sweep**
  (`scripts/purgeDeleted.ts`, run through the same workflow by hand with
  `sweep` ticked) deletes version snapshots whose item is gone or now belongs
  to someone else, orphaned comments, votes and reports under a deleted item,
  review notes of deleted items, and the text of comments that were only hidden.
  Each deletion re-checks inside a transaction, so an item published during the
  sweep keeps its snapshot.
- **A deleted item's web address is never given out again** (2027-01-01). Deleting
  writes an empty record named by a hash of `kind:id`. The records cannot be
  listed or read back, but a signed-in person who guesses an address exactly can
  confirm it was used and deleted, including one with a username in it.
- **The sweep runs by itself once a week** (`weekly-cleanup.yml`, Sundays; owner
  decision, README section 4, 2026-12-30). It counts first and deletes nothing
  if there are more than 100 leftovers, or more than 20 deleted items with
  records still under them. A stopped or failed run opens one issue, "Weekly
  cleanup needs a look", assigned to Aidan. GitHub's timer can run late or skip
  a week, and nothing notices a skipped one. Versions of starter items are never
  swept. Moderation holds are never swept, nor are the reports of a held
  address, so deleting and republishing cannot clear a hold. It can still be run by hand from the Account deletion workflow with
  `sweep` ticked, which has no limit.

## The one-time cleanup

`npx tsx scripts/purgeDeleted.ts` counts, and changes nothing, unless given
`--apply`. Against the live database it also needs `--really`. It ran on the live
database for the first time on 2026-12-30 and removed 16 leftovers.

## Indexes

The job asks for comments by `author_uid` and `deleted`, room messages by
`author_uid`, and follows by `follower_uid` across all collections. These need
single-field indexes (added to `firestore.indexes.json`). The emulator does not
enforce indexes, so the first real run is the first proof. The job checks every
query read-only before it erases anything, so a missing index stops the request
with nothing erased and the request retries. It stays stuck until the index
exists. Deploy the indexes first and wait for them to build.

## Cost and scale

Erasing one account reads every item once (votes, stars and reports are found by
account id inside each item), every profile once, every company workspace
once, and every chat report once. A few hundred reads today, growing with the
number of items and people.

## Open questions for Aidan

1. **Company files.** Files someone added to an Enterprise workspace stay with
   the company (kept by default). Options: keep them, delete the ones that
   person added, or keep them and blank the `creator` email.
2. **Backups.** Decided by Aidan (2026-12-30): keep a list of deleted account
   ids, nothing else (see "The list of deleted accounts").
3. **Bans.** Decided by Aidan (decision card, 2026-12-27): an active chat ban
   is kept as a scrambled copy of the email, as described above.
4. **Speed.** The Worker's timer brings a deletion to about two hours. The page
   still says "within a day", which also covers that timer stopping.
5. **Narrower key.** The job uses the whole-project deploy key (as the other
   jobs do). A key limited to this job is a follow-up.
6. **Content reports** (PR 228): a filed report is kept and made anonymous.
   Say if reports should be erased instead.

## Protected files this change touches

`firestore.rules`, `firestore.indexes.json`, `.github/workflows/account-deletion.yml`,
README section 4. These need Aidan's or Tommy's agreement, recorded in
section 4, before merge. Likely conflicts with draft PR 228: `firestore.rules`,
README, Settings, Account.
