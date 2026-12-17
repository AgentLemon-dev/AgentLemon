import {
  councilTools,
  hostedCouncilReader,
} from '../../mcp-server/src/councils'
/**
 * The MCP server behind the remote connector. Stateless: one instance is
 * built per request and holds nothing afterwards, so there is no loaded
 * agent, no per-agent tool, and no list-changed notification.
 */
import { skillTools, hostedSkillReader } from '../../mcp-server/src/skills'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import {
  withVerification,
  type VerificationFile,
} from '../../mcp-server/src/verification'
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { AgentManifest } from '../../../src/types/agent'
import { versionSchema } from '../../../src/lib/manifestSchema'
import {
  createPortabilityBlock,
  type OriginApp,
} from '../../../src/lib/portability'
import {
  CONNECTOR_CONDENSED_GUIDE,
  CONNECTOR_GUIDE_PREFACE,
  GUIDE_NAME,
  GUIDE_URI,
  REGISTRY_GUIDE,
} from '../../mcp-server/src/guide'
import {
  BLUEPRINT_NOTICE,
  discoveryTools,
  jsonResult,
  PUBLIC_ONLY_DESCRIPTION,
  renderBlueprint,
  runDiscoveryTool,
  selectAgent,
  type PrivateItemHint,
} from '../../mcp-server/src/shared'
import { accountToolNames, accountTools } from './accountTools'
import { newerVersionNotice } from '../../mcp-server/src/newerVersion'

export const CONNECTOR_NAME = 'agentlemon-connector'
export const CONNECTOR_VERSION = '0.2.2'
const LOAD_TOOL = 'get_agent'
const getArgs = z.strictObject({
  agent_id: z.string().min(1),
  version: versionSchema.optional(),
})
const guideText = CONNECTOR_GUIDE_PREFACE + '\n' + REGISTRY_GUIDE
const guideDescription =
  'How the AgentLemon registry is laid out and how to choose an agent: search several ways, compare candidates, prefer the narrowest full fit, and use no agent when nothing fits.'

/**
 * A shallow copy of a JSON Schema for clients that reject deep schemas: at
 * most `limit` levels of nested objects and arrays, no oneOf, anyOf or allOf
 * (those become an unconstrained value), and no $schema key.
 */
type Json = Record<string, unknown>
export function compactSchema(schema: unknown, limit = 3, depth = 0): unknown {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema))
    return schema
  const node = schema as Json
  if (node.oneOf || node.anyOf || node.allOf)
    return node.description ? { description: node.description } : {}
  const { $schema: _drop, ...rest } = node
  void _drop
  if (rest.type === 'object' || rest.properties) {
    if (depth >= limit)
      return {
        type: 'object',
        ...(typeof rest.description === 'string' && {
          description: rest.description,
        }),
        additionalProperties: true,
      }
    return {
      ...rest,
      ...(rest.properties !== undefined && {
        properties: Object.fromEntries(
          Object.entries(rest.properties as Json).map(([key, value]) => [
            key,
            compactSchema(value, limit, depth + 1),
          ]),
        ),
      }),
    }
  }
  if (rest.type === 'array') {
    return {
      ...rest,
      items:
        depth >= limit ? {} : compactSchema(rest.items ?? {}, limit, depth + 1),
    }
  }
  return rest
}

const publicTitles: Record<string, string> = {
  search_registry: 'Search for agents',
  compare_agents: 'Compare agents',
  get_agent: 'Get an agent',
  search_skills: 'Search for skills',
  get_skill: 'Get a skill',
  get_skill_file: 'Get a skill file',
  search_councils: 'Search for councils',
  get_council: 'Get a council',
}

