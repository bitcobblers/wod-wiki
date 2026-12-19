import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export type GraphLayer =
  | 'patterns'
  | 'workflow'
  | 'domain'
  | 'view'
  | 'qa'
  | 'architecture'
  | 'code';

/**
 * Legacy ADR-0012 level aliases accepted on every API surface so existing
 * callers never break: `idea -> domain`, `process -> workflow`, `test -> qa`.
 */
export type LegacyGraphLevel = 'idea' | 'process' | 'view' | 'test' | 'code';

export type GraphLevel = GraphLayer | LegacyGraphLevel;

export const GRAPH_LAYERS: readonly GraphLayer[] = [
  'patterns',
  'workflow',
  'domain',
  'view',
  'qa',
  'architecture',
  'code',
];

export const LEGACY_LEVEL_ALIASES: Readonly<Record<LegacyGraphLevel, GraphLayer>> = {
  idea: 'domain',
  process: 'workflow',
  view: 'view',
  test: 'qa',
  code: 'code',
};

/** Normalize any layer/alias (case-insensitive) to a canonical 7-layer slug. */
export function canonicalLayer(level: string): GraphLayer {
  const l = level.trim().toLowerCase() as GraphLevel;
  if ((GRAPH_LAYERS as readonly string[]).includes(l)) return l as GraphLayer;
  const alias = LEGACY_LEVEL_ALIASES[l as LegacyGraphLevel];
  if (alias) return alias;
  throw new Error(
    `Unknown graph level '${level}'. Expected one of: ${GRAPH_LAYERS.join(', ')} (legacy aliases idea, process, view, test, code accepted).`,
  );
}

export function isLegacyLevel(level: string): level is LegacyGraphLevel {
  return level in LEGACY_LEVEL_ALIASES;
}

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
  | 'module'
  | 'pattern'
  | 'surface'
  | 'adapter';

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
  | 'exposes'
  | 'orchestratesClass'
  | 'deliveredOnSurface'
  | 'governedByDecision'
  | 'ownsDomainClass'
  | 'verifiedAtSeam'
  | 'seedNoun';

