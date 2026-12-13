# Safety review of public items

Status: approved by the owner on 2026-12-12 (README section 4). Built in steps; this file says what each step does and what is still to come.

Applies to skills, agents, councils and public stacks. Everything is free: Firebase stays on Spark, the jobs run as scheduled GitHub Actions, and the AI is a free API tier.

## The flow, when finished

1. The author makes an item public. The privacy check runs as today.
2. The browser linter (`docs/SAFETY_LINTER.md`) runs. A real key stops the submission and shows where. Possible private data shows a warning the publisher confirms.
3. The item is **Under review**. Everyone except admins goes through the review, first come, first served. An admin's own items skip the AI and are approved by the bot at the next run.
4. A scheduled job re-lints it, sends the text to a free model API as quoted data, and gets a fixed JSON verdict: pass, unsure or reject, with reasons.
5. Pass: approved and published at the next catalog build. Unsure: an admin decides. Reject: the author sees the reasons and what to fix, and can edit and resubmit.
6. If the model is out of quota or down, the item waits. A failure never approves anything.
7. The model can only block or flag. A clean result needs the linter and the model to agree.

## Reports and hiding (step 1, built)

- Councils, agents and skills have a Report button. One report per account per item, a confirmed email is required, and nobody reports their own item.
- `scripts/moderationWatch.ts` runs every 15 minutes (`.github/workflows/safety-watch.yml`). It reads only reports changed since its cursor (`moderation_state/reports_watch`), counts reports per item, and when a live public item has 3 or more it:
  - sets `review_status` back to `pending`, which the exporter already treats as unpublished,
  - writes the export marker (`export_sources/<source>/changes/<id>`) so the next catalog build notices,
  - records `moderation_holds/<kind>_<id>` with the count, the reasons and the owner.
- It then starts the export workflow so the item leaves the catalog without waiting for the hourly run.
- Review → Reports lists reported items and marks held ones. **Restore** approves the item again and clears its reports and hold. **Take down** rejects it and clears them. **Dismiss reports** clears reports on an item that is still live.
- The watcher never approves anything and never touches an item that is not public and approved.
- Time to hide is about 15 to 30 minutes plus the deploy.

## The automatic reviewer (steps 2 and 3, built)

- `scripts/safetyReview.ts` runs every 15 minutes (`.github/workflows/safety-review.yml`). It signs in as the bot admin `safety-bot`, so the security rules and the Review page's own approve and reject code apply.
- Order: first come, first served, new items and pending edits alike. Admins' own items are skipped. At most 15 items a run.
- The reviewer follows `docs/review-policy.md`. Owners edit that file by pull request.
- Models: `openai/gpt-oss-120b`, then `openai/gpt-oss-safeguard-20b` (built for policy-based safety judging; the probe showed llama-3.3-70b is not on this key, and the free limit is 8000 tokens a minute). If both are rate limited the items wait.
- The reviewer reads everything: name, description, and for a skill every file (SKILL.md, references, scripts). Text is never cut. It is split into pieces of up to 14,000 characters (about 3,500 tokens, to fit the 8000 tokens a minute limit), and every piece must pass. Over 4 pieces goes straight to a person.
- Only a real-looking key or token written into the text (SL-16) blocks. Instructions that touch credentials or private data (SL-05, SL-06, SL-13, SL-15) are warnings: the publisher reads them in the publish dialog and confirms. Every other linter finding is also a warning, given to the model as scan notes, so a normal skill is not stopped by a wording rule.
- Approve only if there is no block finding and the model says pass. A linter block rejects without asking the model. Unsure and unreadable answers go to a person. A rejection must quote the author's own words.
- Verdicts: `safety_reviews/{kind}_{id}`. The author sees them on the item card (a Published, Under review or Not approved badge; Not approved opens the reasons with an Edit and resubmit button). Items with a person or hidden after reports read as Under review to the author. Visitors see nothing until an item is published.
- Run the workflow with `probe=true` to list the models the key can use and the free limits.

## The stacks gate (step 4, built)

- A stack can be switched public only when every item on it is live (in the public catalog). An item that is under review, hidden after reports or rejected is not live, so the owner is told which items to fix first, and a public stack that now holds one goes back to private. Visitors only ever see items that are live in the catalog.
- The stack's own text is its name. A scheduled step (`scripts/stackReview.ts`, inside the Safety review workflow) screens each new or renamed public stack name with the same model and policy (`docs/review-policy.md`, section Stack names). A name that is rejected or that the model cannot judge takes the stack back to private, and the owner sees why on the stack's switch. Verdicts are stored in `safety_reviews/stack_{uid}_{id}`. A name is live for up to about 15 minutes before it is checked.

## Scripts in skills (owner decision, 2026-12-12)

Skills may include scripts at every visibility. The reviewer reads them in full (`docs/review-policy.md`, section Scripts in a skill) and rejects malicious code. People see a notice on the card, the item page and beside Save and Add to stack, and the connector returns a `script_warning` for the AI to relay and ask before running anything.

## Later steps

- More lint rules (secrets, unknown URLs).
- Verification, as a fast lane or a badge, was dropped on 2026-12-12 because a confirmed email is already required to publish. It can come back later.

## Stored data

New collections only: `moderation_holds`, `moderation_state`, and later `safety_reviews`. No field is added to any existing record.