export function createConnectorServer(
  catalog: readonly AgentManifest[],
  resolve?: (selector: string) => Promise<AgentManifest>,
  readSkill = hostedSkillReader(),
  account?: (
    name: string,
    args: unknown,
  ) => Promise<ReturnType<typeof jsonResult>>,
  origins:
    | Readonly<Record<string, OriginApp>>
    | (() => Promise<Readonly<Record<string, OriginApp>>>) = {},
  readCouncil = hostedCouncilReader(undefined, undefined, origins),
  hint: PrivateItemHint = account ? 'get_item' : 'connector_link',
  // Gemini validates every advertised tool schema when a connector is added,
  // and rejects deep or oneOf schemas. For Gemini the list is shallow; calls
  // are still validated in full by the handlers below.
  compact = false,
  verification?: () => Promise<VerificationFile | null>,
) {
  const resolveAgent =
    resolve ?? (async (value: string) => selectAgent(catalog, value, hint))
  const server = new Server(
    { name: CONNECTOR_NAME, version: CONNECTOR_VERSION },
    {
      capabilities: { tools: {}, prompts: {}, resources: {} },
      instructions: CONNECTOR_CONDENSED_GUIDE,
    },
  )

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const tools = [
      ...discoveryTools(LOAD_TOOL),
      ...skillTools,
      ...councilTools,
      {
        name: LOAD_TOOL,
        description:
          'Fetch one agent after you have compared candidates and decided. Accepts an id or exact id@version and returns its full blueprint, schemas, and external tool requirements in one call. Nothing stays loaded afterwards. If no candidate fits the task, do not call this; tell the user and proceed without an agent. ' +
          PUBLIC_ONLY_DESCRIPTION,
        inputSchema: {
          type: 'object',
          properties: {
            agent_id: {
              type: 'string',
              description: 'An id or exact id@version from search_registry.',
            },
            version: {
              type: 'string',
              description:
                'Optional exact version. Must agree with any id@version selector.',
            },
          },
          required: ['agent_id'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
    ] as const
    if (!account) return { tools: [...tools] }
    const securitySchemes = [{ type: 'noauth' }]
    const shape = <T extends { inputSchema: unknown }>(tool: T): T =>
      compact ? { ...tool, inputSchema: compactSchema(tool.inputSchema) } : tool
    return {
      tools: [
        ...tools.map((tool) => ({
          ...shape(tool),
          title: publicTitles[tool.name],
          annotations: { ...tool.annotations, title: publicTitles[tool.name] },
          securitySchemes,
          _meta: {
            ...('_meta' in tool && typeof tool._meta === 'object'
              ? tool._meta
              : {}),
            securitySchemes,
          },
        })),
        ...accountTools.map(shape),
      ],
    }
  })

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const result = await handleCall(request)
    return verification && !('isError' in result)
      ? withVerification(request.params.name, result, verification)
      : result
  })
  async function handleCall(request: {
    params: { name: string; arguments?: unknown }
  }) {
    try {
      const { name, arguments: args = {} } = request.params
      if (account && accountToolNames.has(name))
        return await account(name, args)
      const discovery = runDiscoveryTool(catalog, name, args, LOAD_TOOL)
      if (discovery) return discovery
      const skill = await readSkill(name, args)
      if (skill) return skill
      const council = await readCouncil(name, args)
      if (council) return council
      if (name === LOAD_TOOL) {
        const { agent_id, version } = getArgs.parse(args)
        if (
          version &&
          agent_id.includes('@') &&
          !agent_id.endsWith(`@${version}`)
        )
          throw new Error('Conflicting version selectors')
        const agent = await resolveAgent(
          version && !agent_id.includes('@')
            ? `${agent_id}@${version}`
            : agent_id,
        )
        const originsMap =
          typeof origins === 'function' ? await origins() : origins
        const originApp = originsMap[`${agent.id}@${agent.version}`]
        return jsonResult({
          notice: BLUEPRINT_NOTICE,
          ...newerVersionNotice(
            'agent',
            agent.id,
            agent.version,
            catalog.find((item) => item.id === agent.id)?.version,
          ),
          agent,
          blueprint: renderBlueprint(agent),
          portability: createPortabilityBlock(agent, originApp),
        })
      }
      throw new Error(`Unknown tool: ${name}`)
    } catch (error) {
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: error instanceof Error ? error.message : String(error),
          },
        ],
      }
    }
  }

  server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: [{ name: GUIDE_NAME, description: guideDescription }],
  }))
  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    if (request.params.name !== GUIDE_NAME)
      throw new McpError(ErrorCode.InvalidParams, 'Unknown prompt')
    return {
      description: guideDescription,
      messages: [
        {
          role: 'user' as const,
          content: { type: 'text' as const, text: guideText },
        },
      ],
    }
  })

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      {
        uri: GUIDE_URI,
        name: GUIDE_NAME,
        description: guideDescription,
        mimeType: 'text/markdown',
      },
    ],
  }))
  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    if (request.params.uri !== GUIDE_URI)
      throw new McpError(ErrorCode.InvalidParams, 'Unknown resource')
    return {
      contents: [
        { uri: GUIDE_URI, mimeType: 'text/markdown', text: guideText },
      ],
    }
  })

  return server
}
