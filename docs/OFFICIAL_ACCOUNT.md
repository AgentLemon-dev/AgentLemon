# The official AgentLemon account

Approved 2026-12-28 (README section 4). Running the move needs a separate yes. One account owns the 97 starter items (44 agents, 42 skills, 11 councils) so they can be edited on the site like any other item.

## The one setting

`official_account/current`, with one field, `uid`. Missing or empty means no official account: the site, the rules and the export behave as before and the export is identical. It is written only with Admin access (the move script). `official_account/private` holds the account's lower-case email so the rules can refuse it as a test account. The site cannot read it. The email never goes in this repository: pass it as `OFFICIAL_ACCOUNT_EMAIL` when running the move.

## What changes when it is filled

- Only that account may create an item on one of the 97 sample addresses (`firestore.rules`, `src/lib/reservedIds.ts`) and use the username `agentlemon`.
- The editors (Studio, SkillUpload, CouncilPage) treat those addresses as the owner's own, so a public edit stays on the same page. Before this, saving moved the item to a new address and deleted the old copy.
- The export reads the starter items from Firestore, ignores anyone else's item on a sample address, and takes Verified from `moderation_state/verification`.
- The account is never deleted (rules, deletion job, Settings) and never a test account (rules, wipe code).
- The safety review checks its items like everyone else's: Pending verification until the check has read them, and taken down if found harmful.
- The account cannot be frozen (rules, freeze job).

## Running the move (only with Aidan's yes)

Run it from GitHub: Actions, "Official account move", Run workflow, on `main`. `count` (the default) and `count-undo` write nothing. `move` and `undo` also need the same word typed in the confirm box. The workflow needs the repository secret `OFFICIAL_ACCOUNT_EMAIL` to move; counting works without it. It cannot pass `--allow-edits`. Logs are public and name no person.

The steps below are what the workflow runs. The account is the one the setting names, or before that the holder of `agentlemonhq`.

1. `tsx scripts/officialAccountMove.ts` prints counts only and exits 1 if anything is off.
2. Add `--apply`, with `OFFICIAL_ACCOUNT_EMAIL` set. It refuses unless the sign-in account exists, is enabled, has confirmed that email and matches it. It stores what only the source holds (still owned by the seed owner) and each item's text fingerprint for Verified, fills the setting, then hands each item over in one atomic write and renames the username. The account keeps holding `agentlemonhq`, so nobody else can claim it. After every step it runs the export into a temp folder and stops if the list of public items changed. Run it again at any point: it only does what is left. A rerun after the setting is filled leaves verdicts alone and does not bring back a starter you deleted.
3. `tsx scripts/officialAccountUndo.ts --apply` hands records back first, then empties the setting. It refuses if the account changed items (edited, hidden, or an edit waiting for review) unless `--allow-edits`. `--check-export` proves the export still runs.

**What `--allow-edits` loses.** Edits stop being shown, hidden starters become public again and waiting edits are deleted. For agents, the next export overwrites the stored copy with the source, so the edited text is gone from the live record (published versions stay in `agent_versions`). For skills and councils the stored copy stays until another move replaces it with the source. Copy anything you want to keep first.

Tests: `tests/official-account.test.ts`, `tests/official-account.emulator.ts`, `tests/official-account-move.emulator.ts` (in `npm run test:firestore`).

## Known gaps

- The 97 sample addresses are listed in `firestore.rules` as well as `src/lib/reservedIds.ts`; keep them in step (a test checks it).
- A public edit still waits for an admin other than the owner to approve it (`mayApprove`), unless `config/review.allow_self_approval` is on.
- The connector still files new saves on a sample address under a hidden address, even for this account.
- The owner can delete a starter item from the site like any item it owns.
