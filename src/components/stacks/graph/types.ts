/**
 * Data the Stacks graph draws. It is a plain projection of the page's own
 * data (categories, items, the AIs that load them), so the graph never reads
 * Firestore and can run on demo data for previews.
 */

export type GraphKind = 'skill' | 'agent' | 'council'

export interface GraphCategory {
  id: string
  name: string
}

export interface GraphAi {
  id: string
  name: string
  /** "r,g,b" or any CSS color. */
  color: string
}

export interface GraphItem {
  /** kind:id */
  key: string
  name: string
  kind: GraphKind
  category: string
  /** Ids of the AIs that load it; empty means on the bench. */
  ais: string[]
  /** True while the item is waiting for verification before being copied. */
  pending?: boolean
}

export interface GraphData {
  categories: GraphCategory[]
  items: GraphItem[]
  ais: GraphAi[]
}

export type GraphVariant = 'constellation' | 'map'
