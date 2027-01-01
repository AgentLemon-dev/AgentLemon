# Build: Stacks (which AI covers what)

You are working in `aarmenia10/AgentLemon`. Read `README.md` section 0 first and follow it: shared board claim, branch per task, `npm run lint`, `npm run format:check`, `npm run build`, `npm test`, `npm run test:firestore` and `npm run test:package` all pass before any merge, and you update the README when you finish. Save this file to `prompts/stacks.md` in your first commit so the other AIs can find it.

The owner (Aidan) approved this feature on 2026-12-05. Add it to README section 6 as a new block of tasks, ST-1 to ST-5, with a decision-log row. Do not start ST-5 without his written OK in the decision log.

## What Stacks is

The current product is specified in [Stacks](../docs/STACKS.md). This historical build brief describes the AI coverage layer. In the site, a stack is a work category such as Finance classes or Job search. The connector and the storage contract below use the original term for an AI’s coverage list.

1. Auto-fill. When the user saves something from a chat through the connector, it lands in the stack for the AI it came from. Saved from Claude goes to the Claude stack, with no clicks.
2. Move by hand. The user drags an item to another stack ("swish it"), or uses a "Move to" menu. A hand move always beats a rule. An item can sit in more than one stack ("Keep in Claude too").
3. Split councils. A council can be split so different stacks run different members. Example: stage 1 of `sample-research-desk` on Claude, stage 2 on ChatGPT.
4. Unsorted. Anything no rule places (site uploads, saves from an app we can't name) waits in Unsorted. No AI covers it.
5. The AI knows its list. A connector tool, `get_my_stack`, returns a short brief to the calling AI: "you cover these items; for councils, only your stages; for anything else, say which stack covers it and ask first." The AI guide tells every AI to call it at the start of a task.

The design is on the AgentLemon Stacks canvas (link in the PR description from the owner). This file describes every screen in words, so you can build without opening it.

## What already exists (verified 2026-12-05 at `b6f3d94`)

- `origin_app?: 'claude' | 'chatgpt' | 'other'` on `AgentRecord`, `SkillManifest`, and (as a free string) `CouncilManifest`. `src/lib/portability.ts` has `OriginApp`, `clientOriginApp(host)` (claude.ai and chatgpt.com only), and `originLabel()`.
- The connector sets origin in `packages/connector/src/accountTools.ts` from `clientOriginApp(context.grant?.app)` inside `save_skill`, `save_agent` and `save_council`. Account tools today: `account_status`, `list_my_items`, `get_item`, `save_*`.
- Councils: `src/types/council.ts`. Each `CouncilMember` has `ref` (`kind:id@version`), `role`, and `order`. Members with the same `order` run in parallel.
- My items lives at `/me` (`src/pages/MePage.tsx`). Nav links are in `src/components/nav/siteLinks.ts`. Routes are in `src/router/routes.ts`. `RequireAccount` gates signed-in pages.
- `firestore.rules`: `users/{uid}/private/{doc}` currently allows only `doc == 'preferences'`.

## Constraints

- Invariants in README section 3 hold. Spark plan only, no Cloud Functions, no server-side inference. Public browsing still costs zero Firestore reads (Stacks is signed-in only, so it is fine).
- Do not change the `OriginApp` union or any public file format. Released local servers parse `origins.json` strictly. Stacks gets its own wider app list (below) that lives only in the stacks data.
- No new runtime dependency for drag and drop. Use native HTML5 drag events plus a keyboard and touch "Move to" menu. The menu is required, not a fallback, because drag is unreachable by keyboard and awkward on phones.
- Use the site's existing theme tokens and `src/components/ui.tsx` patterns. Do not hardcode hex values from the canvas.

## Data model (ST-1 and ST-2)

One document per user: `users/{uid}/private/stacks`. One read loads the whole page and one write makes a move atomic. Keep it well under the 1 MiB document cap: at most 12 stacks, 40 rules, 600 placements.

```ts
// src/types/stack.ts
export const STACKS_SCHEMA_VERSION = 1

/** Wider than OriginApp on purpose. Lives only in stacks data. */
export type StackApp =
  'claude' | 'chatgpt' | 'gemini' | 'cursor' | 'codex' | 'copilot' | 'other'

export type StackColor = 'teal' | 'orange' | 'pink' | 'green' | 'purple' | 'ink'
export type StackCapability =
  'browse' | 'code' | 'files' | 'images' | 'artifacts'

export interface Stack {
  id: string // slug, unique within the doc
  name: string // 1 to 40 chars
  app: StackApp
  color: StackColor
  capabilities: StackCapability[]
  last_read_at?: string // ISO, set by get_my_stack, throttled
}

/** kind:id with no version: a stack follows the user's latest version. */
export type ItemKey = `${'agent' | 'skill' | 'council'}:${string}`

export interface Placement {
  stacks: string[] // stack ids; empty array means Unsorted
  placed_by: 'rule' | 'user'
  /** Councils only. Member ref (kind:id, no version) -> stack id. */
  members?: Record<string, string>
  updated_at: string
}

export type RuleWhen =
  | { saved_from: StackApp }
  | { tag: string }
  | { kind: 'agent' | 'skill' | 'council' }
  | { needs: StackCapability }

export interface StackRule {
  id: string
  when: RuleWhen
  to: string
} // to: stack id

export interface StacksDoc {
  stacks_schema_version: typeof STACKS_SCHEMA_VERSION
  stacks: Stack[] // array order is display order
  rules: StackRule[] // first match wins; Unsorted is the implicit last rule
  placements: Record<ItemKey, Placement>
  updated_at: string
}
```

Put the pure logic in `src/lib/stacks.ts`, Node-free and Ajv-free like `portability.ts`, because the connector Worker imports it:

- `validateStacksDoc(value)` with zod, enforcing the caps above.
- `stackAppFromHost(host)`: claude.ai -> claude, chatgpt.com -> chatgpt, plus any other hosts you can confirm from real grant records. Do not guess hosts. Anything unknown -> other.
- `routeNewItem(doc, item, savedFrom)`: returns stack ids. Order: rules top to bottom, first match wins; with no matching rule, a stack whose `app` equals `savedFrom` (only when `savedFrom !== 'other'`); otherwise `[]` (Unsorted). Default rules for a new doc are "saved from X -> X stack" for each stack.
- `moveItem`, `copyItem`, `removeFromStack`, `deleteStack` (its items fall back to Unsorted, never vanish), `setCouncilMember`.
- `councilParts(doc, council)`: per stack, which stages and members it runs, and the handoffs between stages (a handoff exists wherever stage N and stage N+1 are on different stacks).
- `splitWarnings(council, placement, stacks)`: members of one stage on different stacks ("you will start both yourself"), members with no stack, and items whose `detectAppTools()` result needs a capability the target stack lacks (reuse `portability.ts`).
- `buildStackBrief(doc, stackId, items, councils)`: the markdown the AI reads (format below).

Rules (ST-2): owner-only read and write of `users/{uid}/private/stacks`, with a shape check (`stacks_schema_version == 1`, keys limited to the five above, list sizes capped). Keep the existing `preferences` rule. Add rules tests in the firestore test suite. Service: `src/services/stackStore.ts` (load, save with `updated_at`, and an optimistic move that rolls back on a write error).

Activity log (feeds the map's live feed, metrics and timeline). A second owner-only document, `users/{uid}/private/stack_activity`, holds a capped ring of the newest 300 events: `{ at, type: 'load' | 'read' | 'save' | 'move' | 'split' | 'handoff' | 'warn', stack?: string, item?: ItemKey, detail?: string }`. The connector appends `load` (an AI fetched one of the user's own items through `get_item`), `read` (`get_my_stack`) and `save` events with the user's own token; the site appends `move` and `split`. Loads of public items through the public connector are anonymous and never logged. One write per event stays far inside the free tier for one person. Add `appendActivity(doc, event)` to `src/lib/stacks.ts` (drops the oldest past 300) and helpers that turn the log into the metric numbers, the 24 hourly buckets per stack, and the feed rows. Rules: owner-only read and write, shape-checked, list capped.

First run. If the doc doesn't exist, the page shows an empty state: "Set up stacks from what you have." One click creates a Claude stack and a ChatGPT stack, then places every existing item by its `origin_app`. Items with no origin go to Unsorted.

## Screens (ST-3)

Add `/stacks` to `routes.ts`, gate it with `RequireAccount`, and add "Stacks" to `SITE_LINKS` after Councils with a distinct Lucide icon (not `Layers`, which Skills uses). Components go in `src/components/stacks/`.

Item kind colors match the landing helix: skills lemon, agents bluish purple, councils green. Always pair the color with the word (Skill, Agent, Council); color never carries meaning alone. Stack identity uses the stack's color as a filled tile with a two-letter monogram (Cl, Ch, Ge). No third-party logos.

### Stacks page, desktop

1. Header: eyebrow "Your AIs", h1 "Stacks", one-line lead. Right side: secondary pill "Routing rules", primary pill "New stack" (one primary per view).
2. Summary row of four small cards: stacks, items covered, councils split across AIs, unsorted.
3. Unsorted tray: dashed border card. Each item has a "Send to…" button. A link "Add a rule for these".
4. Board: one column card per stack, wrapping on narrow screens, then a dashed "Add a stack" tile. Column header: color tile, "{name} stack", status line ("Claude last read this stack 4 min ago", from `last_read_at`, or "Not checked in yet"), a settings button. Under it, a chip with the auto-fill rule ("Auto-fills from: Saved from Claude" or "Filled by hand"). If the app can't be detected yet, a note says saves from it land in Unsorted. Then sections Skills, Agents, Councils with counts. Each item row: grip, kind square, name, "Skill · 1.0.0", optional badge ("From ChatGPT" after a hand move, "Split" for councils). A split council row also shows a thin segmented bar, one segment per stage in that stage's stack color, the current stack's segments ringed, plus a line like "Stage 1 here · stage 2 on ChatGPT". Footer link "What {name} reads".
5. Selecting an item (click or Enter) opens a "Move to" menu: the other stacks, then "Also keep in {current}".
6. Bottom row: "Split councils" panel (each council with a per-stage bar, labels "1 · Claude · source check", the handoff sentence, and "Edit split") and "Recent moves" (last 10 moves, kept in local state from this session plus `updated_at` per placement; no new collection).

Dropping an item on a column moves it. Holding Alt (Option) while dropping copies it. Announce every move in an `aria-live` region ("Moved research-source-check to ChatGPT").

### Map view (the default view): "mission control"

A "Map | Board" toggle sits in the page header. Map is the default on `md` and up. Phones always get the list, because a node map is unreadable at 390px. The map canvas is always dark, the same way code blocks are always dark in this design system. In light theme the site nav around it stays cream; in dark theme the whole page is espresso, as drawn.

Build the map as layered elements, back to front, with no graph library (the layout is computed, not freeform):

1. Ground. Near-black (`#0e0c0b`) with a soft purple haze (radial gradients in the agent purple, about 20% at the center), a faint hexagon grid (an SVG `<pattern>`, about 5% white, faded out toward the edges with a radial `mask-image`), a sparse star field with faint links between near neighbors, and a few large soft "bokeh" circles near the edges for depth. All of it is `aria-hidden` and static except a slow drift on the bokeh.
2. Radar sweep. A large conic-gradient wedge centered on the core, about 10% purple at its leading edge, rotating once every 14 seconds and masked to fade out.
3. Lines (one SVG layer): a faint dashed orbit; spokes from the core to each hub (lemon at the core end, the stack color at the hub end, with a blurred glow copy underneath); thin links from each hub to its items in the stack color; shared-council arcs (below).
4. Moving particles. Small glowing dots that travel along lines with CSS `offset-path: path(...)` and an `offset-distance` keyframe. Lemon dots run core to hub when an item is loaded; green dots run hub to core when something is saved; lemon dots travel each shared-council arc in the direction work flows. Particles only run for events from the last few minutes, so a quiet account looks quiet.
5. Nodes (real `<a>` or `<button>` elements):
   - Core. Your AgentLemon library at the center: a lemon disc with the total item count ("17 · ITEMS"), a slowly counter-rotating dashed lemon ring, and a pill under it ("YOUR LIBRARY · AGENTLEMON"). Clicking it opens the board.
   - Hubs, one per stack, sitting on an ellipse around the core (start at 200°, 340° and 90° for three stacks; spread evenly for more). Each hub is a HUD reticle about 180px across: an outer tick ring (60 ticks) plus a broken outer ring and a small triangle marker, rotating slowly (60 to 90 seconds per turn); an inner ring of three arcs showing the stack's mix (lemon share for skills, purple for agents, green for councils, with small gaps); and a dark core disc with a stack-colored border, inner glow, the monogram ("Cl") and the name in small mono caps. A status pill sits just outside the ring: "READING NOW · 9 LOADS" (pulse rings on the core while `last_read_at` is under 2 minutes old), "ACTIVE 10M AGO · 5 LOADS", or "NOT CHECKED IN YET" with a dashed border and dimmer glow.
   - Items orbit their hub on its outer side (away from the core, never in the lines' way) at about 118px, each a 30px ring in the stack color with a glowing core whose shape and color give the kind: lemon circle for a skill, purple diamond for an agent. Name labels are 11px mono, set to the outside of the node with a dark text shadow so they read over lines. An item loaded in the last minute gets a lemon ping ring.
   - Shared councils sit on the orbit between the stacks that share them, so the orbit itself becomes the council links: an elliptical arc from stack A's hub through the council node to stack B's hub, stroked with a gradient (A's color, green in the middle, B's color), a blurred glow copy underneath, and small white dashes flowing toward the later stage. The council node is a green glowing hexagon with the member count inside, labeled outside the orbit with its name and stage pills ("1 CLAUDE → 2 CHATGPT"). A council on one stack is just another item around that hub.
   - Unsorted items float on a dashed lemon ring close around the core, with dashed outlines, dimmed cores, and a caption "UNSORTED · NOT ON ANY AI".
6. Overlays (glass panels: espresso at about 66% opacity, a 1px light border, `backdrop-filter: blur(16px)`):
   - Top left: eyebrow, "Stacks" with a pulsing "LIVE" chip, the Map | Board toggle, and "+ New stack".
   - Top row: four metric tiles with sparklines: "LOADS · 24H", "SAVES · 7 DAYS", "HANDOFFS · 7 DAYS", and "COVERAGE" (covered/total, a lemon progress bar, and a link to the unsorted items). Every number comes from the activity log below. Do not show token counts, latency or anything else AgentLemon cannot know.
   - Under the metrics: legend chips that double as filters (Skill, Agent, Council, Unsorted, Shared council, Live activity) and, at the right, "DRAG A NODE ONTO ANOTHER AI TO HAND IT OVER".
   - Right column, top: an inspector for the selected node. For a council: name, "3 members · 2 AIs · 1 handoff", a mini lane grid (AIs down, stages across, member roles in tinted cells, an animated "HANDOFF" arrow), the split checks, and "Edit split" (primary) plus "AI briefs". Selecting any node also draws a dashed lemon ring around it on the map.
   - Right column, below: the live feed, newest first, each row a timestamp, a colored tag (LOAD purple, READ teal, HANDOFF lemon, SAVE and SPLIT green, MOVE neutral, WARN orange) and one sentence ("Claude loaded research-source-check"). Filter chips: All, Loads, Saves, Moves, Handoffs. The list fades out at the bottom and scrolls.
   - Bottom: a 24-hour timeline, one lane per stack, with each hour drawn as a block in the stack color (stronger when busier), small green marks for saves, a lemon diamond where a handoff happened, hour labels, and a "NOW" line. A stack with no events says so in its lane.
   - Bottom right: zoom in, zoom out, and fit buttons. The map pans and zooms; fit runs on load and on resize.
7. Motion rules. Every animation stops under `prefers-reduced-motion: reduce`. Keep it to transforms, opacity, `stroke-dashoffset` and `offset-distance` so it stays smooth. Pause animations when the tab is hidden.
8. Interaction. Hovering a node highlights its lines and fades the rest to 40%. Dragging an item onto a hub moves it (the particle trail plays once); dropping a council between two hubs opens the split editor. Every node is focusable and Enter opens the same "Move to" menu as the board. Clicking a feed row selects its node on the map.
9. Scale. Above 20 items on one stack, collapse the extras into a "+N more" node that opens that stack's board column. Above 6 stacks, keep the ellipse and shrink hubs to 140px.

### Split a council (visual editor)

Same dark ground as the map. One lane per stack, a glass band tinted from the stack's color on the left, with a small spinning reticle badge, the stack name and its status. Columns are stages ("STAGE 1 · RUN TOGETHER", "STAGE 2 · GETS STAGE 1'S OUTPUT") split by a dashed divider. Members are glass cards with a glowing border in their lane's color, a grip, the kind core, the name in mono and "Agent · role". Empty cells show a dashed "Nothing here" or "Drop here to run it on {stack}".

While dragging, the card tilts slightly and lifts, its old spot turns into a dashed placeholder, the target cell glows in that lane's color, and the checks panel shows a preview of what the drop would change (for example, "Preview: stage 1 splits across two AIs. You start each one yourself"), alongside capability checks ("Gemini can read files"). "What each AI is told" updates live, with new lines marked. The handoff between stages is a glowing curved connector with a gradient from one lane's color to the next, flowing dashes, a traveling particle and a lemon "HANDOFF CLAUDE → CHATGPT" pill. Save and Cancel sit bottom right. On phones, fall back to the dialog form below.

### Split a council (dialog)

Title is the council name; caption "Council · version · N members in M stages". Quick-set pills: "Whole council on {stack}" for each stack, "Split by stage", "Split by member". Main column: one card per stage ("Stage 1 · These run together"), each member with name, kind, role, and a segmented radio group of stacks. Between stages that change stacks, a dashed handoff row ("Handoff: Claude to ChatGPT"). Side panel "Checks" from `splitWarnings`, and a dark code block "What ChatGPT is told" showing that stack's brief lines for this council. Footer: "Saving updates both stacks. The council itself doesn't change." with Cancel and Save split. Splitting never edits the council record; it only writes `placements[council:id].members`.

### Stack settings (`/stacks/:id`)

Back link to Stacks. Header with tile, name, last-read status, primary "Save changes". Left: Basics (name, AI app select, color swatches), "What lands here on its own" (toggles that edit this stack's rules), "What {name} can do" (capability chips used by the warnings), a quiet "Delete stack (its items go to Unsorted)". Right: "What {name} reads", the exact `buildStackBrief` output in a dark code block with Copy, and a short "How {name} gets this" box with a "Copy as project instructions" button (for apps without the connector).

### New stack and routing rules

New stack dialog: grid of apps (apps with a stack already are shown but marked "Has a stack"), name field, "Start with" radio (Empty, Copy another stack, Take everything tagged X), and a note when the app can't be detected yet. Routing rules: numbered list, "When" chip -> "Stack" chip, "Unsorted" fixed last, "Add a rule", and drag to reorder (with up and down buttons for keyboard).

### Phone

Stack switcher as scrolling pills with counts, one stack's list at a time, a move button on each row that opens a bottom sheet with the target stacks and a primary "Move to {stack}".

## Connector (ST-4)

In `packages/connector/src/accountTools.ts`:

1. Auto-route on save. After `save_skill`, `save_agent` or `save_council` succeeds, load the user's stacks doc with the user's own token. If it exists, place the new item with `routeNewItem(doc, item, stackAppFromHost(context.grant?.app))` and write it back. If the write fails, the save still succeeds; return a note "Saved, but not placed in a stack". If no doc exists, do nothing. Return the stack name in the save result ("Saved privately. It's in your Claude stack.").
2. `get_my_stack` (read-only account tool). Optional `stack` argument (id or name). With no argument, use the stack whose `app` matches the calling client; if there are several, return the list and ask. Returns `{ stack, brief, items, council_parts }`. Throttle the `last_read_at` write to once per 10 minutes.
3. Brief format (keep it short; the AI reads it every task):

```text
# Your AgentLemon stack: Claude
You cover the 7 items below. When the user asks for one, load it with get_item and run it here.

Skills
- cams45@1.0.0
Agents
- executive-strategy-memo@2.0.0
Councils (your part only)
- sample-research-desk: stage 1. Tell the user when you finish so they can start stage 2 on ChatGPT.

Not on this list? Tell the user which stack covers it, and ask before running it.
```

4. Update the AI guide everywhere it lives (`docs/AI_GUIDE.md`, `packages/mcp-server/src/guide.ts`, the connector's server instructions): when signed in, call `get_my_stack` once at the start of a specialized task, prefer items on your stack, and for anything on another stack say which AI covers it and ask first. Never refuse an item just because it's on another stack; the user decides.
5. Log `load`, `read` and `save` events to the activity log (see the data model). Batch with the existing write when there is one, and never fail a tool call because the log write failed.
6. Release a new connector version per the existing release steps and record it in the README.

## Handoff notes (ST-5, needs owner OK first)

Optional second phase. Tools `save_handoff(council_id, stage, text)` and `get_handoff(council_id)`, stored at `users/{uid}/handoffs/{council_id}`, private, overwritten each run, text capped at 20 KB and run through the safety linter. Without ST-5, the brief tells the AI to hand the output to the user to paste into the next AI. This writes chat-generated text into Firestore, so it needs the owner's sign-off recorded in the decision log. Until ST-5 ships, the map shows no HANDOFF events and the handoffs tile reads "Needs handoff notes" instead of a number.

## Done when

- ST-1: types, `src/lib/stacks.ts`, `docs/STACKS.md`, and unit tests covering routing order, hand moves beating rules, delete-stack fallback to Unsorted, council parts and handoffs, split warnings, and the brief text.
- ST-2: rules and rules tests pass; a second user can't read or write another user's stacks doc.
- ST-3: a signed-in user sets up stacks, sees the mission-control map (core, reticle hubs, orbiting items, council arcs, live feed, metrics and timeline from real activity), switches to the board, drags an item between stacks on both views, moves one by keyboard and on a phone width, splits a council by stage, and reads the brief on the settings screen. Light and dark themes both pass contrast.
- ST-4: saving a skill from Claude puts it in the Claude stack with no clicks and shows up in the live feed; asking Claude "what's on my stack?" returns the brief and logs a read; the guide change ships in a released connector.
- README section 1, section 6 statuses, and the decision log are updated.

## Open questions for the owner (stop and ask; do not invent answers)

1. Which other AI apps send a recognizable host through the connector grant today? Only claude.ai and chatgpt.com are confirmed. Until more are confirmed, Gemini, Cursor and Codex stacks are filled by hand.
2. Should a public item from someone else (added to My items as shared) be placeable in a stack, or only the user's own items? This spec covers own items only.
3. ST-5 handoff notes: yes or no.
4. Is it OK to log which of the user's items each AI loads? It's their own private data, but say so in Settings and give a "Clear activity" button either way.
