import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { InMemoryStorage } from '@bitcobblers/wod-wiki-storage';
import { cliMain } from '../src/cli/runner';
import {
  GRAPH_LAYERS,
  canonicalLayer,
  computeImpact,
  findOrphans,
  getGraphStats,
  loadGraphIndex,
  normalizeGraphIndex,
  searchNodes,
  traceNode,
  type GraphIndex,
} from '../src/graph/graphQuery';
import { createWodMcpServer } from '../src/mcp/createWodMcpServer';

/** Legacy ADR-0012 2.0 sample: five levels with idea/process/test aliases. */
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

describe('7-layer spine normalization & legacy aliases', () => {
  it('normalizes legacy 2.0 levels to canonical layers on load', () => {
    const normalized = normalizeGraphIndex(SAMPLE_GRAPH);
    expect(normalized.schemaVersion).toBe('2.0');
    expect(normalized.layers).toEqual(GRAPH_LAYERS);
    expect(normalized.nodes.map((n) => n.level)).toEqual([
      'domain',
      'workflow',
      'workflow',
      'view',
      'qa',
      'qa',
      'code',
    ]);
    expect(normalized.stats.byLayer?.domain).toBe(1);
    expect(normalized.stats.byLayer?.qa).toBe(2);
  });

  it('maps legacy aliases: idea -> domain, process -> workflow, test -> qa', () => {
    expect(canonicalLayer('idea')).toBe('domain');
    expect(canonicalLayer('process')).toBe('workflow');
    expect(canonicalLayer('test')).toBe('qa');
    expect(canonicalLayer('view')).toBe('view');
    expect(canonicalLayer('code')).toBe('code');
    expect(canonicalLayer('patterns')).toBe('patterns');
    expect(canonicalLayer('architecture')).toBe('architecture');
    expect(() => canonicalLayer('bogus')).toThrow(/Unknown graph level/);
  });

  it('search accepts legacy level filters against a 3.0 graph', () => {
    const { index } = buildSevenLayerSample();
    expect(searchNodes(index, 'note', { level: 'idea' }).map((n) => n.id)).toEqual(['domain:Note']);
    expect(searchNodes(index, 'daily', { level: 'process' }).map((n) => n.id)).toEqual(['workflow:daily-note-authoring']);
    expect(searchNodes(index, 'JRN-02', { level: 'test' }).map((n) => n.id)).toEqual(['qa:journey:JRN-02']);
    expect(searchNodes(index, 'session', { level: 'domain' }).map((n) => n.id)).toEqual(['domain:SessionRecord', 'domain:SessionRun']);
    expect(searchNodes(index, 'GraphIndex', { level: 'architecture' }).map((n) => n.id)).toEqual([
      'architecture:GraphIndex',
    ]);
  });

  it('traces across all seven layers of a 3.0 graph with mixed legacy filters', () => {
    const { index } = buildSevenLayerSample();
    const traced = traceNode(index, 'domain:SessionRun', { hops: 6 });
    expect(traced).not.toBeNull();
    expect(new Set(traced!.nodes.map((n) => n.level))).toEqual(
      new Set(['patterns', 'workflow', 'domain', 'view', 'qa', 'architecture', 'code']),
    );
    const filtered = traceNode(index, 'domain:SessionRun', { hops: 6, levels: ['idea', 'test'] });
    expect(filtered!.nodes.every((n) => n.level === 'domain' || n.level === 'qa')).toBe(true);
  });
});

