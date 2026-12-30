import type { AgentManifest } from '../types/agent'

// The seed agents (about 150 kB) load only when the catalog cannot be read, and
// the manifest schema with the first catalog read, not with the startup bundle
// that every page waits for.
const seedAgents = () =>
  import('../data/seedAgents').then(({ SEED_AGENTS }) =>
    structuredClone([...SEED_AGENTS]),
  )
// Shape, public visibility and unique ids. Compiling every agent's JSON Schemas
// as well froze phones for about half a second. The export already does that to
// each agent before it can enter catalog.json (validateCatalog in
// scripts/export-catalog.ts), and agents that do not come from that file (live
// records, saves, the studio) are still checked in full by validateManifest.ts.
const catalogCheck = () =>
  import('./manifestSchema').then(
    ({ parsePublicCatalog }) => parsePublicCatalog,
  )

/**
 * Data-access contract for the catalog. The UI depends only on this interface,
 * so the backing store can be swapped without touching components.
 *
 * Read path guidance (Spark plan): `listAgents` should resolve from a static
 * `catalog.json` snapshot on Firebase Hosting, not a live collection scan.
 * A full-collection read per visitor exhausts the 50k reads/day quota at
 * roughly (50,000 / catalog size) page loads. See README, "Staying at $0".
 */
export interface AgentRepository {
  /** Full catalog snapshot. Filtering and sorting happen client-side. */
  listAgents(): Promise<AgentManifest[]>
  /** Single manifest by slug, or null when it does not exist. */
  getAgent(id: string): Promise<AgentManifest | null>
  /** Create or replace a manifest. Caller must be the authenticated author. */
  publishAgent(manifest: AgentManifest): Promise<void>
  /** Remove a manifest. Caller must be the authenticated author. */
  deleteAgent(id: string): Promise<void>
  /** Fire-and-forget view counter. Must never throw into the UI. */
  recordView(id: string): Promise<void>
}

const notImplemented = (method: string) => () =>
  Promise.reject(new Error(`AgentRepository.${method} is not implemented yet`))

/** How long a catalog read is reused before `/catalog.json` is read again. */
export const CATALOG_FRESH_MS = 5 * 60 * 1000

/** Static reads. Votes live in `src/services/ratings.ts`. Publishing awaits the author flow. */
export function createFirestoreAgentRepository(): AgentRepository {
  // The last valid catalog; the seed agents until a read succeeds.
  let cached: AgentManifest[] | undefined
  let pending: Promise<AgentManifest[]> | undefined
  // When the last good catalog was read. Pages, the bell and item actions all
  // ask for the catalog, so a fresh snapshot is reused instead of fetched,
  // parsed and checked again on every click. The file changes at most hourly.
  let freshAt = -Infinity
  const listAgents = (): Promise<AgentManifest[]> => {
    if (!pending && cached && Date.now() - freshAt < CATALOG_FRESH_MS)
      return Promise.resolve(structuredClone(cached))
    if (!pending) {
      pending = (async () => {
        try {
          const [response, parseCatalog] = await Promise.all([
            fetch('/catalog.json', { signal: AbortSignal.timeout(5000) }),
            catalogCheck(),
          ])
          if (!response.ok) throw new Error(`Catalog HTTP ${response.status}`)
          cached = parseCatalog(await response.json())
          freshAt = Date.now()
        } catch {
          // Network, SPA rewrite, or invalid snapshot: preserve the last valid data.
        }
        if (!cached)
          try {
            cached = await seedAgents()
          } catch {
            // The seed file did not load either (offline after a deploy).
            return []
          }
        return cached
      })().finally(() => {
        pending = undefined
      })
    }
    return pending.then((agents) => structuredClone(agents))
  }
  return {
    listAgents,
    getAgent: async (id) =>
      (await listAgents()).find((agent) => agent.id === id) ?? null,
    publishAgent: notImplemented('publishAgent'),
    deleteAgent: notImplemented('deleteAgent'),
    // No per-page-view writes on Spark.
    recordView: async () => {},
  }
}

export const agentRepository: AgentRepository = createFirestoreAgentRepository()
