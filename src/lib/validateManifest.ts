import { Ajv2020 } from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import type { AgentManifest, AgentRecord } from '../types/agent'

import {
  agentIdSchema,
  agentRecordSchema,
  authorHandleSchema,
  manifestSchema,
  storedAgentRecordSchema,
  versionSchema,
} from './manifestSchema'

export {
  agentIdSchema,
  agentRecordSchema,
  authorHandleSchema,
  manifestSchema,
  versionSchema,
}

let storedAgentSchema: ReturnType<typeof storedAgentRecordSchema> | undefined
export function validateAgentRecord(value: unknown): AgentRecord {
  // Only storage readers need this extension. Keep it out of the released
  // registry bundle, which shares the manifest validator.
  const schema = (storedAgentSchema ??= storedAgentRecordSchema())
  const record = schema.parse(value)
  // Strip storage metadata before reusing manifest and JSON Schema validation.
  validateManifest(manifestSchema.strip().parse(record))
  return record
}

export function createSchemaValidator(options: { optimize?: boolean } = {}) {
  // No remote reference fetching. Unresolvable refs fail closed during compilation.
  const ajv = new Ajv2020({
    strict: true,
    allErrors: true,
    validateFormats: true,
    ...(options.optimize === false ? { code: { optimize: false } } : {}),
  })
  addFormats(ajv)
  return ajv
}

// One Ajv instance for checking manifests. A new instance compiles the
// JSON Schema meta-schema first, which took about 10 ms per schema in the
// browser, so a 44-agent catalog froze the page for over a second on every
// read. After each check every schema is cleared again, `$id`s included (the
// meta-schemas stay), so one manifest can never resolve a `$ref` against
// another. The compiled code is only a check and never runs, so it is not
// optimized.
let manifestChecker: Ajv2020 | undefined
function checkJsonSchema(schema: object) {
  const ajv = (manifestChecker ??= createSchemaValidator({ optimize: false }))
  try {
    ajv.compile(schema)
  } finally {
    ajv.removeSchema()
  }
}

export function validateManifest(value: unknown): AgentManifest {
  const manifest = manifestSchema.parse(value)
  for (const field of ['input_schema', 'output_schema'] as const) {
    try {
      checkJsonSchema(manifest[field])
    } catch (error) {
      throw new Error(`${manifest.id}.${field}: invalid JSON Schema`, {
        cause: error,
      })
    }
  }
  return manifest
}

export function validateCatalog(value: unknown): AgentManifest[] {
  if (!Array.isArray(value)) throw new Error('Catalog must be an array')
  const agents = value.map(validateManifest)
  const ids = new Set<string>()
  for (const agent of agents) {
    if (agent.visibility !== 'public')
      throw new Error('Catalog contains a non-public agent: ' + agent.id)
    if (ids.has(agent.id)) throw new Error(`Duplicate catalog id: ${agent.id}`)
    ids.add(agent.id)
  }
  return agents
}