/** A 3.0 sample exercising the 7-layer LinkML spine. */
function buildSevenLayerSample(): { index: GraphIndex } {
  const nodes: GraphIndex['nodes'] = [
    {
      id: 'patterns:RecordVsOccurrencePattern',
      level: 'patterns',
      slice: 'patterns',
      kind: 'concept',
      label: 'Record vs Occurrence Pattern',
    },
    { id: 'workflow:actor:athlete', level: 'workflow', slice: 'workflow', kind: 'actor', label: 'Athlete' },
    {
      id: 'workflow:daily-note-authoring',
      level: 'workflow',
      slice: 'workflow',
      kind: 'workflow',
      label: 'daily-note-authoring',
    },
    {
      id: 'domain:Note',
      level: 'domain',
      slice: 'domain',
      kind: 'concept',
      label: 'Note',
      summary: 'Owning document',
    },
    {
      id: 'domain:SessionRecord',
      level: 'domain',
      slice: 'domain',
      kind: 'concept',
      label: 'SessionRecord',
    },
    {
      id: 'domain:SessionRun',
      level: 'domain',
      slice: 'domain',
      kind: 'concept',
      label: 'SessionRun',
    },
    {
      id: 'view:view:day',
      level: 'view',
      slice: 'view',
      kind: 'view',
      label: 'Journal Day View',
      meta: { routePattern: '/day/:date', screenModule: 'apps/playground/app/pages/JournalDatePage.tsx' },
    },
    {
      id: 'qa:journey:JRN-02',
      level: 'qa',
      slice: 'qa',
      kind: 'tier3-journey',
      label: 'JRN-02: Daily Note Authoring',
      meta: { journeyId: 'JRN-02' },
    },
    {
      id: 'qa:suite:storage-conformance',
      level: 'qa',
      slice: 'qa',
      kind: 'tier1-suite',
      label: 'Storage Conformance Suite',
    },
    {
      id: 'arch:package:storage',
      level: 'architecture',
      slice: 'architecture',
      kind: 'package',
      label: '@bitcobblers/wod-wiki-storage',
      meta: { path: 'packages/storage' },
    },
    {
      id: 'architecture:GraphIndex',
      level: 'architecture',
      slice: 'architecture',
      kind: 'module',
      label: 'GraphIndex (wire schema v3.0)',
    },
    {
      id: 'code:mod:packages/storage/src/index.ts',
      level: 'code',
      slice: 'code',
      kind: 'module',
      label: 'storage index',
      meta: { path: 'packages/storage/src/index.ts' },
    },
  ];
  const edges: GraphIndex['edges'] = [
    { source: 'patterns:RecordVsOccurrencePattern', predicate: 'governs', target: 'domain:SessionRecord' },
    { source: 'workflow:daily-note-authoring', predicate: 'performedBy', target: 'workflow:actor:athlete' },
    { source: 'workflow:daily-note-authoring', predicate: 'usesIdea', target: 'domain:Note' },
    { source: 'workflow:daily-note-authoring', predicate: 'usesView', target: 'view:view:day' },
    { source: 'workflow:daily-note-authoring', predicate: 'verifiedBy', target: 'qa:journey:JRN-02' },
    { source: 'workflow:daily-note-authoring', predicate: 'deliveredOnSurface', target: 'arch:surface:playground-spa' },
    { source: 'domain:SessionRun', predicate: 'implementedBy', target: 'code:mod:packages/storage/src/index.ts' },
    { source: 'workflow:daily-note-authoring', predicate: 'usesIdea', target: 'domain:SessionRun' },
    { source: 'qa:suite:storage-conformance', predicate: 'verifiesIdea', target: 'domain:SessionRun' },
    { source: 'arch:package:storage', predicate: 'ownsDomainClass', target: 'domain:SessionRun' },
    { source: 'arch:package:storage', predicate: 'exposes', target: 'code:mod:packages/storage/src/index.ts' },
    { source: 'qa:journey:JRN-02', predicate: 'verifiesView', target: 'view:view:day' },
    { source: 'qa:suite:storage-conformance', predicate: 'coversCode', target: 'arch:package:storage' },
    { source: 'arch:package:storage', predicate: 'ownsDomainClass', target: 'domain:SessionRecord' },
  ];
  const byLayer = {
    patterns: 1,
    workflow: 2,
    domain: 3,
    view: 1,
    qa: 2,
    architecture: 2,
    code: 1,
  } as Record<string, number>;
  return {
    index: {
      schemaVersion: '3.0',
      generatedAt: '2026-12-18T00:00:00.000Z',
      project: 'wod-wiki',
      layers: GRAPH_LAYERS,
      stats: {
        totalNodes: nodes.length,
        totalEdges: edges.length,
        byLayer: byLayer as GraphIndex['stats'] extends { byLayer?: infer T } ? T : never,
      },
      nodes,
      edges,
    },
  };
}

