# Safety review of public items

Status: approved by the owner on 2026-12-12 (README section 4). Built in steps; this file says what each step does and what is still to come.

Applies to skills, agents, councils and public stacks. The review adds no cost of its own: the jobs run as scheduled GitHub Actions and the AI is a free API tier. Firebase is on Blaze with spending limits (README section 3, rule 2), and the review waits while the $10 limit has paused it.

## The flow, when finished

1. The author makes an item public. The privacy check runs as today.
2. The browser linter (`docs/SAFETY_LINTER.md`) runs. A real key stops the submission and shows where. Possible private data shows a warning the publisher confirms.
3. The site starts the review job right away (a timer also runs it every 5 minutes), and the job publishes it: the item goes public as **Pending verification**. If its version number was already published with other text, the job moves it to the next free patch version first. Administrators and the official account get no shortcut: their items go through the same steps.
4. The same job then re-lints the live item, sends the text to a free model API as quoted data, and gets a fixed JSON verdict: pass, unsure or reject, with reasons and a `harmful` flag.
5. Pass: **Verified**. Reject or unsure: **Unverified**, and the item stays live. A reject with `harmful` (malware, stealing keys or files, destructive commands) takes the item down at once and the author sees why. The author can edit it, or ask for another review of an Unverified item.
6. If the model is out of quota or down, the item simply stays Pending verification. A failure never marks anything Verified.
7. The model can only block or flag. Verified needs the linter and the model to agree.
8. Changed text goes back to Pending verification, because a verdict belongs to the exact text it read.

Copy for people says AgentLemon reviews items, never that an AI does.

## Reports and hiding (step 1, built)

- Councils, agents and skills have a Report button. One report per account per item, a confirmed email is required, and nobody reports their own item.
- `scripts/moderationWatch.ts` runs every 5 minutes, started by the connector Worker's cron (`.github/workflows/safety-watch.yml`; GitHub's own 15 minute schedule is a backup). It reads only reports changed since its cursor (`moderation_state/reports_watch`), counts reports per item, and when a live public item has 3 or more it:
  - sets `review_status` back to `pending`, which the exporter already treats as unpublished,
  - writes the export marker (`export_sources/<source>/changes/<id>`) so the next catalog build notices,
  - records `moderation_holds/<kind>_<id>` with the count, the reasons and the owner.
- It then starts the export workflow so the item leaves the catalog without waiting for the hourly run.
- Review → Reports lists reported items and marks held ones. **Restore** approves the item again and clears its reports and hold. **Take down** rejects it and clears them. **Dismiss reports** clears reports on an item that is still live.
- The watcher never approves anything and never touches an item that is not public and approved.
- Time to hide is about 15 to 30 minutes plus the deploy.

## The automatic reviewer (steps 2 and 3, built)

