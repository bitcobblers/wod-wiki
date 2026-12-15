import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { InMemoryStorage } from '@bitcobblers/wod-wiki-storage';
import { cliMain } from '../src/cli/runner';
import { computeImpact, findOrphans, getGraphStats, searchNodes, traceNode, type GraphIndex } from '../src/graph/graphQuery';
import { createWodMcpServer } from '../src/mcp/createWodMcpServer';

const SAMPLE_GRAPH: GraphIndex = {
  schemaVersion: '2.0',
  generatedAt: '2026-12-15T00:00:00.000Z',
  project: 'wod-wiki',
  sourceSha: 'testsha',
  levels: ['idea', 'process', 'view', 'test', 'code'],
  stats: {
    totalNodes: 7,
    totalEdges: 8,
    byLevel: { idea: 1, process: 2, view: 1, test: 2, code: 1 },
  },
  nodes: [
    { id: 'idea:note', level: 'idea', slice: 'idea', kind: 'concept', label: 'Note', summary: 'Owning document' },
    { id: 'actor:athlete', level: 'process', slice: 'process', kind: 'actor', label: 'Athlete' },
    { id: 'process:daily-note', level: 'process', slice: 'process', kind: 'workflow', label: 'Daily Note Authoring' },
    {
      id: 'view:day',
      level: 'view',
      slice: 'view',
      kind: 'view',
      label: 'Journal Day View',
      meta: { routePattern: '/day/:date', screenModule: 'apps/playground/app/pages/JournalDatePage.tsx' },
    },
    {
      id: 'test:journey:JRN-02',
      level: 'test',
      slice: 'test',
      kind: 'tier3-journey',
      label: 'JRN-02: Daily Note Authoring',
      meta: { journeyId: 'JRN-02' },
    },
    {
      id: 'test:tier1:packages/core',
      level: 'test',
      slice: 'test',
      kind: 'tier1-suite',
      label: 'Core Unit Suite',
    },
    {
      id: 'code:pkg:packages/core',
      level: 'code',
      slice: 'code',
      kind: 'package',
      label: '@bitcobblers/wod-wiki-core',
      meta: { path: 'packages/core' },
    },
  ],
  edges: [
    { source: 'idea:note', predicate: 'implementedBy', target: 'code:pkg:packages/core' },
    { source: 'process:daily-note', predicate: 'performedBy', target: 'actor:athlete' },
    { source: 'process:daily-note', predicate: 'usesIdea', target: 'idea:note' },
    { source: 'process:daily-note', predicate: 'usesView', target: 'view:day' },
    { source: 'process:daily-note', predicate: 'verifiedBy', target: 'test:journey:JRN-02' },
    { source: 'test:journey:JRN-02', predicate: 'verifiesView', target: 'view:day' },
    { source: 'test:journey:JRN-02', predicate: 'coversCode', target: 'code:pkg:packages/core' },
    { source: 'test:tier1:packages/core', predicate: 'coversCode', target: 'code:pkg:packages/core' },
  ],
};

function withTempGraph(fn: (graphFile: string) => Promise<void> | void) {
  return async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wod-graph-test-'));
    const file = path.join(dir, 'graph-index.json');
    fs.writeFileSync(file, JSON.stringify(SAMPLE_GRAPH), 'utf8');
    try {
      await fn(file);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

describe('5-level Graph Query + CLI & MCP Adapters', () => {
  it('supports search, multi-hop trace, impact, orphans, and stats', () => {
    expect(searchNodes(SAMPLE_GRAPH, 'day', { level: 'view' }).map((n) => n.id)).toEqual(['view:day']);

    const traced = traceNode(SAMPLE_GRAPH, 'idea:note', { hops: 4 });
    expect(traced).not.toBeNull();
    expect(new Set(traced!.nodes.map((n) => n.level)).size).toBe(5);

    const impact = computeImpact(SAMPLE_GRAPH, ['packages/core/src/types/storage.ts'], { hops: 4 });
    expect(impact.impactedViews.map((v) => v.id)).toEqual(['view:day']);
    expect(impact.recommendedTests.tier3.map((t) => t.id)).toEqual(['test:journey:JRN-02']);
    expect(impact.recommendedTests.tier1.map((t) => t.id)).toEqual(['test:tier1:packages/core']);

    const orphans = findOrphans(SAMPLE_GRAPH);
    expect(orphans.unreferencedViews).toEqual([]);
    expect(getGraphStats(SAMPLE_GRAPH).totalNodes).toBe(7);
  });

  it(
    'serves `wod graph <stats|trace|impact|orphans> --json` via CLI adapter',
    withTempGraph(async (graphFile) => {
      const stdout: string[] = [];
      const stderr: string[] = [];
      const code = await cliMain(['graph', 'impact', '/day/:date', '--graph', graphFile, '--json'], {
        stdout: (s) => stdout.push(s),
        stderr: (s) => stderr.push(s),
      });
      expect(stderr).toEqual([]);
      expect(code).toBe(0);
      const parsed = JSON.parse(stdout.join('')) as { impactedViews: Array<{ id: string }> };
      expect(parsed.impactedViews.map((v) => v.id)).toEqual(['view:day']);
    }),
  );

  it(
    'exposes read-only wod_graph_query tool on createWodMcpServer (including readonly mode)',
    withTempGraph(async (graphFile) => {
      const server = createWodMcpServer({
        storage: new InMemoryStorage(),
        readonly: true,
      });
      // Registered tools live on the underlying McpServer tool registry
      const registered = (server as unknown as { _registeredTools: Record<string, { handler: (args: unknown) => Promise<{ isError?: boolean; content: Array<{ text: string }> }> }> })._registeredTools;
      expect(registered.wod_graph_query).toBeDefined();

      const res = await registered.wod_graph_query.handler({
        action: 'trace',
        nodeId: 'idea:note',
        hops: 4,
        graphPath: graphFile,
      });
      expect(res.isError).toBeUndefined();
      const body = JSON.parse(res.content[0].text) as { nodes: Array<{ id: string }> };
      expect(body.nodes.some((n) => n.id === 'view:day')).toBe(true);
    }),
  );
});
