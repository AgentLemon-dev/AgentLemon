# Stacks

Which AI covers which of your items. Approved by the owner on 2026-12-05 (README decision log). Build brief: `prompts/stacks.md`. Tasks ST-1 to ST-5 in README section 6.

A **stack** is one AI app the user has (Claude, ChatGPT, Gemini, Cursor, Codex, Copilot, or another) plus the list of the user's own skills, agents, and councils that this AI covers. The page lives at `/stacks` and is signed-in only. Since 2026-12-16 it has three views (README section 4): Constellation and Map, canvas graphs of the work categories (`src/components/stacks/graph/`), and Your AIs, a board with one column per AI plus the bench (`AiBoard.tsx`). Clicking an item opens its pop-up with the category and the AIs that load it. The old map, board and Orbit are gone, so the activity helpers below no longer have a screen.

## 1. Behavior

1. **Auto-fill.** An item saved from a chat through the connector lands in the stack for the AI it came from, with no clicks.
2. **Move by hand.** Drag an item to another stack, or use the "Move to" menu. A hand move always beats a rule. An item can sit on several stacks ("Also keep in Claude").
3. **Split councils.** Different stacks can run different members of one council. Splitting never edits the council record; it only writes `placements["council:<id>"].members`.
4. **On the bench.** Anything no rule places (site uploads, saves from an app we cannot name) waits on the bench: it exists, but no AI covers it yet. Stored data still calls this state unsorted (an empty `stacks` array; the page's id is `unsorted`); only the label changed (README decision log, 2026-12-05).
5. **The AI knows its list.** The connector's `get_my_stack` returns a short brief. The AI guide tells every signed-in AI to call it once at the start of a specialized task.

## 2. Storage

Two owner-only documents per user. Nothing about stacks is ever public, and no public file format changes.

| Document                             | Holds                                               | Cap                                 |
| ------------------------------------ | --------------------------------------------------- | ----------------------------------- |
| `users/{uid}/private/stacks`         | `StacksDoc`: stacks, rules, placements              | 12 stacks, 40 rules, 600 placements |
| `users/{uid}/private/stack_activity` | `StackActivityDoc`: the newest events, oldest first | 300 shown, 400 stored               |

One read loads the whole page and one write makes a move atomic. At the caps the stacks document stays around 100 KB, far under Firestore's 1 MiB limit.

Types: `src/types/stack.ts`. Placement keys are `kind:id` with no version, so a stack follows the user's latest version of an item. Council member keys are `kind:id` too.

`StackApp` (`claude`, `chatgpt`, `gemini`, `cursor`, `codex`, `copilot`, `other`) is wider than the public `OriginApp` union on purpose and lives only in stacks data. Released local servers parse `origins.json` strictly, so `OriginApp` does not change.

### Rules

`firestore.rules`, under `users/{uid}/private/{doc}`:

- `stacks` and `stack_activity`: read, create, update, and delete only by the owner.
- Writes are shape-checked: `stacks_schema_version == 1`, keys limited to the documented set, list and map sizes capped as above, `updated_at` a string.
- `preferences` is unchanged.

The rules check shape and size. The deep check (unknown stack ids, member keys, date formats) is `validateStacksDoc` in `src/lib/stacks.ts`, which the site runs before writing and after reading. The connector uses `readStacksDoc` and `readStackActivity`, hand-written readers with the same rules and no zod, because zod alone took about 2 ms of the Worker's 9 ms budget at the caps; a test checks that both accept exactly the same inputs.

## 3. Routing

`routeNewItem(doc, item, savedFrom)` picks the stacks for a new item:

1. A placement with `placed_by: 'user'` already exists: keep it (a hand move beats every rule).
2. Rules top to bottom; the first match wins. A rule matches on `saved_from`, `tag`, `kind`, or `needs` (a capability the item's app-specific tools require, from `detectAppTools()` in `portability.ts`).
3. No rule matched: `[]`, which puts it on the bench. There is no hidden "same app" fallback, so turning off a stack's "saved from" rule really stops auto-fill.

A new document starts with one "saved from X -> X stack" rule per stack.

`stackAppFromHost(host)` maps a connector grant's host to an app. `claude.ai` and `chatgpt.com` are confirmed from real grant records. Gemini's redirect hosts (`oauth-redirect*.googleusercontent.com`, `vertexaisearch.cloud.google.com`) map to `gemini` from Google's documentation, confirmed from a real grant (2026-12-11). Everything else, including loopback clients, is `other`. Cursor, Codex, and Copilot stacks are filled by hand until their hosts are confirmed (answered in README section 4, 2026-12-11).

## 4. Councils

`councilParts(doc, council)` lists, per stack, the stages and members it runs. Members with the same `order` form one stage. A **handoff** exists wherever stage N and stage N+1 are on different stacks; one is listed for every pair of stacks that differ. An unsplit council kept on several stacks runs whole on each, with no handoff.

`splitWarnings(council, placement, stacks, memberTexts)` reports:

- `stage_split`: one stage on several stacks ("You will start both yourself").
- `no_stack`: a member no AI runs.
- `missing_capability`: a member whose app-specific tools need a capability (browse, code, files, images, artifacts) its stack is not set up for. Capabilities are what the user ticks in stack settings, not a claim about the app.

## 5. The brief

`buildStackBrief(doc, stackId, items, councils)` returns the markdown below. It is shown on the stack settings screen and returned by `get_my_stack`.

```text
# Your AgentLemon stack: Claude
You cover the 3 items below. When the user asks for one, load it with get_item and run it here.

Skills
- cams45@1.0.0
Agents
- executive-strategy-memo@2.0.0
Councils (your part only)
- sample-research-desk: stage 1. Tell the user when you finish so they can start stage 2 on ChatGPT. Give them your output to paste there.

Not on this list? Tell the user which stack covers it, and ask before running it.
```

A stack that runs a later stage gets "Ask the user for stage 1's output from Claude first." A stack that runs only some members of a stage gets "(name only)". An unsplit council is listed as `id@version`. Until ST-5 ships, handoffs go through the user, who pastes the output into the next AI.

## 6. Activity log

Events: `{ at, type, stack?, item?, detail? }` with `type` one of `load`, `read`, `save`, `move`, `split`, `handoff`, `warn`.

| Event           | Written by              | When                                               |
| --------------- | ----------------------- | -------------------------------------------------- |
| `load`          | Connector, user's token | `get_item` returns one of the user's own items     |
| `read`          | Connector               | `get_my_stack`                                     |
| `save`          | Connector               | `save_skill`, `save_agent`, `save_council` succeed |
| `move`, `split` | Site                    | A hand move or a saved split                       |
| `handoff`       | Nobody until ST-5       |                                                    |

Nothing is logged for a user who has not set up stacks: the connector only appends when the stacks document exists. Loads of public items through the public connector are anonymous and never logged. A failed log write never fails the tool call. The site says this in Settings, with a "Clear activity" button.

The connector appends `save` and `load` events with Firestore's `appendMissingElements` transform, so it never reads the log on a save. The stored list can therefore grow past 300 until the next full rewrite (any change on the site, or `get_my_stack`) trims it back to the newest 300; the rules stop it at 400, after which appends fail quietly until a trim. Readers always show the newest 300.

`appendActivity` keeps the newest 300 on every full rewrite. `activityMetrics`, `hourlyBuckets`, `loadsByStack`, and `feedRows` turn the log into the map's metric tiles, timeline lanes, hub status, and live feed. No number on the page comes from anywhere else, and nothing AgentLemon cannot know (tokens, latency) is shown.

## 7. Connector

- **Auto-route on save.** After a save succeeds, the connector reads the stacks document with the user's own token, through a field mask: only `stacks`, `rules`, and the new item's placement, never all 600 placements. If it exists, it places the item with `placeNewItem` and writes back only that placement (an update mask) with the document's `updateTime` as a precondition, in the same commit as the activity append. If that write fails (a conflict twice, or the rules' 600-placement cap) the save still succeeds, with the note "Saved, but not placed in a stack". With no stacks document it does nothing.
- **`get_my_stack`** (read-only, `items:read`). Optional `stack` (id or name). With no argument, the stack whose `app` matches the calling client; with several, it returns the list and asks. Returns `{ stack, brief, items, council_parts }`. It writes `last_read_at` at most once every 10 minutes.
- **Cost.** A save or own-item load adds one masked read and, with stacks set up, one write (the commit carries both documents). `get_my_stack` costs one read for the revocation check, two for the stacks document and log, one page of item metadata per 20 to 25 items, and one write. Measured in workerd with stacks at every cap (12 stacks, 40 rules, 599 placements, 300 events): 6.2 to 7.1 ms CPU for a 200 KiB save, the same as without stacks (limit 9 ms; `packages/connector/benchmark.mjs`).

## 8. ST-5: handoff notes (not started)

Optional. `save_handoff(council_id, stage, text)` and `get_handoff(council_id)` at `users/{uid}/handoffs/{council_id}`. This writes chat-generated text into Firestore, so it needs the owner's written OK in the decision log before anyone starts. Until then the handoffs tile reads "Needs handoff notes".