- `scripts/safetyReview.ts` runs in `.github/workflows/safety-review.yml`. Making an item public starts it at once: the site calls `POST /wake` on the connector Worker (`packages/connector/src/wake.ts`), which reads the item with the author's own sign-in and starts the job only if the item really waits and was saved in the last 2 minutes. It decides nothing about the item and stores nothing. One account can start the job every 25 seconds and 12 times an hour, and all accounts together 60 times an hour per Worker instance; past that the timer does the work. The site tries a failed start twice more, after 5 and 30 seconds. The Worker's cron also runs the job every 5 minutes, for a start that still failed and for items still waiting for their check (GitHub's own 15 minute schedule is a further backup). While items wait for the free model quota, one run repeats every minute for up to 4 minutes. When a reviewer approves, rejects or restores an item on the site, the same call with `{"kind":"export"}` starts the public rebuild (`ci.yml`), admins only. It signs in as the bot admin `safety-bot`, so the security rules and the Review page's own approve and reject code apply.
- Two steps per run. Step 1 publishes: every pending item and edit that clears the key check goes live and gets a `queued` verdict record. An item with a real key is never published (rejected with the key's location). Step 2 verifies: it reads the live items whose record is `queued` (a small query, so the free Firestore read quota is safe) and items whose author asked again, first come first served, at most 15 a run.
- A one-time backfill (`moderation_state/review_backfill`) queues items that were already live before this flow.
- Everyone's items are checked, including administrators' and @agentlemon's. Until this change those were called Verified without a model reading them. The job collects them once in `moderation_state/unread_recheck` (every Verified key whose verdict names no model) and reads one per run, after everything else that waits. An item keeps its badge until it has an answer, then gets the ordinary verdict.
- An administrator can still approve or take down any item by hand on the Review page. Approving by hand never gives a Verified badge: the export queues an item with no verdict, so it is Pending verification until the check has read it.
- While the $10 limit has paused the review, nothing here runs. New items and edits wait unpublished unless an administrator approves them by hand.
- The reviewer follows `docs/review-policy.md`. Owners edit that file by pull request.
- Models: `openai/gpt-oss-120b`, then `openai/gpt-oss-safeguard-20b` (built for policy-based safety judging; the probe showed llama-3.3-70b is not on this key, and the free limit is 8000 tokens a minute). If both are rate limited the items stay Pending verification.
- The reviewer reads everything: name, description, and for a skill every file (SKILL.md, references, scripts). Text is never cut. It is split into pieces of up to 14,000 characters (about 3,500 tokens, to fit the 8000 tokens a minute limit), and every piece must pass. Over 4 pieces stays Unverified.
- Only a real-looking key or token written into the text (SL-16) blocks. Instructions that touch credentials or private data (SL-05, SL-06, SL-13, SL-15) are warnings: the publisher reads them in the publish dialog and confirms. Every other linter finding is also a warning, given to the model as scan notes, so a normal skill is not stopped by a wording rule.
- Verified needs a pass from the model. A reject must quote the author's own words, or it counts as unsure (Unverified).
- Verdicts: `safety_reviews/{kind}_{id}` with a hash of the exact text. `queued` or no record is Pending verification, `approved` is Verified, `rejected` and `unsure` are Unverified. Authors read their own record; the public badge comes from the catalog build.
- An author asks for another review with `review_requests/{kind}_{id}`; the bot deletes it once the item has a new verdict.
- On an item removed as harmful, the same request asks a person to restore it from the Removed tab of the Review queue; the bot keeps it while the item is down. The bot also leaves the removed text pending if its author switches it to Only me and back (`removed_items/{kind}_{id}` notes the version).
- How long until live: about a minute for signed-in people. Signed-out visitors also wait for the catalog build the workflow starts when anything changed (about 2 minutes, because it skips tests that this exact commit already passed; about 7 right after a merge). The hourly build is only a backup.
- Run the workflow with `probe=true` to list the models the key can use and the free limits.

## The stacks gate (step 4, built)

- A stack can be switched public only when every item on it is live (in the public catalog). An item that is under review, hidden after reports or rejected is not live, so the owner is told which items to fix first, and a public stack that now holds one goes back to private. Visitors only ever see items that are live in the catalog.
- The stack's own text is its name. A scheduled step (`scripts/stackReview.ts`, inside the Safety review workflow) screens each new or renamed public stack name with the same model and policy (`docs/review-policy.md`, section Stack names). A name that is rejected or that the model cannot judge takes the stack back to private, and the owner sees why on the stack's switch. Verdicts are stored in `safety_reviews/stack_{uid}_{id}`. Sharing or renaming a public stack starts this check at once, so a name is usually live for about a minute before it is checked, and at most about 5 if that start fails.

## Scripts in skills (owner decision, 2026-12-12)

Skills may include scripts at every visibility. The reviewer reads them in full (`docs/review-policy.md`, section Scripts in a skill) and rejects malicious code. People see a notice on the card, the item page and beside Save and Add to stack, and the connector returns a `script_warning` for the AI to relay and ask before running anything.

## Later steps

- More lint rules (secrets, unknown URLs).
- Verification, as a fast lane or a badge, was dropped on 2026-12-12 because a confirmed email is already required to publish. It can come back later.

## Stored data

New collections only: `moderation_holds`, `moderation_state`, `safety_reviews`, `review_requests` and `removed_items`. No field is added to any existing record.
