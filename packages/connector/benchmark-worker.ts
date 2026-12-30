// Only bundled by benchmark.mjs. The production Wrangler entry is src/worker.ts.
import { createConnector } from './src/connector'
import { tokenCodec } from './src/tokens'
import {
  ACCOUNT_RESOURCE,
  CONNECTOR_ORIGIN,
  READ,
  WRITE,
} from '../../src/services/connectorConfig'
import { SEED_AGENTS } from '../../src/data/seedAgents'
import { LEGAL_VERSION } from '../../src/lib/legalVersion'
import {
  START,
  TEST_ENV,
  TEST_RING,
  idToken,
} from '../../tests/connectorFixture'

const user = 'benchmark-user'

/** Firestore REST encoding for the worst-case stacks documents below. */
function encode(value: unknown): object {
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'number') return { integerValue: String(value) }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } }
  return {
    mapValue: {
      fields: Object.fromEntries(
        Object.entries(value as object).map(([k, v]) => [k, encode(v)]),
      ),
    },
  }
}
const at = new Date(START).toISOString()
const stackIds = Array.from({ length: 12 }, (_, i) => `stack-${i}`)
// Stacks at every cap (ST-4): 12 stacks, 40 rules, 599 placements (room for
// the new save), and a full 300-event log.
const stacksFields = (
  encode({
    stacks_schema_version: 1,
    stacks: stackIds.map((id, i) => ({
      id,
      name: `Stack ${i}`,
      app: i === 0 ? 'claude' : 'other',
      color: 'teal',
      capabilities: ['browse', 'code', 'files'],
    })),
    rules: Array.from({ length: 40 }, (_, i) => ({
      id: `r${i}`,
      when: { tag: `tag-${i}` },
      to: stackIds[i % 12],
    })),
    placements: Object.fromEntries(
      Array.from({ length: 599 }, (_, i) => [
        `skill:existing-skill-${i}`,
        {
          stacks: [stackIds[i % 12], stackIds[(i + 1) % 12]],
          placed_by: 'rule',
          updated_at: at,
        },
      ]),
    ),
    updated_at: at,
  }) as { mapValue: { fields: object } }
).mapValue.fields
const activityFields = (
  encode({
    stacks_schema_version: 1,
    events: Array.from({ length: 300 }, (_, i) => ({
      at,
      type: 'load',
      stack: stackIds[i % 12],
      item: `skill:existing-skill-${i}`,
    })),
    updated_at: at,
  }) as { mapValue: { fields: object } }
).mapValue.fields
const timestampValue = new Date(START).toISOString()
const handle = createConnector({
  now: () => START,
  fetchCatalog: async () => Response.json(SEED_AGENTS),
  async fetch(url, init) {
    if (url.endsWith('/connector_grants/benchmark-user'))
      return Response.json({
        fields: {
          epoch: { integerValue: '0' },
          grants: {
            mapValue: {
              fields: {
                benchmark: {
                  mapValue: {
                    fields: {
                      gen: { integerValue: '1' },
                      created: { timestampValue },
                      refreshed: { timestampValue },
                    },
                  },
                },
              },
            },
          },
        },
      })
    if (url.endsWith('/users/benchmark-user'))
      return Response.json({
        fields: {
          handle: { stringValue: 'benchmark' },
          display_name: { stringValue: 'Benchmark' },
        },
      })
    // The benchmark user has accepted the live Terms.
    if (url.endsWith('/users/benchmark-user/private/terms_agreement'))
      return Response.json({
        fields: { version: { stringValue: LEGAL_VERSION } },
        updateTime: at,
      })
    if (url.includes('/users/benchmark-user/private/stacks?')) {
      // Firestore honors the field mask: return only the named top-level
      // fields (a placement mask for a new item matches nothing).
      const names = new URL(url).searchParams.getAll('mask.fieldPaths')
      return Response.json({
        fields: Object.fromEntries(
          Object.entries(stacksFields).filter(([name]) => names.includes(name)),
        ),
        updateTime: at,
      })
    }
    if (url.endsWith('/users/benchmark-user/private/stacks'))
      return Response.json({ fields: stacksFields, updateTime: at })
    if (url.endsWith('/users/benchmark-user/private/stack_activity'))
      return Response.json({ fields: activityFields, updateTime: at })
    if (url.endsWith(':commit') && init?.method === 'POST')
      return Response.json({})
    throw new Error('Unexpected upstream in benchmark')
  },
})

export default {
  async fetch(request: Request) {
    const url = new URL(request.url)
    if (url.pathname === '/benchmark-token') {
      const now = () => START / 1000
      const expires = now() + 3300
      return new Response(
        await tokenCodec(TEST_RING, now).seal(
          'at',
          {
            uid: user,
            grant: 'benchmark',
            epoch: 0,
            scopes: [READ, WRITE],
            aud: ACCOUNT_RESOURCE,
            idToken: idToken(user, START),
            idExpires: now() + 3600,
          },
          expires,
        ),
      )
    }
    return handle(
      new Request(`${CONNECTOR_ORIGIN}${url.pathname}`, request),
      TEST_ENV,
    )
  },
}
