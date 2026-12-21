import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import { InMemoryStorage } from '@bitcobblers/wod-wiki-storage';
import { VIEW_REGISTRY } from '../../../apps/playground/src/lib/viewRegistry';
import { cliMain } from '../src/cli/runner';
import {
  GRAPH_LAYERS,
  buildGraphIndexFromSources,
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

  it('compiles a live 8-layer fallback graph from ontology/ sources with zero dangling edges and delivery drivers', () => {
    const repoRoot = path.resolve(import.meta.dirname, '../../..');
    const { index, warnings } = buildGraphIndexFromSources(repoRoot);
    expect(warnings).toEqual([]);
    expect(index.schemaVersion).toBe('3.0');
    expect(index.layers).toEqual(GRAPH_LAYERS);

    const nodeIds = new Set(index.nodes.map((n) => n.id));
    expect(nodeIds.size).toBe(index.nodes.length);

    // Zero dangling edges across the entire compiled 8-layer graph (ADR-0016)
    const dangling = index.edges.filter((e) => !nodeIds.has(e.source) || !nodeIds.has(e.target));
    expect(dangling).toEqual([]);

    // All 8 layers populated — including code and delivery
    for (const layer of GRAPH_LAYERS) {
      expect(index.stats.byLayer?.[layer]).toBeGreaterThan(0);
      expect(index.stats.byLevel?.[layer]).toBeGreaterThan(0);
    }
    // Wire-format parity for wod-wiki/qa ontology_router.py consumers
    expect(index.levels).toEqual(GRAPH_LAYERS);
    expect(index.bridges?.length ?? 0).toBeGreaterThan(10);
    expect(index.linkContracts?.length ?? 0).toBeGreaterThan(0);
    expect(index.stats.byLevel?.idea).toBe(index.stats.byLayer?.domain);
    expect(index.stats.byLevel?.process).toBe(index.stats.byLayer?.workflow);
    expect(index.stats.byLevel?.test).toBe(index.stats.byLayer?.qa);

    // No view:view:* double prefixing; all 44 VIEW_REGISTRY views present
    const viewNodes = index.nodes.filter((n) => n.kind === 'view');
    expect(viewNodes.length).toBeGreaterThanOrEqual(44);
    expect(viewNodes.some((v) => v.id.startsWith('view:view:'))).toBe(false);
    expect(nodeIds.has('view:day')).toBe(true);

    // Tree-root serialization containers excluded from domain/architecture nodes
    expect(nodeIds.has('architecture:ArchitectureData')).toBe(false);
    expect(nodeIds.has('domain:CoreDataset')).toBe(false);

    // Every qa-seam and domain-enum has at least one edge (no isolated seams/enums)
    const degree = new Map<string, number>();
    for (const e of index.edges) {
      degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
      degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
    }
    for (const n of index.nodes) {
      if (n.kind === 'qa-seam' || n.kind === 'domain-enum' || n.kind === 'surface' || n.kind === 'adr') {
        expect(degree.get(n.id) ?? 0, `expected non-zero degree for ${n.id}`).toBeGreaterThan(0);
      }
    }

    // Impact on /day/:date returns views, journeys, quality gates, and skills
    const impact = computeImpact(index, ['/day/:date'], { hops: 4 });
    expect(impact.seeds.map((s) => s.id)).toEqual(['view:day']);
    expect(impact.impactedWorkflows.some((w) => w.id === 'workflow:daily-note-authoring')).toBe(true);
    expect(impact.recommendedTests.tier3.some((t) => t.id === 'qa:journey:JRN-02')).toBe(true);
    expect(impact.recommendedGates.some((g) => g.id === 'delivery:gate:check-test-ids')).toBe(true);
    expect(impact.recommendedSkills.some((s) => s.id === 'delivery:skill:wod-wiki-testing')).toBe(true);

    // loadGraphIndex works identically via auto-discovery
    const loaded = loadGraphIndex({ cwd: repoRoot });
    expect(loaded.graph.schemaVersion).toBe('3.0');
    expect(loaded.graph.layers).toEqual(GRAPH_LAYERS);
  });

  it('enforces 1:1 parity between ontology/data/*.yaml and live code registries (VIEW_REGISTRY, package.json, CI/skills)', () => {
    const repoRoot = path.resolve(import.meta.dirname, '../../..');

    // 1. view_bindings.yaml <-> VIEW_REGISTRY 1:1 parity
    const viewBindingsDoc = yaml.parse(
      fs.readFileSync(path.join(repoRoot, 'ontology/data/view_bindings.yaml'), 'utf8'),
    ) as {
      views: Array<{
        id: string;
        route_key: string;
        route_pattern: string;
        area: string;
        page_kind: string;
        screen_module: string;
        test_id_prefixes: string[];
        web_mcp_tools: string[];
      }>;
    };
    expect(viewBindingsDoc.views.map((v) => v.id)).toEqual(VIEW_REGISTRY.map((v) => v.id));
    for (const reg of VIEW_REGISTRY) {
      const bound = viewBindingsDoc.views.find((v) => v.id === reg.id);
      expect(bound, `missing view_bindings entry for ${reg.id}`).toBeDefined();
      expect(bound!.route_key).toBe(reg.routeKey);
      expect(bound!.route_pattern).toBe(reg.routePattern);
      expect(bound!.area).toBe(reg.area);
      expect(bound!.page_kind).toBe(reg.pageKind);
      expect(bound!.screen_module).toBe(reg.screenModule);
      expect(bound!.test_id_prefixes).toEqual([...reg.testIdPrefixes]);
      expect(bound!.web_mcp_tools).toEqual([...reg.webMcpTools]);
    }

    // 2. architecture.yaml covers every workspace package/app directory
    const archDoc = yaml.parse(
      fs.readFileSync(path.join(repoRoot, 'ontology/data/architecture.yaml'), 'utf8'),
    ) as { packages: Array<{ package_dir: string }> };
    const curatedDirs = new Set(archDoc.packages.map((p) => p.package_dir));
    for (const root of ['packages', 'apps']) {
      for (const entry of fs.readdirSync(path.join(repoRoot, root), { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        if (!fs.existsSync(path.join(repoRoot, root, entry.name, 'package.json'))) continue;
        expect(curatedDirs.has(`${root}/${entry.name}`), `missing ${root}/${entry.name} in architecture.yaml`).toBe(true);
      }
    }

    // 3. delivery.yaml workflow/skill/script paths exist on disk
    const deliveryDoc = yaml.parse(
      fs.readFileSync(path.join(repoRoot, 'ontology/data/delivery.yaml'), 'utf8'),
    ) as {
      ci_workflows: Array<{ workflow_file: string }>;
      agent_skills: Array<{ skill_path: string }>;
      quality_gates: Array<{ gate_script?: string }>;
    };
    for (const wf of deliveryDoc.ci_workflows) {
      expect(fs.existsSync(path.join(repoRoot, wf.workflow_file)), `missing workflow ${wf.workflow_file}`).toBe(true);
    }
    for (const sk of deliveryDoc.agent_skills) {
      expect(fs.existsSync(path.join(repoRoot, sk.skill_path)), `missing skill ${sk.skill_path}`).toBe(true);
    }
    for (const g of deliveryDoc.quality_gates) {
      if (g.gate_script) {
        expect(fs.existsSync(path.join(repoRoot, g.gate_script)), `missing gate script ${g.gate_script}`).toBe(true);
      }
    }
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
