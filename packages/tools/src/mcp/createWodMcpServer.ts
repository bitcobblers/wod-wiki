import { z } from 'zod';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ActorContext, IAccessPolicy } from '@bitcobblers/wod-wiki-core';
import type { IStorage } from '@bitcobblers/wod-wiki-storage';
import type { FeedTree } from '@bitcobblers/wod-wiki-engine';
import {
  AGENT_PROMPTS,
  AGENT_RESOURCE_TEMPLATES,
  AGENT_STATIC_RESOURCES,
  DOMAIN_AGENT_TOOLS,
  readAgentResource,
  renderAgentPrompt,
  type AgentDomainContext,
} from '@bitcobblers/wod-wiki-engine/agent';
import {
  computeImpact,
  findOrphans,
  getGraphStats,
  loadGraphIndex,
  searchNodes,
  traceNode,
  type GraphLevel,
} from '../graph/graphQuery';
import { VERSION } from '../version';

export interface CreateWodMcpServerOptions {
  storage: IStorage;
  feedTree?: FeedTree;
  baseUrl?: string;
  readonly?: boolean;
  actor?: ActorContext;
  accessPolicy?: IAccessPolicy;
  onMutated?: () => Promise<void> | void;
}

/**
 * Creates a configured official `@modelcontextprotocol/sdk` `McpServer`
 * exposing all 22 WOD Wiki domain tools (or read-only Tier 0 tools when
 * `readonly: true`), `wod://*` resources, and guided workout prompts.
 */
export function createWodMcpServer(options: CreateWodMcpServerOptions): McpServer {
  const server = new McpServer(
    {
      name: 'wod-wiki',
      version: VERSION,
    },
    {
      capabilities: {
        tools: {},
        resources: {},
        prompts: {},
      },
    },
  );

  const ctx: AgentDomainContext = {
    storage: options.storage,
    feedTree: options.feedTree,
    baseUrl: options.baseUrl,
    actor: options.actor,
    accessPolicy: options.accessPolicy,
    onMutated: options.onMutated,
    // Over MCP HTTP/stdio, explicit confirm="<targetId>" inside tool arguments
    // satisfies Tier 2 confirmation; when omitted, requireAgentConfirmation throws
    // an actionable error instructing the caller to pass confirm="<targetId>".
  };

  for (const spec of DOMAIN_AGENT_TOOLS) {
    if (options.readonly && spec.tier !== 0) {
      continue;
    }

    server.registerTool(
      spec.name,
      {
        title: spec.title,
        description: spec.description,
        inputSchema: spec.inputSchema,
        annotations: spec.annotations,
      },
      async (args: unknown) => {
        try {
          const parsed = spec.inputSchema.parse(args ?? {});
          const result = await spec.execute(parsed, ctx);
          return {
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify(result, null, 2),
              },
            ],
            structuredContent: result as Record<string, unknown>,
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: message,
              },
            ],
          };
        }
      },
    );
  }

  server.registerTool(
    'wod_graph_query',
    {
      title: 'Query 8-Layer Architecture & Delivery Graph',
      description:
        'Search, trace multi-hop dependencies, compute file/route impact (including quality gates, skills, and deploy targets), check orphans, or inspect stats across the 8-layer WOD Wiki ontology spine (patterns -> workflow -> domain -> view -> qa -> architecture -> code -> delivery). Legacy ADR-0012 level aliases (idea, process, view, test, code) are accepted and normalized.',
      inputSchema: z.strictObject({
        action: z.enum(['search', 'trace', 'impact', 'orphans', 'stats']),
        query: z.string().optional().describe('Search text for action="search".'),
        nodeId: z.string().optional().describe('Root node ID for action="trace" (e.g. "domain:Note", "view:day").'),
        targets: z
          .array(z.string())
          .optional()
          .describe('Node IDs, route patterns, or repo file paths for action="impact".'),
        level: z
          .enum(['patterns', 'workflow', 'domain', 'view', 'qa', 'architecture', 'code', 'delivery', 'idea', 'process', 'test'])
          .optional(),
        levels: z
          .array(z.enum(['patterns', 'workflow', 'domain', 'view', 'qa', 'architecture', 'code', 'delivery', 'idea', 'process', 'test']))
          .optional(),
        direction: z.enum(['in', 'out', 'both']).optional(),
        hops: z.number().int().min(1).max(5).optional(),
        limit: z.number().int().min(1).max(200).optional(),
        graphPath: z.string().optional().describe('Optional explicit path to graph-index.json.'),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args: unknown) => {
      try {
        const input = args as {
          action: 'search' | 'trace' | 'impact' | 'orphans' | 'stats';
          query?: string;
          nodeId?: string;
          targets?: string[];
          level?: GraphLevel;
          levels?: GraphLevel[];
          direction?: 'in' | 'out' | 'both';
          hops?: number;
          limit?: number;
          graphPath?: string;
        };
        const { graph } = loadGraphIndex({ graphPath: input.graphPath });
        let result: unknown;
        if (input.action === 'stats') {
          result = getGraphStats(graph);
        } else if (input.action === 'orphans') {
          result = findOrphans(graph, { level: input.level });
        } else if (input.action === 'search') {
          result = searchNodes(graph, input.query ?? '', { level: input.level, limit: input.limit });
        } else if (input.action === 'trace') {
          if (!input.nodeId) throw new Error('nodeId is required when action="trace"');
          const traced = traceNode(graph, input.nodeId, {
            hops: input.hops,
            direction: input.direction,
            levels: input.levels,
          });
          if (!traced) throw new Error(`Node not found: ${input.nodeId}`);
          result = traced;
        } else {
          const targets = input.targets ?? [];
          if (targets.length === 0) throw new Error('targets is required when action="impact"');
          result = computeImpact(graph, targets, { hops: input.hops });
        }
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
          structuredContent: result as Record<string, unknown>,
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }],
        };
      }
    },
  );

  for (const resource of AGENT_STATIC_RESOURCES) {
    server.registerResource(
      resource.name,
      resource.uri,
      {
        description: resource.description,
        mimeType: resource.mimeType,
      },
      async (uri) => {
        const res = await readAgentResource(uri.toString(), ctx);
        return {
          contents: [
            {
              uri: res.uri,
              mimeType: res.mimeType,
              text: res.text,
            },
          ],
        };
      },
    );
  }

  for (const tmpl of AGENT_RESOURCE_TEMPLATES) {
    const template = new ResourceTemplate(tmpl.uriTemplate, { list: undefined });
    server.registerResource(
      tmpl.name,
      template,
      {
        description: tmpl.description,
        mimeType: tmpl.mimeType,
      },
      async (uri) => {
        const res = await readAgentResource(uri.toString(), ctx);
        return {
          contents: [
            {
              uri: res.uri,
              mimeType: res.mimeType,
              text: res.text,
            },
          ],
        };
      },
    );
  }

  for (const prompt of AGENT_PROMPTS) {
    const argsShape: Record<string, z.ZodType> = {};
    for (const arg of prompt.arguments) {
      argsShape[arg.name] = arg.required
        ? z.string().describe(arg.description)
        : z.string().optional().describe(arg.description);
    }

    server.registerPrompt(
      prompt.name,
      {
        title: prompt.title,
        description: prompt.description,
        argsSchema: argsShape,
      },
      async (args) => {
        const rendered = renderAgentPrompt(prompt.name, args as Record<string, string | undefined>);
        return {
          description: rendered.description,
          messages: rendered.messages,
        };
      },
    );
  }

  return server;
}
