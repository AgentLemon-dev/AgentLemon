import type { GraphData, GraphItem, GraphKind } from './types'

/** Preview data: a believable workspace of 43 items in 7 categories. */
const RAW: Record<string, [string, GraphKind][]> = {
  Marketing: [
    ['Campaign Planner', 'agent'],
    ['Social Writer', 'skill'],
    ['Brand Review Desk', 'council'],
    ['SEO Brief Builder', 'skill'],
    ['Email Sequencer', 'agent'],
    ['Ad Copy Tester', 'skill'],
    ['Launch Checklist', 'skill'],
  ],
  Product: [
    ['Spec Builder', 'agent'],
    ['Release Notes Helper', 'skill'],
    ['PRD Critic', 'agent'],
    ['Roadmap Ranker', 'skill'],
    ['User Story Splitter', 'skill'],
    ['Feedback Sorter', 'agent'],
    ['Beta Triage Council', 'council'],
    ['Competitive Teardown', 'skill'],
  ],
  Research: [
    ['Market Scout', 'agent'],
    ['Paper Summarizer', 'skill'],
    ['Interview Synthesizer', 'agent'],
    ['Survey Designer', 'skill'],
    ['Source Checker', 'skill'],
    ['Trend Radar', 'council'],
  ],
  Engineering: [
    ['Code Review Council', 'council'],
    ['Test Writer', 'skill'],
    ['Bug Repro', 'agent'],
    ['API Doc Writer', 'skill'],
    ['Migration Planner', 'agent'],
    ['Security Review', 'agent'],
    ['PR Describer', 'skill'],
    ['Log Explainer', 'skill'],
    ['Incident Postmortem', 'council'],
  ],
  Finance: [
    ['Budget Forecaster', 'agent'],
    ['Invoice Chaser', 'skill'],
    ['Expense Coder', 'skill'],
    ['Cash Runway', 'agent'],
    ['Pricing Model', 'skill'],
  ],
  Sales: [
    ['Lead Scorer', 'agent'],
    ['Call Prep', 'skill'],
    ['Proposal Drafter', 'agent'],
    ['Objection Handler', 'skill'],
  ],
  Unsorted: [
    ['Meeting Recap', 'skill'],
    ['Travel Planner', 'agent'],
    ['Recipe Scaler', 'skill'],
    ['Inbox Zero', 'skill'],
  ],
}

// Deterministic, so every screenshot shows the same picture.
function seeded(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

export function demoGraph(): GraphData {
  const rand = seeded(7)
  const ais = [
    { id: 'claude', name: 'Claude', color: '245,158,91' },
    { id: 'chatgpt', name: 'ChatGPT', color: '79,195,180' },
    { id: 'gemini', name: 'Gemini', color: '124,170,255' },
  ]
  const categories = Object.keys(RAW).map((name) => ({
    id: name === 'Unsorted' ? 'unsorted' : `c${name.toLowerCase()}`,
    name,
  }))
  const items: GraphItem[] = []
  for (const category of categories)
    for (const [name, kind] of RAW[category.name]) {
      const roll = rand()
      const loaded =
        roll < 0.14
          ? []
          : roll < 0.55
            ? [ais[Math.floor(rand() * 3)].id]
            : roll < 0.88
              ? ais.filter(() => rand() < 0.62).map((ai) => ai.id)
              : ais.map((ai) => ai.id)
      items.push({
        key: `${kind}:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name,
        kind,
        category: category.id,
        ais: loaded.length ? loaded : roll < 0.14 ? [] : ['claude'],
      })
    }
  return { categories, items, ais }
}
