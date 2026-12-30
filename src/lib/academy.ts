/**
 * AgentLemon Academy: the 10-minute beginner course at `/academy`.
 *
 * Contract between the content (this file) and the page that renders it
 * (`src/pages/AcademyPage.tsx`). The page reads only what is exported here;
 * the wording lives here so it can be tested and changed without touching UI.
 *
 * Audience: people who do not know what an agent, a skill, or a connector is.
 * Plain words, short sentences, one action per step.
 */
import { ACCOUNT_RESOURCE } from '../services/connectorConfig'

/** The connector link the Academy teaches: the signed-in one, a superset of
 * the public link, because the lessons save the learner's own items
 * (docs/CONNECTOR_AUTH.md section 3). */
export const ACADEMY_CONNECTOR_URL = ACCOUNT_RESOURCE

export interface AcademyCopy {
  /** Button and box label, for example "Copy the prompt". */
  label: string
  /** The exact text the learner copies. */
  text: string
}

export interface AcademyLink {
  label: string
  /** A path on this site, for example `/settings`. */
  to: string
}

export interface AcademyStep {
  /** Stable id: progress is stored under it, so never rename one. */
  id: string
  title: string
  /** Rough minutes for this step. The steps add up to the advertised total. */
  minutes: number
  /** Plain-language paragraphs, shown in order. */
  body: readonly string[]
  /** Optional text to copy into the AI chat. */
  copy?: AcademyCopy
  /** Optional page on this site the step points to. */
  link?: AcademyLink
  /** Optional second copy box that works in any app. */
  fallbackCopy?: AcademyCopy
}

export const ACADEMY_TITLE = 'AgentLemon Academy'

export const ACADEMY_TAGLINE =
  'In 10 to 15 minutes, connect AgentLemon to any AI you use and make your first agent and skill.'

/** The promise, as short bullets for the top of the page. */
export const ACADEMY_PROMISE: readonly string[] = [
  'Connect AgentLemon to your AI so you can stop copying and pasting between apps.',
  'Learn what agents and skills are by trying one of each.',
  'Make and save a simple agent and skill of your own.',
]

export const ACADEMY_STEPS: readonly AcademyStep[] = [
  {
    id: 'what',
    title: 'Meet AgentLemon',
    minutes: 1,
    body: [
      'AgentLemon is a library of ready-made helpers for your AI. It’s also a place to keep the helpers you make.',
      'You use them right inside the AI you already use or pay for. Your AI does the work, and AgentLemon keeps the instructions handy.',
    ],
  },
  {
    id: 'connect',
    title: 'Connect AgentLemon to your AI',
    minutes: 3,
    body: [
      'A connector lets your AI talk to AgentLemon. Your AI can’t add it to itself, so this one step is yours: you add the link below in your AI app’s settings. After that, your AI does the rest.',
      'Every AI app puts this in a different place, and the names change often, so there’s no fixed list of menus here. Paste the second box into your AI and it will teach you how to do it in its own app. If it says it isn’t sure, ask it to point you to its official help page.',
      'When it’s set up, ask your AI, “Am I signed in to AgentLemon?” Some apps only allow custom connectors on paid plans.',
    ],
    copy: { label: 'Copy the connection link', text: ACADEMY_CONNECTOR_URL },
    fallbackCopy: {
      label: 'Paste this into your AI to get connected',
      text: `Teach me how to add a custom MCP connector (a remote MCP server) inside whatever app this is. The address is ${ACADEMY_CONNECTOR_URL} and it signs in with OAuth. Use this app’s own menu names and give me one step at a time, then wait for me. Your knowledge of your own menus may be out of date, so say so if you’re unsure, and point me to this app’s official help page for custom connectors. If my plan can’t add custom connectors, tell me plainly.`,
    },
  },
  {
    id: 'agent',
    title: 'Try an agent',
    minutes: 2,
    body: [
      'An agent is a ready-made set of instructions that helps your AI act like a specialist for one job. A story editor, for example, can spot details that change from one scene to the next.',
      'If you’re following the guided prompt, your AI does this step for you: it searches AgentLemon, picks an agent, and follows its instructions on a short example.',
    ],
  },
  {
    id: 'skill',
    title: 'Try a skill',
    minutes: 2,
    body: [
      'A skill is a short how-to your AI can follow. A meeting notes skill can turn messy notes into a tidy summary.',
      'An agent gives your AI a role, and a skill gives it steps for a specific task. Your AI tries one on a few made-up notes.',
    ],
  },
  {
    id: 'council',
    title: 'Try a council',
    minutes: 1,
    body: [
      'A council is a small team of agents that work in stages on a bigger job, such as one agent drafting and another reviewing.',
      'Your AI finds a council, reads how its members work together, and explains it in plain words. It runs the stages with its own tools.',
    ],
  },
  {
    id: 'make-skill',
    title: 'Make your first skill',
    minutes: 2,
    body: [
      'Think of a small task your AI just helped you with. You can save your own version of the steps so you can use them again.',
      'Your AI shows you the steps, then saves them when you say yes. The skill is private, where only you can see it. You’ll find it under My items.',
    ],
    link: { label: 'My items', to: '/me' },
  },
  {
    id: 'make-agent',
    title: 'Make your first agent',
    minutes: 2,
    body: [
      'Pick one job you’d like a specialist to do again. Give your AI a role and tell it what a good result looks like.',
      'Your AI shows you its instructions, then saves them when you say yes. The agent is private, where only you can see it. Look for it under My items.',
    ],
    link: { label: 'My items', to: '/me' },
  },
  {
    id: 'next',
    title: 'Keep going',
    minutes: 1,
    body: [
      'From any AI app connected to your AgentLemon account, ask for one of your own items by name.',
      'Open My items to share with friends or ask to make something public. It can appear in the public library, marked Pending verification, before AgentLemon’s check finishes.',
      'Want to try another helper? See the agents and skills picked for you.',
    ],
    link: { label: 'Agents and skills picked for you', to: '/suggestions' },
  },
]