export interface GraphNode {
  id: string;
  /** Canonical 7-layer slug. Legacy serialized levels are normalized on load. */
  level: GraphLayer;
  /**
   * Legacy alias of `level` retained for schemaVersion 2.0 readers.
   * Always populated with the canonical layer on load.
   */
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

export interface GraphStats {
  totalNodes: number;
  totalEdges: number;
  /** Canonical by-layer counts (3.0). */
  byLayer?: Record<GraphLayer, number>;
  /** Legacy by-level counts (2.0). Normalized on load. */
  byLevel?: Record<string, number>;
}

export interface GraphIndex {
  schemaVersion: '3.0' | '2.0';
  generatedAt: string;
  project: string;
  sourceSha?: string;
  /**
   * Canonical ordered layers (7-layer spine under 3.0; legacy 5 levels may
   * still appear in 2.0 files and are normalized on load).
   */
  layers: readonly GraphLayer[];
  /** Cross-layer bridge contracts with navigation labels (3.0). */
  bridges?: readonly GraphBridgeDescriptor[];
  /** Generated-layer inbound link contracts (3.0). */
  link_contracts?: readonly GraphLinkContractDescriptor[];
  stats: {
    totalNodes: number;
    totalEdges: number;
    byLayer?: Record<GraphLayer, number>;
    byLevel?: Record<string, number>;
  };
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GraphBridgeDescriptor {
  predicate: string;
  source_layer: GraphLayer;
  target_layer: GraphLayer;
  forward_label: string;
  inverse_label: string;
  nav_priority?: number;
}

export interface GraphLinkContractDescriptor {
  predicate: string;
  target_layer: GraphLayer;
  forward_label?: string;
  inverse_label?: string;
  allow_historical_missing_target?: boolean;
}

export interface SearchOptions {
  level?: string;
  kind?: NodeKind;
  limit?: number;
}

export interface TraceOptions {
  hops?: number;
  direction?: 'in' | 'out' | 'both';
  levels?: readonly string[];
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
  impactedByLayer: Record<GraphLayer, GraphNode[]>;
  recommendedTests: {
    tier1: GraphNode[];
    tier2: GraphNode[];
    tier3: GraphNode[];
  };
  impactedViews: GraphNode[];
  impactedWorkflows: GraphNode[];
  impactedDomainClasses: GraphNode[];
  /** Legacy alias of impactedWorkflows (ADR-0012 callers). */
  impactedProcesses: GraphNode[];
  /** Legacy alias of impactedDomainClasses (ADR-0012 callers). */
  impactedIdeas: GraphNode[];
  edges: GraphEdge[];
}

export interface OrphanReport {
  unreferencedViews: GraphNode[];
  unlinkedDomainClasses: GraphNode[];
  unverifiedWorkflows: GraphNode[];
  unownedCode: GraphNode[];
  /** Legacy aliases (ADR-0012 callers). */
  unlinkedIdeas: GraphNode[];
  unverifiedProcesses: GraphNode[];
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

function emptyByLayer(): Record<GraphLayer, number> {
  return {
    patterns: 0,
    workflow: 0,
    domain: 0,
    view: 0,
    qa: 0,
    architecture: 0,
    code: 0,
  };
}

function emptyNodeBuckets(): Record<GraphLayer, GraphNode[]> {
  return {
    patterns: [],
    workflow: [],
    domain: [],
    view: [],
    qa: [],
    architecture: [],
    code: [],
  };
}

/** Normalize a loaded (possibly legacy 2.0) index to the canonical 7-layer spine. */
export function normalizeGraphIndex(raw: GraphIndex): GraphIndex {
  const nodes = raw.nodes.map((n) => {
    let layer: GraphLayer;
    try {
      layer = canonicalLayer(String(n.level ?? n.slice ?? 'domain'));
    } catch {
      layer = 'domain';
    }
    return { ...n, level: layer, slice: layer };
  });
  const byLayer = emptyByLayer();
  for (const n of nodes) byLayer[n.level] += 1;
  const legacyByLevel: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw.stats?.byLevel ?? {})) {
    legacyByLevel[k] = v;
    try {
      legacyByLevel[canonicalLayer(k)] = v;
    } catch {
      /* keep raw key */
    }
  }
  return {
    ...raw,
    schemaVersion: raw.schemaVersion === '2.0' ? '2.0' : '3.0',
    layers: GRAPH_LAYERS,
    nodes,
    edges: raw.edges ?? [],
    stats: {
      totalNodes: raw.stats?.totalNodes ?? nodes.length,
      totalEdges: raw.stats?.totalEdges ?? (raw.edges ?? []).length,
      byLayer,
      byLevel: Object.keys(legacyByLevel).length > 0 ? legacyByLevel : undefined,
    },
  };
}

/** Canonicalize a node's level (accepting legacy aliases) with a domain fallback. */
function nodeLayerOrFallback(n: Pick<GraphNode, 'level' | 'slice'>): GraphLayer {
  try {
    return canonicalLayer(String(n.level ?? n.slice ?? 'domain'));
  } catch {
    return 'domain';
  }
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

/**
 * Walk parent directories upward from each start dir (caller cwd first, then
 * the module's own directory) until one contains the repo's `ontology/schemas`
 * marker (wod_ontology.yaml or the schemas dir itself). Lets `loadGraphIndex`
 * work identically from the repo root or from a package cwd like
 * `packages/tools` (e.g. CI `test:package` runs).
 */
function findRepoRoot(startDirs: readonly string[]): string | null {
  const seen = new Set<string>();
  for (const start of startDirs) {
    let dir = path.resolve(start);
    for (;;) {
      if (!seen.has(dir)) {
        seen.add(dir);
        if (
          fs.existsSync(path.join(dir, 'ontology', 'schemas', 'wod_ontology.yaml')) ||
          fs.existsSync(path.join(dir, 'ontology', 'schemas'))
        ) {
          return dir;
        }
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

export function loadGraphIndex(options: LoadGraphOptions = {}): LoadedGraphIndex {
  const cwd = options.cwd ?? process.cwd();
  const explicit = options.graphPath ?? process.env.WOD_GRAPH_INDEX;
  if (explicit) {
    const abs = path.resolve(cwd, explicit);
    if (!fs.existsSync(abs)) {
      // The requested index doesn't exist (CI often guesses a path like
      // <repo>/packages/ontology/schemas). Walk upward from cwd and the module
      // dir to find the real repo root and compile from committed sources
      // instead of hard-failing.
      const repoRoot = findRepoRoot([cwd, import.meta.dirname]);
      if (repoRoot) {
        const fallback = buildGraphIndexFromOntologySources(repoRoot);
        if (fallback) return fallback;
      }
      throw new Error(
        `Graph index not found at '${abs}'. Run 'bash ontology/validate.sh' or pass a valid --graph path.`,
      );
    }
    if (fs.statSync(abs).isDirectory()) {
      // Explicit path may point at the ontology sources dir (e.g. .../ontology/schemas)
      // rather than a compiled index file; resolve a root that contains ontology/ and
      // compile from it instead of trying to read the directory as JSON.
      const sourcesRoot = fs.existsSync(path.join(abs, 'ontology'))
        ? abs
        : path.basename(abs) === 'schemas' && fs.existsSync(path.join(path.dirname(abs), 'ontology'))
          ? path.dirname(abs)
          : findRepoRoot([abs, path.dirname(abs), cwd]);
      if (sourcesRoot) {
        const fallback = buildGraphIndexFromOntologySources(sourcesRoot);
        if (fallback) return fallback;
      }
    }
    return {
      path: abs,
      graph: normalizeGraphIndex(JSON.parse(fs.readFileSync(abs, 'utf8')) as GraphIndex),
    };
  }

  const candidates = [
    path.resolve(cwd, '.cache/graph-index.json'),
    path.resolve(cwd, 'ontology/.cache/graph-index.json'),
  ];

  for (const cand of candidates) {
    if (fs.existsSync(cand)) {
      return {
        path: cand,
        graph: normalizeGraphIndex(JSON.parse(fs.readFileSync(cand, 'utf8')) as GraphIndex),
      };
    }
  }

  // Local fallback: compile the 7-layer index straight from the committed
  // LinkML sources (zero generated dumps, zero sibling checkouts).
  const sourcesRoot =
    fs.existsSync(path.resolve(cwd, 'ontology'))
      ? cwd
      : findRepoRoot([cwd, import.meta.dirname]);
  if (sourcesRoot) {
    const fallback = buildGraphIndexFromOntologySources(sourcesRoot);
    if (fallback) return fallback;
  }

  throw new Error(
    `Could not locate or build graph-index.json (checked ${candidates.join(', ')}). Pass --graph <path> or set WOD_GRAPH_INDEX.`,
  );
}

/**
 * Lightweight local fallback builder: compiles the 7-layer GraphIndex from
 * `ontology/schemas/*.yaml` (class/enum discovery with annotations),
 * `ontology/data/*.yaml` (curated wiring), and
 * `apps/playground/src/lib/viewRegistry.ts` (view layer) when no cached
 * `graph-index.json` exists. Missing inputs degrade to warnings, never hard
 * failures.
 */
export function buildGraphIndexFromSources(cwd: string = process.cwd()): {
  index: GraphIndex;
  warnings: string[];
} {
  const warnings: string[] = [];
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];

  const ontDir = path.resolve(cwd, 'ontology');
  const schemaDir = path.join(ontDir, 'schemas');
  const dataDir = path.join(ontDir, 'data');

  const schemaFiles: string[] = [];
  if (fs.existsSync(schemaDir)) {
    for (const entry of fs.readdirSync(schemaDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.yaml')) {
        schemaFiles.push(path.join(schemaDir, entry.name));
      } else if (entry.isDirectory()) {
        for (const sub of fs.readdirSync(path.join(schemaDir, entry.name))) {
          if (sub.endsWith('.yaml')) schemaFiles.push(path.join(schemaDir, entry.name, sub));
        }
      }
    }
  }

  let yamlParse: ((text: string) => Record<string, unknown>) | null = null;
  try {
    const nodeRequire = createRequire(import.meta.url);
    const yamlMod = nodeRequire('yaml') as { parse: (t: string) => Record<string, unknown> };
    yamlParse = (t: string) => yamlMod.parse(t) as Record<string, unknown>;
  } catch {
    warnings.push('yaml package unavailable; schema class discovery skipped');
  }

  const layerForSchema: Array<[RegExp, GraphLayer]> = [
    [/^patterns/, 'patterns'],
    [/^workflow/, 'workflow'],
    [/^view/, 'view'],
    [/^qa/, 'qa'],
    [/^architecture|^graph_index/, 'architecture'],
  ];

  if (yamlParse) {
    for (const file of schemaFiles) {
      let doc: Record<string, unknown> | null;
      try {
        doc = yamlParse(fs.readFileSync(file, 'utf8'));
      } catch (err) {
        warnings.push(`skipped unreadable schema ${path.relative(cwd, file)}: ${(err as Error).message}`);
        continue;
      }
      if (!doc || typeof doc !== 'object') continue;
      const base = path.basename(file);
      const layer = layerForSchema.find(([re]) => re.test(base))?.[1] ?? 'domain';
      const enums = (doc.enums ?? {}) as Record<string, Record<string, unknown>>;
      for (const [name, def] of Object.entries(enums)) {
        nodes.push({
          id: `${layer}:enum:${name}`,
          level: layer,
          slice: layer,
          kind: 'concept',
          label: name,
          summary: String(def.description ?? '').split('\n')[0] || undefined,
        });
      }
      const classes = (doc.classes ?? {}) as Record<string, Record<string, unknown>>;
      for (const [name, def] of Object.entries(classes)) {
        const annotations = (def.annotations ?? {}) as Record<string, unknown>;
        const strAnn = (key: string): string[] | undefined => {
          const v = annotations[key];
          if (typeof v === 'string') {
            try {
              const parsed: unknown = JSON.parse(v);
              if (Array.isArray(parsed)) return parsed.map(String);
            } catch {
              /* not JSON */
            }
          } else if (Array.isArray(v)) {
            return v.map(String);
          }
          return undefined;
        };
        const lower = name.toLowerCase();
        const kind: NodeKind =
          layer === 'qa'
            ? name === 'Journey' || String(def.is_a ?? '') === 'Journey'
              ? 'tier3-journey'
              : name === 'StoryTest'
                ? 'tier2-story'
                : 'tier1-suite'
            : layer === 'architecture'
              ? lower.includes('package')
                ? 'package'
                : lower.includes('surface')
                  ? 'surface'
                  : lower.includes('adapter')
                    ? 'adapter'
                    : lower.includes('decision')
                      ? 'adr'
                      : 'module'
              : 'concept';
        const meta: Record<string, string | string[]> = {};
        const ufo = annotations.ufo_stereotype;
        if (typeof ufo === 'string') meta.ufo_stereotype = ufo;
        const impl = strAnn('implemented_by');
        if (impl) meta.implemented_by = impl;
        const adrs = strAnn('governed_by_adrs');
        if (adrs) meta.governed_by_adrs = adrs;
        nodes.push({
          id: `${layer}:${name}`,
          level: layer,
          slice: layer,
          kind,
          label: name,
          summary: String(def.description ?? '').split('\n')[0] || undefined,
          meta: Object.keys(meta).length > 0 ? meta : undefined,
        });
      }
    }
  }

  if (yamlParse && fs.existsSync(dataDir)) {
    const wfFile = path.join(dataDir, 'workflows.yaml');
    if (fs.existsSync(wfFile)) {
      try {
        const doc = yamlParse(fs.readFileSync(wfFile, 'utf8')) as {
          actors?: Array<Record<string, unknown>>;
          workflows?: Array<Record<string, unknown>>;
        };
        for (const a of doc.actors ?? []) {
          nodes.push({
            id: `workflow:actor:${String(a.actor_id)}`,
            level: 'workflow',
            slice: 'workflow',
            kind: 'actor',
            label: String(a.label ?? a.actor_id),
            summary: typeof a.description === 'string' ? a.description : undefined,
          });
        }
        for (const w of doc.workflows ?? []) {
          const id = `workflow:${String(w.workflow_id)}`;
          nodes.push({
            id,
            level: 'workflow',
            slice: 'workflow',
            kind: 'workflow',
            label: String(w.workflow_id),
            meta: { area: String(w.workflow_area ?? '') },
          });
          for (const t of (w.performed_by as string[] | undefined) ?? []) {
            edges.push({ source: id, predicate: 'performedBy', target: t });
          }
          for (const t of (w.orchestrates_class as string[] | undefined) ?? []) {
            edges.push({ source: id, predicate: 'orchestratesClass', target: t });
          }
          for (const t of (w.uses_view as string[] | undefined) ?? []) {
            edges.push({ source: id, predicate: 'usesView', target: t });
          }
          for (const t of (w.delivered_on_surface as string[] | undefined) ?? []) {
            edges.push({ source: id, predicate: 'deliveredOnSurface', target: t });
          }
          for (const t of (w.verified_by_suite as string[] | undefined) ?? []) {
            edges.push({ source: id, predicate: 'verifiedBy', target: t });
          }
          for (const t of (w.governed_by_decision as string[] | undefined) ?? []) {
            edges.push({ source: id, predicate: 'governedByDecision', target: t });
          }
          for (const t of (w.enables_workflow as string[] | undefined) ?? []) {
            edges.push({ source: id, predicate: 'enables', target: t });
          }
        }
      } catch (err) {
        warnings.push(`skipped unreadable data/workflows.yaml: ${(err as Error).message}`);
      }
    }

    const archFile = path.join(dataDir, 'architecture.yaml');
    if (fs.existsSync(archFile)) {
      try {
        const doc = yamlParse(fs.readFileSync(archFile, 'utf8')) as {
          surfaces?: Array<Record<string, unknown>>;
          adapters?: Array<Record<string, unknown>>;
          packages?: Array<Record<string, unknown>>;
          decisions?: Array<Record<string, unknown>>;
        };
        for (const s of doc.surfaces ?? []) {
          nodes.push({
            id: `arch:surface:${String(s.surface_id)}`,
            level: 'architecture',
            slice: 'architecture',
            kind: 'surface',
            label: String(s.surface_label ?? s.surface_id),
            summary: typeof s.description === 'string' ? s.description : undefined,
          });
        }
        for (const a of doc.adapters ?? []) {
          nodes.push({
            id: `arch:adapter:${String(a.adapter_id)}`,
            level: 'architecture',
            slice: 'architecture',
            kind: 'adapter',
            label: String(a.adapter_label ?? a.adapter_id),
            summary: typeof a.description === 'string' ? a.description : undefined,
          });
        }
        for (const p of doc.packages ?? []) {
          const pid = `arch:package:${String(p.package_dir ?? p.package_name)}`;
          nodes.push({
            id: pid,
            level: 'architecture',
            slice: 'architecture',
            kind: 'package',
            label: String(p.package_name ?? p.package_dir),
            meta: { path: String(p.package_dir ?? '') },
          });
          for (const t of (p.owns_domain_class as string[] | undefined) ?? []) {
            edges.push({ source: pid, predicate: 'ownsDomainClass', target: t });
          }
        }
        for (const d of doc.decisions ?? []) {
          nodes.push({
            id: `arch:adr:${String(d.adr_number)}`,
            level: 'architecture',
            slice: 'architecture',
            kind: 'adr',
            label: `ADR ${String(d.adr_number)}: ${String(d.adr_title ?? '')}`,
            meta: {
              number: String(d.adr_number),
              path: String(d.adr_file ?? ''),
              status: String(d.adr_status ?? ''),
            },
          });
        }
      } catch (err) {
        warnings.push(`skipped unreadable data/architecture.yaml: ${(err as Error).message}`);
      }
    }
  }

  // --- view layer compiled from the first-class TS registry
  const viewRegistryFile = path.resolve(cwd, 'apps/playground/src/lib/viewRegistry.ts');
  if (fs.existsSync(viewRegistryFile)) {
    try {
      const src = fs.readFileSync(viewRegistryFile, 'utf8');
      const ids = [...src.matchAll(/id:\s*'([^']+)'/g)].map((m) => m[1]!);
      const labels = [...src.matchAll(/label:\s*'([^']+)'/g)].map((m) => m[1]!);
      const areas = [...src.matchAll(/area:\s*'([^']+)'/g)].map((m) => m[1]!);
      const screens = [...src.matchAll(/screenModule:\s*'([^']+)'/g)].map((m) => m[1]!);
      const routeKeys = [...src.matchAll(/routeKey:\s*'([^']+)'/g)].map((m) => m[1]!);
      ids.forEach((id, i) => {
        const meta: Record<string, string> = {};
        if (areas[i]) meta.area = areas[i]!;
        if (screens[i]) meta.screenModule = screens[i]!;
        if (routeKeys[i]) meta.routeKey = routeKeys[i]!;
        nodes.push({
          id: `view:${id}`,
          level: 'view',
          slice: 'view',
          kind: 'view',
          label: labels[i] ?? id,
          meta: Object.keys(meta).length > 0 ? meta : undefined,
        });
      });
    } catch (err) {
      warnings.push(`skipped viewRegistry.ts: ${(err as Error).message}`);
    }
  } else {
    warnings.push('apps/playground/src/lib/viewRegistry.ts not found; view layer omitted');
  }

  const byLayer = emptyByLayer();
  for (const n of nodes) byLayer[n.level] += 1;

  const index: GraphIndex = {
    schemaVersion: '3.0',
    generatedAt: new Date().toISOString(),
    project: 'wod-wiki',
    layers: GRAPH_LAYERS,
    stats: { totalNodes: nodes.length, totalEdges: edges.length, byLayer },
    nodes,
    edges,
  };
  return { index, warnings };
}

function buildGraphIndexFromOntologySources(cwd: string): LoadedGraphIndex | null {
  const ontDir = path.resolve(cwd, 'ontology');
  if (!fs.existsSync(ontDir)) return null;
  const { index, warnings } = buildGraphIndexFromSources(cwd);
  for (const w of warnings) {
    if (!process.env.WOD_GRAPH_QUIET) console.warn(`[wod graph] ${w}`);
  }
  return { path: path.join(ontDir, 'schemas'), graph: index };
}

export function searchNodes(graph: GraphIndex, query: string, opts: SearchOptions = {}): GraphNode[] {
  const q = query.trim().toLowerCase();
  const limit = Math.max(1, Math.min(opts.limit ?? 25, 200));
  const layerFilter = opts.level ? canonicalLayer(opts.level) : null;

  const matches = graph.nodes.filter((n) => {
    if (layerFilter && n.level !== layerFilter) return false;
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
  const levelFilter =
    opts.levels && opts.levels.length > 0
      ? new Set(opts.levels.map((l) => canonicalLayer(String(l))))
      : null;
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
      if (n.kind === 'view' && (n.meta?.routePattern === t || n.id === `view:${t}` || n.meta?.routeKey === t)) {
        seedMap.set(n.id, n);
      } else if (n.kind === 'package' && typeof n.meta?.path === 'string' && t.startsWith(`${n.meta.path}/`)) {
        seedMap.set(n.id, n);
      } else if (
        n.kind === 'tier3-journey' &&
        (n.meta?.journeyId === t ||
          n.meta?.specMd === t ||
          n.meta?.playwrightSpec === t ||
          n.meta?.spec_file === t ||
          n.meta?.suite_path === t ||
          n.meta?.path === t)
      ) {
        seedMap.set(n.id, n);
      } else if (n.kind === 'tier2-story' && n.meta?.path === t) {
        seedMap.set(n.id, n);
      } else if (n.kind === 'adr' && (n.meta?.path === t || `adr:${String(n.meta?.number ?? '')}` === t)) {
        seedMap.set(n.id, n);
      } else if (n.kind === 'module' && typeof n.meta?.path === 'string' && n.meta.path === t) {
        seedMap.set(n.id, n);
      } else if (n.kind === 'surface' && n.id === `arch:surface:${t}`) {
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

  const impactedByLayer = emptyNodeBuckets();

  for (const n of impactedMap.values()) {
    // Legacy 2.0 graphs may still carry alias levels (idea/process/test);
    // canonicalize before indexing so a bucket always exists.
    const layer = nodeLayerOrFallback(n);
    impactedByLayer[layer].push(n);
  }
  for (const layer of GRAPH_LAYERS) {
    impactedByLayer[layer].sort((a, b) => a.id.localeCompare(b.id));
  }

  const tests = [...impactedByLayer.qa];
  const workflows = [...impactedByLayer.workflow];
  const domain = [...impactedByLayer.domain];
  return {
    seeds,
    impactedByLayer,
    recommendedTests: {
      tier1: tests.filter((t) => t.kind === 'tier1-suite'),
      tier2: tests.filter((t) => t.kind === 'tier2-story'),
      tier3: tests.filter((t) => t.kind === 'tier3-journey'),
    },
    impactedViews: impactedByLayer.view,
    impactedWorkflows: workflows.filter((p) => p.kind === 'workflow'),
    impactedDomainClasses: domain,
    // Backward-compatible ADR-0012 aliases:
    impactedProcesses: workflows.filter((p) => p.kind === 'workflow'),
    impactedIdeas: domain,
    edges: Array.from(edgeMap.values()),
  };
}

export function findOrphans(graph: GraphIndex, opts: { level?: string } = {}): OrphanReport {
  const adj = buildAdjacency(graph);
  const layerFilter = opts.level ? canonicalLayer(opts.level) : null;
  const check = (layer: GraphLayer) => !layerFilter || layerFilter === layer;

  const unreferencedViews: GraphNode[] = [];
  const unlinkedDomainClasses: GraphNode[] = [];
  const unverifiedWorkflows: GraphNode[] = [];
  const unownedCode: GraphNode[] = [];

  for (const n of graph.nodes) {
    const inc = adj.inc.get(n.id) ?? [];
    const out = adj.out.get(n.id) ?? [];

    if (check('view') && n.kind === 'view') {
      const hasCaller = inc.some((e) => e.predicate === 'usesView' || e.predicate === 'verifiesView');
      if (!hasCaller) unreferencedViews.push(n);
    }
    if (check('domain') && n.kind === 'concept') {
      const hasCode = out.some(
        (e) => e.predicate === 'implementedBy' || e.predicate === 'ownsDomainClass',
      );
      if (!hasCode) unlinkedDomainClasses.push(n);
    }
    if (check('workflow') && n.kind === 'workflow') {
      const hasTest = out.some((e) => e.predicate === 'verifiedBy');
      if (!hasTest) unverifiedWorkflows.push(n);
    }
    if (check('code') && n.kind === 'module') {
      const hasOwner = inc.some((e) => e.predicate === 'implementedBy');
      if (!hasOwner) unownedCode.push(n);
    }
  }

  return {
    unreferencedViews,
    unlinkedDomainClasses,
    unverifiedWorkflows,
    unownedCode,
    unlinkedIdeas: unlinkedDomainClasses,
    unverifiedProcesses: unverifiedWorkflows,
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
  const byLayer = graph.stats.byLayer ?? emptyByLayer();
  return {
    schemaVersion: graph.schemaVersion,
    project: graph.project,
    sourceSha: graph.sourceSha,
    layers: graph.layers,
    totalNodes: graph.stats.totalNodes,
    totalEdges: graph.stats.totalEdges,
    byLayer,
    /** Legacy alias of byLayer for ADR-0012 callers. */
    byLevel: graph.stats.byLevel ?? (byLayer as unknown as Record<string, number>),
    byKind,
    byPredicate,
  };
}
