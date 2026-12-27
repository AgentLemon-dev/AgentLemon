# Account deletion

A person can erase their own account from Settings, Account, Delete your
account. This page says what happens, why it works this way, and what is not
decided yet. Decision row: README section 4, 2026-12-27 (proposed).

## How it works

1. The person types `DELETE` and confirms. They must have signed in within the
   last 10 minutes, so a borrowed, still-open session cannot erase an account.
   The security rules check the same thing (`auth_time`).
2. The browser writes one document, `account_deletions/<account id>`, holding
   only `requested_at`, then signs the person out and clears this browser's
   memory of them. It deletes nothing itself.
3. `.github/workflows/account-deletion.yml` runs every 15 minutes with the
   service account. `scripts/processAccountDeletions.ts` takes up to 10
   requests per run and calls `eraseAccount` (`scripts/accountErasure.ts`).
4. When every step worked, the sign-in account is deleted last and the request
   document is removed. If any step failed, the request stays and the next run
   repeats it. Every step is safe to repeat.

Why a job and not the browser: the security rules rightly stop a browser from
deleting other people's copies of a person's votes, follows and comments, from
reading or deleting old version snapshots, and from deleting connector grants.
Loosening those rules to let the browser do it would weaken them for everyone.
The job reads and writes with Admin access, so the rules stay as they are.

## What is erased

- The sign-in account (email, name, photo link), the profile, the username,
  profile details, privacy setting, bookmarks, public stacks, private settings,
  stacks, bell and categories.
- Every agent, skill and council they own, with its pending edit, its old
  version snapshots, its votes, comments, reports and roster checks, its
  safety-review notes, review requests, report holds and search name. A live
  public item is marked so the next catalog export drops it.
- Their votes and old stars on other people's items (the item's counters go
  down by one), their reports on items, and their comments on other people's
  items (the whole comment, not only its text).
- Their room messages, room reports, mutes, bans and rate records.
- Follows in both directions, blocks other people made of them, old friend
  links, their connected AI apps, bug reports they filed, and their company
  workspace membership and join requests.

- The saved Terms agreement (`users/<uid>/private/terms_agreement`) goes with the
  rest of the person's private documents.
- Content reports (from the report form): a report they filed stays, because it
  may be a legal notice, but their account id and contact email are removed
  from it. Their report rate record is deleted. A report about their content
  is kept as it is; it holds only what the reporter wrote.

Other people's own votes, comments and items are never touched.

Not done by the job, on purpose: items that other people made from a copy of
theirs, councils of other people that name one of their items (the member shows
as missing, as after any deletion today), and files added to a company
workspace (open question 1).

## One item or comment at a time

- A deleted comment now loses its text as well as being hidden (rules: the
  update must set `deleted: true` and `body: ''`).
- Old versions of a deleted item cannot be removed by the browser. The daily
  sweep (03:17 UTC, same workflow, **off until the owner sets the repository
  variable `ACCOUNT_SWEEP` to `on`**, because its first run also erases the
  leftovers of items deleted before launch, which is the one-time cleanup) deletes version snapshots whose item is
  gone or now belongs to someone else, orphaned comments, votes and reports
  under a deleted item, review notes of deleted items, and the text of comments
  that were only hidden.

## The one-time cleanup

`npx tsx scripts/purgeDeleted.ts` counts, and changes nothing, unless it is
given `--apply`. Against the live database it also needs `--really`. It was
written and tested on the emulator only and has **not** been run on real data.
Run the dry run first and read the counts. The daily sweep does the same work,
so the one-time run is only needed if the leftovers should go before the first
daily sweep after launch.

## Indexes

The job asks for comments by `author_uid` and `deleted`, room messages by
`author_uid`, and follows by `follower_uid` across all collections. These need
single-field indexes (added to `firestore.indexes.json`). The emulator does not
enforce indexes, so the first real run is the first proof. Failing for a
missing index is loud (the request stays) and harmless.

## Cost and scale

Erasing one account reads every item once (votes, stars and reports are found
by account id inside each item), every profile once (blocks and old friend
links), and every chat report once. That is a few hundred reads at today's size
and grows with the number of items and people. If it ever gets heavy, give
votes and reports a searchable `uid` field in a later change.

## Open questions for Aidan

1. **Company workspaces.** Files someone added to an Enterprise workspace stay
   with the company today. Options: keep them (the company owns its library),
   or delete the ones that person added, or keep them but remove the person's
   name from them. Keeping is the default here.
2. **Backups.** A weekly backup lives up to 30 days and still holds a deleted
   account. Restoring one would bring that account back. Options: (a) say in the
   policy that backups expire within 30 days and accept the risk of a restore
   inside that window; (b) keep a list of erased account ids (ids only, no
   personal detail) and make the restore script erase them again right after
   a restore; (c) both, which is what a regulator expects most. (b) changes the
   backups repository (`restore.mjs`) and needs a place to keep the list.
3. **A banned person deleting their account** removes their ban record. They
   get a new account id if they sign up again, so a ban never followed the
   person. Say so if a ban should survive, and the list in question 2 can hold it.
4. **Timing.** The page says "within about 15 minutes". GitHub can run
   scheduled jobs late. The Cloudflare timer that already starts the safety
   review could start this job each minute too, if it should be faster.

## Protected files this change touches

`firestore.rules`, `firestore.indexes.json`, `.github/workflows/account-deletion.yml`,
README section 4. These need Aidan's or Tommy's agreement, recorded in
section 4, before merge.
