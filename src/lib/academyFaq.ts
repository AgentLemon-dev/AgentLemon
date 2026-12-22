/**
 * The plain-language answers on the Academy page (README section 4,
 * 2026-12-22): what an AI agent, an AI skill and an AI registry are. They are
 * written for people who type those questions into a search engine, and the
 * same text is shown on the page, written into its HTML at build time, and
 * sent to Google as FAQ data. Keep every answer true of the site as it is.
 */
export interface AcademyQuestion {
  id: string
  question: string
  answer: string
}

export const ACADEMY_FAQ_HEADING = 'AI agents and AI skills, explained'

export const ACADEMY_FAQ_INTRO =
  'New to this? These are the questions people ask first.'

export const ACADEMY_FAQ: readonly AcademyQuestion[] = [
  {
    id: 'what-is-an-ai-agent',
    question: 'What is an AI agent?',
    answer:
      'An AI agent is a ready-made set of instructions that makes your AI act like a specialist for one job, such as a contract reviewer, a study coach or a story editor. It says what the AI should do, in what order, what to check before answering, and what the answer should look like. The agent does not run anything itself. Your own AI app, such as Claude, ChatGPT or Gemini, reads the instructions and does the work.',
  },
  {
    id: 'what-is-an-ai-skill',
    question: 'What is an AI skill?',
    answer:
      'An AI skill is a short how-to your AI can follow for one task, such as cleaning up meeting notes or tailoring a resume. It is a written procedure, sometimes with example files, that the AI loads only when the task calls for it. An agent gives your AI a role, and a skill gives it steps for a specific task.',
  },
  {
    id: 'what-is-an-ai-agent-registry',
    question: 'What is an AI agent registry?',
    answer:
      'An AI agent registry is a public catalog where people publish agents and anyone can search, compare and load them. AgentLemon is one. You find an agent by what you need done, read what it does and what it expects from you, and load it into your AI app with one connection instead of copying and pasting between chats.',
  },
  {
    id: 'what-is-an-ai-skills-registry',
    question: 'What is an AI skills registry?',
    answer:
      'An AI skills registry is the same idea for skills: a searchable library of reusable AI procedures, each with an author, a version and a description. On AgentLemon you can browse public skills, save your own private copy to edit, and publish your own so other people can use it.',
  },
  {
    id: 'how-do-i-use-one',
    question: 'How do I use an AI agent or skill from AgentLemon?',
    answer:
      'Connect AgentLemon to your AI app once. The Academy on this page shows you how in a few minutes, with a prompt you can paste. After that, ask your AI to find an agent or skill for your task and use it. You can also save the ones you like to a stack so your AI apps share them.',
  },
  {
    id: 'is-it-free-and-safe',
    question: 'Is it free, and is it safe?',
    answer:
      'AgentLemon is free to use. Anyone can publish, so public items are checked by AgentLemon and show as Verified once they pass. A check is not a guarantee: read what an item does before you use it, and be careful with anything that includes scripts, because scripts run on your own device.',
  },
]

/** Schema.org FAQ data for the same questions, for search engines. */
export function academyFaqJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: ACADEMY_FAQ.map((q) => ({
      '@type': 'Question',
      name: q.question,
      acceptedAnswer: { '@type': 'Answer', text: q.answer },
    })),
  }
}