describe('7-layer Graph Query + CLI & MCP Adapters', () => {
  it('supports search, multi-hop trace, impact, orphans, and stats (legacy 2.0 input)', () => {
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
    expect(orphans.unlinkedIdeas).toEqual(orphans.unlinkedDomainClasses);
    expect(orphans.unverifiedProcesses).toEqual(orphans.unverifiedWorkflows);
    expect(getGraphStats(SAMPLE_GRAPH).totalNodes).toBe(7);
  });

  it('supports impact with legacy aliases and bridges on a 3.0 graph', () => {
    const { index } = buildSevenLayerSample();

    const impact = computeImpact(index, ['view:view:day'], { hops: 4 });
    expect(impact.impactedWorkflows.map((w) => w.id)).toEqual(['workflow:daily-note-authoring']);
    expect(impact.impactedProcesses.map((w) => w.id)).toEqual(['workflow:daily-note-authoring']);
    expect(impact.recommendedTests.tier3.map((t) => t.id)).toEqual(['qa:journey:JRN-02']);

    const impactBySurface = computeImpact(index, ['playground-spa'], { hops: 1 });
    expect(impactBySurface.seeds).toEqual([]);

    const orphans = findOrphans(index);
    expect(orphans.unverifiedWorkflows).toEqual([]);
    const stats = getGraphStats(index);
    expect(stats.schemaVersion).toBe('3.0');
    expect(stats.byLayer?.patterns).toBe(1);
    expect(stats.byLevel?.patterns).toBe(1);
  });

  it('compiles a live fallback graph from ontology/ sources without a cached index', () => {
    const repoRoot = path.resolve(import.meta.dirname, '../..');
    const loaded = loadGraphIndex({ cwd: repoRoot });
    expect(loaded.graph.schemaVersion).toBe('3.0');
    expect(loaded.graph.layers).toEqual(GRAPH_LAYERS);
    const layersPresent = new Set(loaded.graph.nodes.map((n) => n.level));
    expect(layersPresent.has('domain')).toBe(true);
    expect(layersPresent.has('view')).toBe(true);
    expect(layersPresent.has('workflow')).toBe(true);
    expect(layersPresent.has('architecture')).toBe(true);
    const viewNodes = loaded.graph.nodes.filter((n) => n.kind === 'view');
    expect(viewNodes.length).toBeGreaterThanOrEqual(30);
  });

  it(
    'serves `wod graph <stats|trace|impact|orphans> --json` via CLI adapter (2.0 file)',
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
    'serves `wod graph stats --json` via CLI adapter with --graph pointing at repo ontology sources dir',
    async () => {
      const repoRoot = path.resolve(import.meta.dirname, '../..');
      const stdout: string[] = [];
      const stderr: string[] = [];
      const code = await cliMain(['graph', 'stats', '--graph', path.join(repoRoot, 'ontology', 'schemas')], {
        stdout: (s) => stdout.push(s),
        stderr: (s) => stderr.push(s),
      });
      expect(stderr).toEqual([]);
      expect(code).toBe(0);
      const parsed = JSON.parse(stdout.join('')) as {
        schemaVersion: string;
        byLayer: Record<string, number>;
      };
      expect(parsed.schemaVersion).toBe('3.0');
      expect(Object.keys(parsed.byLayer).sort()).toEqual([...GRAPH_LAYERS].sort());
    },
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
