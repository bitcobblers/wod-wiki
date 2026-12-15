import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export type GraphLevel = 'idea' | 'process' | 'view' | 'test' | 'code';

export type NodeKind =
  | 'concept'
  | 'adr'
  | 'workflow'
  | 'actor'
  | 'view'
  | 'tier1-suite'
  | 'tier2-story'
  | 'tier3-journey'
  | 'package'
  | 'subpath'
  | 'module';

export type EdgePredicate =
  | 'governs'
  | 'implementedBy'
  | 'performedBy'
  | 'enables'
  | 'usesIdea'
  | 'usesView'
  | 'verifiedBy'
  | 'verifiesView'
  | 'verifiesIdea'
  | 'coversCode'
  | 'dependsOn'
  | 'exposes';

export interface GraphNode {
  id: string;
  level: GraphLevel;
  slice: GraphLevel;
  kind: NodeKind;
  label: string;
  summary?: string;
  meta?: Record<string, string | number | boolean | string[]>;
}

export interface GraphEdge {
  source: string;
  predicate: EdgePredicate;
  target: string;
}

export interface GraphIndex {
  schemaVersion: '2.0';
  generatedAt: string;
  project: string;
  sourceSha?: string;
  levels: readonly GraphLevel[];
  stats: {
    totalNodes: number;
    totalEdges: number;
    byLevel: Record<GraphLevel, number>;
  };
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface SearchOptions {
  level?: GraphLevel;
  kind?: NodeKind;
  limit?: number;
}

export interface TraceOptions {
  hops?: number;
  direction?: 'in' | 'out' | 'both';
  levels?: readonly GraphLevel[];
  maxNodes?: number;
}

export interface TraceResult {
  root: GraphNode;
  nodes: GraphNode[];
  edges: GraphEdge[];
  depths: Record<string, number>;
}

export interface ImpactResult {
  seeds: GraphNode[];
  impactedByLevel: Record<GraphLevel, GraphNode[]>;
  recommendedTests: {
    tier1: GraphNode[];
    tier2: GraphNode[];
    tier3: GraphNode[];
  };
  impactedViews: GraphNode[];
  impactedProcesses: GraphNode[];
  impactedIdeas: GraphNode[];
  edges: GraphEdge[];
}

export interface OrphanReport {
  unreferencedViews: GraphNode[];
  unlinkedIdeas: GraphNode[];
  unverifiedProcesses: GraphNode[];
  unownedCode: GraphNode[];
}

export interface LoadGraphOptions {
  graphPath?: string;
  cwd?: string;
  autoBuild?: boolean;
}

export interface LoadedGraphIndex {
  path: string;
  graph: GraphIndex;
}

function buildAdjacency(graph: GraphIndex) {
  const byId = new Map<string, GraphNode>();
  const out = new Map<string, GraphEdge[]>();
  const inc = new Map<string, GraphEdge[]>();

  for (const n of graph.nodes) {
    byId.set(n.id, n);
  }
  for (const e of graph.edges) {
    const outList = out.get(e.source) ?? [];
    outList.push(e);
    out.set(e.source, outList);

    const inList = inc.get(e.target) ?? [];
    inList.push(e);
    inc.set(e.target, inList);
  }
  return { byId, out, inc };
}

function nodeSearchText(n: GraphNode): string {
  const metaParts = n.meta
    ? Object.entries(n.meta).map(([k, v]) => `${k}:${Array.isArray(v) ? v.join(',') : String(v)}`)
    : [];
  return `${n.id} ${n.label} ${n.summary ?? ''} ${metaParts.join(' ')}`.toLowerCase();
}

export function loadGraphIndex(options: LoadGraphOptions = {}): LoadedGraphIndex {
  const cwd = options.cwd ?? process.cwd();
  const explicit = options.graphPath ?? process.env.WOD_GRAPH_INDEX;
  if (explicit) {
    const abs = path.resolve(cwd, explicit);
    if (!fs.existsSync(abs)) {
      throw new Error(`Graph index not found at '${abs}'. Run 'bun run --cwd ../wod-wiki-ontology graph:build' or check --graph.`);
    }
    return {
      path: abs,
      graph: JSON.parse(fs.readFileSync(abs, 'utf8')) as GraphIndex,
    };
  }

  const ontDir = process.env.WOD_ONTOLOGY_DIR
    ? path.resolve(cwd, process.env.WOD_ONTOLOGY_DIR)
    : path.resolve(cwd, '../wod-wiki-ontology');

  const candidates = [
    path.join(ontDir, '.cache/graph-index.json'),
    path.join(ontDir, '.cache/pages/graph-index.json'),
    path.join(cwd, '.cache/graph-index.json'),
  ];

  for (const cand of candidates) {
    if (fs.existsSync(cand)) {
      return {
        path: cand,
        graph: JSON.parse(fs.readFileSync(cand, 'utf8')) as GraphIndex,
      };
    }
  }

  const ontCli = path.join(ontDir, 'src/cli.ts');
  if (options.autoBuild !== false && fs.existsSync(ontCli)) {
    const outPath = path.join(ontDir, '.cache/graph-index.json');
    execFileSync('bun', ['run', '--cwd', ontDir, 'graph:build', '--', '--dev-repo', cwd, '--out', outPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (fs.existsSync(outPath)) {
      return {
        path: outPath,
        graph: JSON.parse(fs.readFileSync(outPath, 'utf8')) as GraphIndex,
      };
    }
  }

  throw new Error(
    `Could not locate graph-index.json (checked ${candidates.join(', ')}). Pass --graph <path> or set WOD_GRAPH_INDEX.`,
  );
}

export function searchNodes(graph: GraphIndex, query: string, opts: SearchOptions = {}): GraphNode[] {
  const q = query.trim().toLowerCase();
  const limit = Math.max(1, Math.min(opts.limit ?? 25, 200));

  const matches = graph.nodes.filter((n) => {
    if (opts.level && n.level !== opts.level) return false;
    if (opts.kind && n.kind !== opts.kind) return false;
    if (!q) return true;
    return nodeSearchText(n).includes(q);
  });

  matches.sort((a, b) => {
    const aExact = a.id.toLowerCase() === q || a.label.toLowerCase() === q ? 0 : 1;
    const bExact = b.id.toLowerCase() === q || b.label.toLowerCase() === q ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    return a.id.localeCompare(b.id);
  });

  return matches.slice(0, limit);
}

export function traceNode(graph: GraphIndex, nodeId: string, opts: TraceOptions = {}): TraceResult | null {
  const adj = buildAdjacency(graph);
  const root = adj.byId.get(nodeId);
  if (!root) return null;

  const hops = Math.max(1, Math.min(opts.hops ?? 3, 5));
  const direction = opts.direction ?? 'both';
  const levelFilter = opts.levels && opts.levels.length > 0 ? new Set(opts.levels) : null;
  const maxNodes = Math.max(1, opts.maxNodes ?? 200);

  const depths: Record<string, number> = { [root.id]: 0 };
  const visited = new Set<string>([root.id]);
  const collectedEdges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();

  let frontier: string[] = [root.id];

  for (let depth = 1; depth <= hops; depth++) {
    const nextFrontier: string[] = [];
    for (const currentId of frontier) {
      const candidates: Array<{ edge: GraphEdge; neighborId: string }> = [];
      if (direction === 'out' || direction === 'both') {
        for (const e of adj.out.get(currentId) ?? []) {
          candidates.push({ edge: e, neighborId: e.target });
        }
      }
      if (direction === 'in' || direction === 'both') {
        for (const e of adj.inc.get(currentId) ?? []) {
          candidates.push({ edge: e, neighborId: e.source });
        }
      }

      for (const { edge, neighborId } of candidates) {
        const neighbor = adj.byId.get(neighborId);
        if (!neighbor) continue;
        if (levelFilter && !levelFilter.has(neighbor.level)) continue;

        const eKey = `${edge.source}|${edge.predicate}|${edge.target}`;
        if (!edgeKeys.has(eKey)) {
          edgeKeys.add(eKey);
          collectedEdges.push(edge);
        }

        if (!visited.has(neighborId) && visited.size < maxNodes) {
          visited.add(neighborId);
          depths[neighborId] = depth;
          nextFrontier.push(neighborId);
        }
      }
    }
    frontier = nextFrontier;
    if (frontier.length === 0) break;
  }

  const nodes = Array.from(visited)
    .map((id) => adj.byId.get(id)!)
    .filter(Boolean);

  return { root, nodes, edges: collectedEdges, depths };
}

function resolveImpactSeeds(graph: GraphIndex, targets: readonly string[]): GraphNode[] {
  const adj = buildAdjacency(graph);
  const seedMap = new Map<string, GraphNode>();

  for (const rawTarget of targets) {
    const t = rawTarget.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!t) continue;

    const exact = adj.byId.get(t);
    if (exact) {
      seedMap.set(exact.id, exact);
      continue;
    }

    const modNode = adj.byId.get(`code:mod:${t}`);
    if (modNode) {
      seedMap.set(modNode.id, modNode);
    }

    for (const n of graph.nodes) {
      if (n.kind === 'view' && n.meta?.routePattern === t) {
        seedMap.set(n.id, n);
      } else if (n.kind === 'package' && typeof n.meta?.path === 'string' && t.startsWith(`${n.meta.path}/`)) {
        seedMap.set(n.id, n);
      } else if (n.kind === 'tier3-journey' && (n.meta?.journeyId === t || n.meta?.specMd === t || n.meta?.playwrightSpec === t)) {
        seedMap.set(n.id, n);
      } else if (n.kind === 'tier2-story' && n.meta?.path === t) {
        seedMap.set(n.id, n);
      } else if (n.kind === 'adr' && (n.meta?.path === t || `adr:${String(n.meta?.number ?? '')}` === t)) {
        seedMap.set(n.id, n);
      } else if (n.kind === 'module' && typeof n.meta?.path === 'string' && n.meta.path === t) {
        seedMap.set(n.id, n);
      }
    }
  }

  return Array.from(seedMap.values());
}

export function computeImpact(
  graph: GraphIndex,
  targets: readonly string[],
  opts: { hops?: number } = {},
): ImpactResult {
  const seeds = resolveImpactSeeds(graph, targets);
  const hops = Math.max(1, Math.min(opts.hops ?? 4, 5));

  const impactedMap = new Map<string, GraphNode>();
  const edgeMap = new Map<string, GraphEdge>();

  for (const seed of seeds) {
    const traced = traceNode(graph, seed.id, { hops, direction: 'both', maxNodes: 250 });
    if (!traced) continue;
    for (const n of traced.nodes) {
      impactedMap.set(n.id, n);
    }
    for (const e of traced.edges) {
      edgeMap.set(`${e.source}|${e.predicate}|${e.target}`, e);
    }
  }

  const impactedByLevel: Record<GraphLevel, GraphNode[]> = {
    idea: [],
    process: [],
    view: [],
    test: [],
    code: [],
  };

  for (const n of impactedMap.values()) {
    impactedByLevel[n.level].push(n);
  }
  for (const lvl of Object.keys(impactedByLevel) as GraphLevel[]) {
    impactedByLevel[lvl].sort((a, b) => a.id.localeCompare(b.id));
  }

  const tests = impactedByLevel.test;
  return {
    seeds,
    impactedByLevel,
    recommendedTests: {
      tier1: tests.filter((t) => t.kind === 'tier1-suite'),
      tier2: tests.filter((t) => t.kind === 'tier2-story'),
      tier3: tests.filter((t) => t.kind === 'tier3-journey'),
    },
    impactedViews: impactedByLevel.view,
    impactedProcesses: impactedByLevel.process.filter((p) => p.kind === 'workflow'),
    impactedIdeas: impactedByLevel.idea,
    edges: Array.from(edgeMap.values()),
  };
}

export function findOrphans(graph: GraphIndex, opts: { level?: GraphLevel } = {}): OrphanReport {
  const adj = buildAdjacency(graph);
  const check = (lvl: GraphLevel) => !opts.level || opts.level === lvl;

  const unreferencedViews: GraphNode[] = [];
  const unlinkedIdeas: GraphNode[] = [];
  const unverifiedProcesses: GraphNode[] = [];
  const unownedCode: GraphNode[] = [];

  for (const n of graph.nodes) {
    const inc = adj.inc.get(n.id) ?? [];
    const out = adj.out.get(n.id) ?? [];

    if (check('view') && n.kind === 'view') {
      const hasCaller = inc.some((e) => e.predicate === 'usesView' || e.predicate === 'verifiesView');
      if (!hasCaller) unreferencedViews.push(n);
    }
    if (check('idea') && n.kind === 'concept') {
      const hasCode = out.some((e) => e.predicate === 'implementedBy');
      if (!hasCode) unlinkedIdeas.push(n);
    }
    if (check('process') && n.kind === 'workflow') {
      const hasTest = out.some((e) => e.predicate === 'verifiedBy');
      if (!hasTest) unverifiedProcesses.push(n);
    }
    if (check('code') && n.kind === 'module') {
      const hasOwner = inc.some((e) => e.predicate === 'implementedBy');
      if (!hasOwner) unownedCode.push(n);
    }
  }

  return {
    unreferencedViews,
    unlinkedIdeas,
    unverifiedProcesses,
    unownedCode,
  };
}

export function getGraphStats(graph: GraphIndex) {
  const byKind: Record<string, number> = {};
  for (const n of graph.nodes) {
    byKind[n.kind] = (byKind[n.kind] ?? 0) + 1;
  }
  const byPredicate: Partial<Record<EdgePredicate, number>> = {};
  for (const e of graph.edges) {
    byPredicate[e.predicate] = (byPredicate[e.predicate] ?? 0) + 1;
  }
  return {
    schemaVersion: graph.schemaVersion,
    project: graph.project,
    sourceSha: graph.sourceSha,
    totalNodes: graph.stats.totalNodes,
    totalEdges: graph.stats.totalEdges,
    byLevel: graph.stats.byLevel,
    byKind,
    byPredicate,
  };
}
