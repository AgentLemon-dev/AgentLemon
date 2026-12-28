# The official AgentLemon account

Proposed 2026-12-27 (README section 4, waiting for approval). One account owns the 97 starter items (44 agents, 42 skills, 11 councils) so they can be edited on the site like any other item.

## The one setting

`official_account/current`, with one field, `uid`. Missing or empty means no official account: the site, the rules and the export behave as before and the export is identical. It is written only with Admin access (the move script). `official_account/private` holds the account's lower-case email so the rules can refuse it as a test account. The site cannot read it. The email never goes in this repository: pass it as `OFFICIAL_ACCOUNT_EMAIL` when running the move.

## What changes when it is filled

- Only that account may create an item on one of the 97 sample addresses (`firestore.rules`, `src/lib/reservedIds.ts`) and use the username `agentlemon`.
- The editors (Studio, SkillUpload, CouncilPage) treat those addresses as the owner's own, so a public edit stays on the same page. Before this, saving moved the item to a new address and deleted the old copy.
- The export reads the starter items from Firestore, ignores anyone else's item on a sample address, and takes Verified from `moderation_state/verification`.
- The account is never deleted (rules, deletion job, Settings) and never a test account (rules, wipe code).
- The safety review treats its items like an admin's.

## Running the move (Aidan only, after PR 227 is live and tested)

1. `tsx scripts/officialAccountMove.ts --uid <uid>` prints counts only and exits 1 if anything is off.
2. Add `--apply`. It stores what only the source holds (still owned by the seed owner), fills the setting, then hands each item over in one atomic write and renames the username. After every step it runs the export into a temp folder and stops if the list of public items changed. Run it again at any point: it only does what is left.
3. `tsx scripts/officialAccountUndo.ts --uid <uid> --apply` hands records back first, then empties the setting. It refuses if items were edited on the site (their edits would stop showing) unless `--allow-edits`. `--check-export` proves the export still runs.

Tests: `tests/official-account.test.ts`, `tests/official-account.emulator.ts`, `tests/official-account-move.emulator.ts` (in `npm run test:firestore`).

## Known gaps

- The 97 sample addresses are listed in `firestore.rules` as well as `src/lib/reservedIds.ts`; keep them in step (a test checks it).
- A public edit still waits for an admin other than the owner to approve it (`mayApprove`), unless `config/review.allow_self_approval` is on.
- The connector still files new saves on a sample address under a hidden address, even for this account.
- The owner can delete a starter item from the site like any item it owns.