/** Total minutes, from the steps. */
export function academyMinutes(): number {
  return ACADEMY_STEPS.reduce((sum, step) => sum + step.minutes, 0)
}

/** The one prompt the learner pastes into their AI before connecting. */
export function academyTutorPrompt(): string {
  return [
    'Open by saying “AI made simple: the AgentLemon Academy”. Be my patient tutor. Use short sentences and everyday words. Give me one action at a time and wait for me to say I’m done before moving on. Use only features you can confirm AgentLemon has.',
    `1. Connect. A connector lets this app talk to AgentLemon, and you can’t add it for me, so teach me how to add a custom MCP connector (a remote server) inside whatever app this is. The link is ${ACADEMY_CONNECTOR_URL} and it signs in with OAuth. It is also on https://agentlemon.dev/academy. Use this app’s own menu names, one step at a time, and ask me what I see if it differs. Your knowledge of your own menus may be out of date, so say so when you’re unsure and point me to this app’s official help page. If needed, help me turn the connector on in this chat. Then use the AgentLemon account_status tool. If it asks me to connect, wait while I sign in and check again. If the tool is missing, setup isn’t finished for this chat, so help me recheck. If this app can’t add custom connectors or save items, tell me plainly and suggest another AI app.`,
    '2. Try an agent. Explain that an agent helps my AI act like a specialist. Use the search_registry tool to find Story Continuity Editor, then get_agent to read its instructions. Use it on this example, treating the lost key as the only established fact and checking only these two scenes: Jo loses her only key in scene one and opens a door with it in scene two. Show me one small fix and wait.',
    '3. Try a skill. Explain that a skill gives my AI steps for a specific task. Use the search_skills tool to find Meeting Notes Cleanup (meeting-notes-cleanup), then get_skill to read it. Use it on these notes: Sam will send the draft Friday. We still need to pick a room. Show me the recap and wait.',
    '4. Try a council. Explain that a council is a small team of agents that work in stages on a bigger job. Use the search_councils tool to find one that fits a small writing or review task, then get_council to read its stages and members. Explain who does what in plain words, run it on a short example of mine, and wait.',
    '5. Make a skill. Help me make a short how-to from the recap we just tried. Ask me to name it. Show me the instructions and ask if I want to save them. When I say yes, use save_skill to save it privately. Tell me when it’s saved and wait.',
    '6. Make an agent. Help me make a specialist for one small job, like checking a story for details that don’t line up. Show me its name and instructions and ask if I want to save it. When I say yes, use save_agent to save it privately. Confirm it saved. After I say I’m done, use list_my_items to show the two new items and point me to My items at https://agentlemon.dev/me. Follow any additional pages until you find both.',
    'If a save fails, explain the reason in plain words. Saving requires signing in to AgentLemon, confirming my email, choosing a username, and allowing the app to save. If the item is too big, help me shorten it. Agents and skills can be up to 200 KB each, and each skill file can be up to 100 KB. Ask before trying again. Only say an item was saved after the save succeeds.',
  ].join('\n\n')
}
