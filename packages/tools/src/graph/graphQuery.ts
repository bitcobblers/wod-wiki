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
  | 'code'
  | 'delivery';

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
  'delivery',
];

export const LEGACY_LEVEL_ALIASES: Readonly<Record<LegacyGraphLevel, GraphLayer>> = {
  idea: 'domain',
  process: 'workflow',
  view: 'view',
  test: 'qa',
  code: 'code',
};

/** Normalize any layer/alias (case-insensitive) to a canonical 8-layer slug. */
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
  | 'domain-enum'
  | 'adr'
  | 'workflow'
  | 'actor'
  | 'view'
  | 'qa-seam'
  | 'tier1-suite'
  | 'tier2-story'
  | 'tier3-journey'
  | 'tier3-scenario'
  | 'package'
  | 'subpath'
  | 'module'
  | 'testid'
  | 'tool'
  | 'pattern'
  | 'stereotype'
  | 'surface'
  | 'adapter'
  | 'ci-workflow'
  | 'ci-job'
  | 'quality-gate'
  | 'artifact'
  | 'deploy-target'
  | 'promotion-gate'
  | 'agent-skill'
  | 'migration';

export type EdgePredicate =
  | 'governs'
  | 'implementedBy'
  | 'performedBy'
  | 'enables'
  | 'usesIdea'
  | 'usesView'
  | 'usesDomainClass'
  | 'usesTestId'
  | 'mountsTool'
  | 'renders'
  | 'verifiedBy'
  | 'verifiesView'
  | 'verifiesIdea'
  | 'verifiesClass'
  | 'hasScenario'
  | 'coversCode'
  | 'dependsOn'
  | 'exposes'
  | 'orchestratesClass'
  | 'deliveredOnSurface'
  | 'governedByDecision'
  | 'ownsDomainClass'
  | 'verifiedAtSeam'
  | 'consumesBoundary'
  | 'mountsAdapter'
  | 'implementedInPackage'
  | 'shapesDomainClass'
  | 'stereotypes'
  | 'usedByClass'
  | 'seedNoun'
  | 'callsWorkflow'
  | 'inWorkflow'
  | 'dependsOnJob'
  | 'executesGate'
  | 'runsSeam'
  | 'producesArtifact'
  | 'deploysTo'
  | 'enforcesSeam'
  | 'guardsPackage'
  | 'builtFromPackage'
  | 'hostsSurface'
  | 'promotesFrom'
  | 'promotesTo'
  | 'requiresGate'
  | 'requiresSeam'
  | 'enforcedByGate'
  | 'migratesClass'
  | 'belongsToPackage';

export interface GraphNode {
  id: string;
  /** Canonical 8-layer slug. Legacy serialized levels are normalized on load. */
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
   * Canonical ordered layers (8-layer spine under 3.0; legacy 5/7 levels may
   * still appear in older files and are normalized on load).
   */
  layers: readonly GraphLayer[];
  /** Mirror of `layers` retained for `wod-wiki/qa` ontology_router.py & legacy readers. */
  levels?: readonly string[];
  /** Cross-layer bridge contracts with navigation labels (3.0). */
  bridges?: readonly GraphBridgeDescriptor[];
  /** Generated-layer inbound link contracts (3.0). */
  link_contracts?: readonly GraphLinkContractDescriptor[];
  /** CamelCase mirror of `link_contracts` for existing portal/router consumers. */
  linkContracts?: readonly GraphLinkContractDescriptor[];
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
  /** Impacted Layer 8 Dev/QA/Delivery drivers (ADR-0016). */
  recommendedGates: GraphNode[];
  recommendedSkills: GraphNode[];
  impactedTargets: GraphNode[];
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
    delivery: 0,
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
    delivery: [],
  };
}

/** Normalize a loaded (possibly legacy 2.0) index to the canonical 8-layer spine. */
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

  // Local fallback: compile the 8-layer index straight from committed LinkML
  // sources and live workspace registries (zero generated dumps).
  const sourcesRoot = fs.existsSync(path.resolve(cwd, 'ontology'))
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

function normalizeViewId(rawId: string): string {
  return rawId.startsWith('view:') ? rawId : `view:${rawId}`;
}

function normalizeSubpathId(pkgName: string, exportKey: string): string {
  const clean = exportKey === '.' ? '.' : exportKey.replace(/^\.\//, '');
  return `code:subpath:${pkgName}/${clean}`;
}

function parseBracketList(raw: string | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim().replace(/^\[/, '').replace(/\]$/, '');
  if (!trimmed) return [];
  return trimmed
    .split(',')
    .map((part) => part.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

function walkFiles(dir: string, predicate: (filePath: string) => boolean, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, out);
    } else if (predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Canonical local compiler (ADR-0013 / ADR-0016): compiles the 8-layer
 * `GraphIndex` with zero dangling edges straight from `ontology/schemas/**`,
 * `ontology/data/*.yaml`, `apps/playground/src/lib/viewRegistry.ts`,
 * `packages|apps/*\/package.json`, and `e2e/specs/**\/*.md`.
 */
export function buildGraphIndexFromSources(cwd: string = process.cwd()): {
  index: GraphIndex;
  warnings: string[];
} {
  const warnings: string[] = [];
  const nodeMap = new Map<string, GraphNode>();
  const pendingEdges: GraphEdge[] = [];
  const classUriToNodeId = new Map<string, string>();
  const classNameToNodeId = new Map<string, string>();
  const enumNameToNodeId = new Map<string, string>();
  const pkgNameToNodeId = new Map<string, string>();
  const routePatternToViewId = new Map<string, string>();

  const addNode = (node: GraphNode) => {
    if (!nodeMap.has(node.id)) {
      nodeMap.set(node.id, node);
    }
  };
  const queueEdge = (source: string, predicate: EdgePredicate, target: string) => {
    pendingEdges.push({ source, predicate, target });
  };

  const ontDir = path.resolve(cwd, 'ontology');
  const schemaDir = path.join(ontDir, 'schemas');
  const dataDir = path.join(ontDir, 'data');

  const schemaFiles = walkFiles(schemaDir, (f) => f.endsWith('.yaml')).sort();

  let yamlParse: ((text: string) => Record<string, unknown>) | null = null;
  try {
    const nodeRequire = createRequire(import.meta.url);
    const yamlMod = nodeRequire('yaml') as { parse: (t: string) => Record<string, unknown> };
    yamlParse = (t: string) => yamlMod.parse(t) as Record<string, unknown>;
  } catch {
    warnings.push('yaml package unavailable; schema class discovery skipped');
  }

  const layerForSchemaFile = (base: string): GraphLayer => {
    if (/^patterns/.test(base)) return 'patterns';
    if (/^workflow/.test(base)) return 'workflow';
    if (/^view/.test(base)) return 'view';
    if (/^qa/.test(base)) return 'qa';
    if (/^delivery/.test(base)) return 'delivery';
    if (/^architecture|^graph_index/.test(base)) return 'architecture';
    return 'domain';
  };

  const resolveSubsetLayer = (def: Record<string, unknown>, fallback: GraphLayer): GraphLayer => {
    const subsets = def.in_subset;
    if (Array.isArray(subsets) && subsets.length > 0 && typeof subsets[0] === 'string') {
      try {
        return canonicalLayer(subsets[0]);
      } catch {
        /* fallback */
      }
    }
    return fallback;
  };

  // --- Stage 1: LinkML schema classes, enums, UFO stereotypes, and QA seams
  const deferredClassAttrRanges: Array<{ classNodeId: string; rangeName: string }> = [];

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
      const fileFallbackLayer = layerForSchemaFile(base);
      const defaultPrefix = typeof doc.default_prefix === 'string' ? doc.default_prefix : '';

      const enums = (doc.enums ?? {}) as Record<string, Record<string, unknown>>;
      for (const [name, def] of Object.entries(enums)) {
        const layer = resolveSubsetLayer(def, fileFallbackLayer);
        const enumNodeId = `${layer}:enum:${name}`;
        addNode({
          id: enumNodeId,
          level: layer,
          slice: layer,
          kind: layer === 'domain' ? 'domain-enum' : 'concept',
          label: name,
          summary: String(def.description ?? '').split('\n')[0] || undefined,
        });
        enumNameToNodeId.set(name, enumNodeId);

        const pvs = (def.permissible_values ?? {}) as Record<string, Record<string, unknown>>;
        if (name === 'UfoStereotypeEnum') {
          for (const [pvName, pvDef] of Object.entries(pvs)) {
            addNode({
              id: `patterns:stereotype:${pvName}`,
              level: 'patterns',
              slice: 'patterns',
              kind: 'stereotype',
              label: pvName,
              summary: String(pvDef?.description ?? '').split('\n')[0] || undefined,
            });
          }
        }
        if (name === 'QaSeamEnum') {
          for (const [pvName, pvDef] of Object.entries(pvs)) {
            addNode({
              id: `qa:seam:${pvName}`,
              level: 'qa',
              slice: 'qa',
              kind: 'qa-seam',
              label: pvName,
              summary: String(pvDef?.description ?? '').split('\n')[0] || undefined,
            });
          }
        }
      }

      const classes = (doc.classes ?? {}) as Record<string, Record<string, unknown>>;
      for (const [name, def] of Object.entries(classes)) {
        // Exclude LinkML YAML document envelopes (tree_root: true) so
        // serialization wrappers (*Dataset, *Data) never pollute graph nodes.
        if (def.tree_root === true) continue;

        const layer = resolveSubsetLayer(def, fileFallbackLayer);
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
          layer === 'patterns'
            ? 'pattern'
            : layer === 'qa'
              ? name === 'Journey' || String(def.is_a ?? '') === 'Journey'
                ? 'tier3-journey'
                : name === 'QaScenario'
                  ? 'tier3-scenario'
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
                : layer === 'code'
                  ? lower.includes('testid')
                    ? 'testid'
                    : lower.includes('tool')
                      ? 'tool'
                      : 'module'
                  : layer === 'delivery'
                    ? lower.includes('workflow')
                      ? 'ci-workflow'
                      : lower.includes('job')
                        ? 'ci-job'
                        : lower.includes('gate') && !lower.includes('promotion')
                          ? 'quality-gate'
                          : lower.includes('promotion')
                            ? 'promotion-gate'
                            : lower.includes('artifact')
                              ? 'artifact'
                              : lower.includes('target')
                                ? 'deploy-target'
                                : lower.includes('skill')
                                  ? 'agent-skill'
                                  : 'migration'
                    : 'concept';

        const meta: Record<string, string | string[]> = {};
        const ufo = annotations.ufo_stereotype;
        if (typeof ufo === 'string') meta.ufo_stereotype = ufo;
        const impl = strAnn('implemented_by');
        if (impl) meta.implemented_by = impl;
        const adrs = strAnn('governed_by_adrs');
        if (adrs) meta.governed_by_adrs = adrs;

        const nodeId = `${layer}:${name}`;
        addNode({
          id: nodeId,
          level: layer,
          slice: layer,
          kind,
          label: name,
          summary: String(def.description ?? '').split('\n')[0] || undefined,
          meta: Object.keys(meta).length > 0 ? meta : undefined,
        });

        classNameToNodeId.set(name, nodeId);
        if (typeof def.class_uri === 'string') {
          classUriToNodeId.set(def.class_uri, nodeId);
        }
        if (defaultPrefix) {
          classUriToNodeId.set(`${defaultPrefix}:${name}`, nodeId);
        }
        classUriToNodeId.set(nodeId, nodeId);

        if (typeof ufo === 'string') {
          queueEdge(`patterns:stereotype:${ufo}`, 'stereotypes', nodeId);
        }

        const attrs = (def.attributes ?? {}) as Record<string, Record<string, unknown>>;
        for (const attrDef of Object.values(attrs)) {
          if (attrDef && typeof attrDef.range === 'string') {
            deferredClassAttrRanges.push({ classNodeId: nodeId, rangeName: attrDef.range });
          }
        }
      }
    }
  }

  for (const { classNodeId, rangeName } of deferredClassAttrRanges) {
    const enumId = enumNameToNodeId.get(rangeName);
    if (enumId) {
      queueEdge(enumId, 'usedByClass', classNodeId);
    }
  }

  // --- Stage 2: Live workspace packages & apps (`package.json` exports & deps)
  for (const root of ['packages', 'apps']) {
    const rootDir = path.join(cwd, root);
    if (!fs.existsSync(rootDir)) continue;
    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pkgJsonPath = path.join(rootDir, entry.name, 'package.json');
      if (!fs.existsSync(pkgJsonPath)) continue;
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')) as {
          name?: string;
          description?: string;
          exports?: Record<string, unknown>;
          dependencies?: Record<string, string>;
          peerDependencies?: Record<string, string>;
        };
        const pkgDir = `${root}/${entry.name}`;
        const pkgName = pkg.name ?? pkgDir;
        const pid = `arch:package:${pkgDir}`;
        pkgNameToNodeId.set(pkgName, pid);
        pkgNameToNodeId.set(`arch:package:${entry.name}`, pid);
        pkgNameToNodeId.set(pid, pid);

        addNode({
          id: pid,
          level: 'architecture',
          slice: 'architecture',
          kind: 'package',
          label: pkgName,
          summary: pkg.description,
          meta: { path: pkgDir },
        });

        const exportKeys = pkg.exports ? Object.keys(pkg.exports) : [];
        for (const expKey of exportKeys) {
          const sid = normalizeSubpathId(pkgName, expKey);
          addNode({
            id: sid,
            level: 'code',
            slice: 'code',
            kind: 'subpath',
            label: expKey === '.' ? pkgName : `${pkgName}/${expKey.replace(/^\.\//, '')}`,
            summary: `Exported subpath ${expKey} of ${pkgName}`,
            meta: { package: pkgName, exportSubpath: expKey, path: pkgDir },
          });
          queueEdge(pid, 'exposes', sid);
        }

        const wsDeps = Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.peerDependencies ?? {}) }).filter((d) =>
          d.startsWith('@bitcobblers/'),
        );
        for (const dep of wsDeps) {
          queueEdge(pid, 'dependsOn', dep);
        }
      } catch (err) {
        warnings.push(`skipped unreadable ${path.relative(cwd, pkgJsonPath)}: ${(err as Error).message}`);
      }
    }
  }

  // --- Stage 3: Curated architecture.yaml (surfaces, adapters, package ownership, ADRs)
  if (yamlParse && fs.existsSync(dataDir)) {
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
          const sid = `arch:surface:${String(s.surface_id)}`;
          addNode({
            id: sid,
            level: 'architecture',
            slice: 'architecture',
            kind: 'surface',
            label: String(s.surface_label ?? s.surface_id),
            summary: typeof s.description === 'string' ? s.description : undefined,
          });
          for (const b of (s.consumes_boundary as string[] | undefined) ?? []) {
            queueEdge(sid, 'consumesBoundary', b);
          }
          for (const a of (s.mounts_adapter as string[] | undefined) ?? []) {
            queueEdge(sid, 'mountsAdapter', a);
          }
        }
        for (const a of doc.adapters ?? []) {
          const aid = `arch:adapter:${String(a.adapter_id)}`;
          addNode({
            id: aid,
            level: 'architecture',
            slice: 'architecture',
            kind: 'adapter',
            label: String(a.adapter_label ?? a.adapter_id),
            summary: typeof a.description === 'string' ? a.description : undefined,
          });
          if (typeof a.implemented_in_package === 'string') {
            queueEdge(aid, 'implementedInPackage', a.implemented_in_package);
          }
        }
        for (const p of doc.packages ?? []) {
          const pkgDir = String(p.package_dir ?? p.package_name);
          const pid = `arch:package:${pkgDir}`;
          addNode({
            id: pid,
            level: 'architecture',
            slice: 'architecture',
            kind: 'package',
            label: String(p.package_name ?? pkgDir),
            meta: { path: pkgDir },
          });
          for (const t of (p.owns_domain_class as string[] | undefined) ?? []) {
            queueEdge(pid, 'ownsDomainClass', t);
          }
          for (const t of (p.verified_at_seam as string[] | undefined) ?? []) {
            queueEdge(pid, 'verifiedAtSeam', t);
          }
          for (const t of (p.governed_by_adr as string[] | undefined) ?? []) {
            queueEdge(pid, 'governedByDecision', t);
          }
          for (const t of (p.depends_on_package as string[] | undefined) ?? []) {
            queueEdge(pid, 'dependsOn', t);
          }
        }
        for (const d of doc.decisions ?? []) {
          const adrId = `arch:adr:${String(d.adr_number)}`;
          addNode({
            id: adrId,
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
          for (const t of (d.shapes_domain_class as string[] | undefined) ?? []) {
            queueEdge(adrId, 'shapesDomainClass', t);
          }
        }
      } catch (err) {
        warnings.push(`skipped unreadable data/architecture.yaml: ${(err as Error).message}`);
      }
    }
  }

  // --- Stage 4: View layer from curated view_bindings.yaml (synced 1:1 with VIEW_REGISTRY)
  const viewBindingsFile = path.join(dataDir, 'view_bindings.yaml');
  let loadedViewsFromBindings = false;
  if (yamlParse && fs.existsSync(viewBindingsFile)) {
    try {
      const doc = yamlParse(fs.readFileSync(viewBindingsFile, 'utf8')) as {
        views?: Array<Record<string, unknown>>;
      };
      for (const v of doc.views ?? []) {
        const vid = normalizeViewId(String(v.id ?? v.route_key));
        const routePattern = typeof v.route_pattern === 'string' ? v.route_pattern : undefined;
        const screenModule = typeof v.screen_module === 'string' ? v.screen_module : undefined;
        const meta: Record<string, string | string[]> = {};
        if (typeof v.area === 'string') meta.area = v.area;
        if (typeof v.route_key === 'string') meta.routeKey = v.route_key;
        if (routePattern) {
          meta.routePattern = routePattern;
          routePatternToViewId.set(routePattern, vid);
        }
        if (typeof v.page_kind === 'string') meta.pageKind = v.page_kind;
        if (screenModule) meta.screenModule = screenModule;

        addNode({
          id: vid,
          level: 'view',
          slice: 'view',
          kind: 'view',
          label: String(v.label ?? vid),
          meta,
        });

        if (screenModule) {
          const modId = `code:mod:${screenModule}`;
          addNode({
            id: modId,
            level: 'code',
            slice: 'code',
            kind: 'module',
            label: path.basename(screenModule),
            summary: screenModule,
            meta: { path: screenModule },
          });
          queueEdge(vid, 'renders', modId);
          for (const [pkgKey, pkgId] of pkgNameToNodeId.entries()) {
            const pkgPath = pkgId.replace(/^arch:package:/, '');
            if (pkgKey === pkgId && screenModule.startsWith(`${pkgPath}/`)) {
              queueEdge(modId, 'belongsToPackage', pkgId);
              break;
            }
          }
        }
        for (const prefix of (v.test_id_prefixes as string[] | undefined) ?? []) {
          const tid = `code:testid:${prefix}`;
          addNode({
            id: tid,
            level: 'code',
            slice: 'code',
            kind: 'testid',
            label: prefix,
            summary: `UI TEST_IDS prefix ${prefix}`,
          });
          queueEdge(vid, 'usesTestId', tid);
        }
        for (const tool of (v.web_mcp_tools as string[] | undefined) ?? []) {
          const toolId = `code:tool:${tool}`;
          addNode({
            id: toolId,
            level: 'code',
            slice: 'code',
            kind: 'tool',
            label: tool,
            summary: `WebMCP / Domain agent tool ${tool}`,
          });
          queueEdge(vid, 'mountsTool', toolId);
        }
        for (const cls of (v.uses_domain_class as string[] | undefined) ?? []) {
          queueEdge(vid, 'usesDomainClass', cls);
        }
      }
      loadedViewsFromBindings = true;
    } catch (err) {
      warnings.push(`skipped unreadable data/view_bindings.yaml: ${(err as Error).message}`);
    }
  }

  // Fallback to viewRegistry.ts if view_bindings.yaml is missing
  if (!loadedViewsFromBindings) {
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
          const vid = normalizeViewId(id);
          const meta: Record<string, string> = {};
          if (areas[i]) meta.area = areas[i]!;
          if (screens[i]) meta.screenModule = screens[i]!;
          if (routeKeys[i]) meta.routeKey = routeKeys[i]!;
          addNode({
            id: vid,
            level: 'view',
            slice: 'view',
            kind: 'view',
            label: labels[i] ?? vid,
            meta: Object.keys(meta).length > 0 ? meta : undefined,
          });
        });
      } catch (err) {
        warnings.push(`skipped viewRegistry.ts: ${(err as Error).message}`);
      }
    } else {
      warnings.push('apps/playground/src/lib/viewRegistry.ts not found; view layer omitted');
    }
  }

  // --- Stage 5: Live E2E Markdown specs (`e2e/specs/**/*.md`) -> Journeys & ADR-0014 Scenarios
  const e2eSpecsDir = path.join(cwd, 'e2e', 'specs');
  const specFiles = walkFiles(e2eSpecsDir, (f) => f.endsWith('.md') && path.basename(f) !== 'README.md').sort();
  for (const specAbs of specFiles) {
    try {
      const relSpec = path.relative(cwd, specAbs).replace(/\\/g, '/');
      const txt = fs.readFileSync(specAbs, 'utf8');
      const fmMatch = txt.match(/^---\n([\s\S]*?)\n---/);
      const fm = fmMatch?.[1] ?? '';
      const h1Match = txt.match(/^#\s+([A-Z]+-\d+)\s*[—–-]?\s*(.*)$/m);
      const journeyId = fm.match(/journey_id:\s*([A-Z]+-\d+)/)?.[1] ?? h1Match?.[1];
      if (!journeyId) continue;

      const jNodeId = `qa:journey:${journeyId}`;
      const domain = fm.match(/domain:\s*([^\n]+)/)?.[1]?.trim();
      const specFile = fm.match(/specFile:\s*([^\n]+)/)?.[1]?.trim();
      const priority = fm.match(/priority:\s*([^\n]+)/)?.[1]?.trim();
      const routes = parseBracketList(fm.match(/routes:\s*(\[[^\]]*\])/)?.[1]);
      const title = h1Match?.[2]?.trim() || path.basename(relSpec, '.md');

      addNode({
        id: jNodeId,
        level: 'qa',
        slice: 'qa',
        kind: 'tier3-journey',
        label: `${journeyId}: ${title}`,
        summary: relSpec,
        meta: {
          journeyId,
          specMd: relSpec,
          ...(specFile ? { playwrightSpec: specFile } : {}),
          ...(domain ? { domain } : {}),
          ...(priority ? { priority } : {}),
        },
      });
      queueEdge(jNodeId, 'verifiedAtSeam', 'qa:seam:T3-journey');

      for (const route of routes) {
        const vid = routePatternToViewId.get(route);
        if (vid) queueEdge(jNodeId, 'verifiesView', vid);
      }
      if (specFile) {
        const pwModId = `code:mod:${specFile}`;
        addNode({
          id: pwModId,
          level: 'code',
          slice: 'code',
          kind: 'module',
          label: path.basename(specFile),
          summary: specFile,
          meta: { path: specFile },
        });
        queueEdge(jNodeId, 'coversCode', pwModId);
      }

      // Parse ADR-0014 canonical scenarios: `### JRN-02.01 — Title`
      const scenarioRe = /^###\s+([A-Z]+-\d+\.\d{2})\s*[—–-]\s*(.+)$/gm;
      let scMatch: RegExpExecArray | null;
      while ((scMatch = scenarioRe.exec(txt)) !== null) {
        const scenarioId = scMatch[1]!;
        const scenarioTitle = scMatch[2]!.trim();
        const scNodeId = `qa:scenario:${scenarioId}`;
        addNode({
          id: scNodeId,
          level: 'qa',
          slice: 'qa',
          kind: 'tier3-scenario',
          label: `${scenarioId}: ${scenarioTitle}`,
          meta: { scenarioId, journeyId, specMd: relSpec },
        });
        queueEdge(jNodeId, 'hasScenario', scNodeId);
      }
    } catch (err) {
      warnings.push(`skipped unreadable E2E spec ${path.relative(cwd, specAbs)}: ${(err as Error).message}`);
    }
  }

  // --- Stage 6: Curated workflows.yaml
  if (yamlParse && fs.existsSync(dataDir)) {
    const wfFile = path.join(dataDir, 'workflows.yaml');
    if (fs.existsSync(wfFile)) {
      try {
        const doc = yamlParse(fs.readFileSync(wfFile, 'utf8')) as {
          actors?: Array<Record<string, unknown>>;
          workflows?: Array<Record<string, unknown>>;
        };
        for (const a of doc.actors ?? []) {
          addNode({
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
          addNode({
            id,
            level: 'workflow',
            slice: 'workflow',
            kind: 'workflow',
            label: String(w.workflow_id),
            meta: { area: String(w.workflow_area ?? '') },
          });
          for (const t of (w.performed_by as string[] | undefined) ?? []) {
            queueEdge(id, 'performedBy', t);
          }
          for (const t of (w.orchestrates_class as string[] | undefined) ?? []) {
            queueEdge(id, 'orchestratesClass', t);
          }
          for (const t of (w.uses_view as string[] | undefined) ?? []) {
            queueEdge(id, 'usesView', t);
          }
          for (const t of (w.delivered_on_surface as string[] | undefined) ?? []) {
            queueEdge(id, 'deliveredOnSurface', t);
          }
          for (const t of (w.verified_by_suite as string[] | undefined) ?? []) {
            queueEdge(id, 'verifiedBy', t);
          }
          for (const t of (w.governed_by_decision as string[] | undefined) ?? []) {
            queueEdge(id, 'governedByDecision', t);
          }
          for (const t of (w.enables_workflow as string[] | undefined) ?? []) {
            queueEdge(id, 'enables', t);
          }
        }
      } catch (err) {
        warnings.push(`skipped unreadable data/workflows.yaml: ${(err as Error).message}`);
      }
    }
  }

  // --- Stage 7: Layer 8 Dev, QA & Delivery control plane (`ontology/data/delivery.yaml`)
  if (yamlParse && fs.existsSync(dataDir)) {
    const deliveryFile = path.join(dataDir, 'delivery.yaml');
    if (fs.existsSync(deliveryFile)) {
      try {
        const doc = yamlParse(fs.readFileSync(deliveryFile, 'utf8')) as {
          ci_workflows?: Array<Record<string, unknown>>;
          ci_jobs?: Array<Record<string, unknown>>;
          quality_gates?: Array<Record<string, unknown>>;
          artifacts?: Array<Record<string, unknown>>;
          deployment_targets?: Array<Record<string, unknown>>;
          promotion_gates?: Array<Record<string, unknown>>;
          agent_skills?: Array<Record<string, unknown>>;
          schema_migrations?: Array<Record<string, unknown>>;
        };

        for (const wf of doc.ci_workflows ?? []) {
          const id = `delivery:ci-workflow:${String(wf.workflow_id)}`;
          addNode({
            id,
            level: 'delivery',
            slice: 'delivery',
            kind: 'ci-workflow',
            label: String(wf.label ?? wf.workflow_id),
            summary: typeof wf.workflow_file === 'string' ? wf.workflow_file : undefined,
            meta: {
              path: String(wf.workflow_file ?? ''),
              triggers: ((wf.triggers as string[] | undefined) ?? []).map(String),
            },
          });
          for (const t of (wf.calls_workflow as string[] | undefined) ?? []) {
            queueEdge(id, 'callsWorkflow', t);
          }
        }

        for (const job of doc.ci_jobs ?? []) {
          const id = `delivery:ci-job:${String(job.job_id)}`;
          addNode({
            id,
            level: 'delivery',
            slice: 'delivery',
            kind: 'ci-job',
            label: String(job.label ?? job.job_id),
          });
          if (typeof job.in_workflow === 'string') queueEdge(id, 'inWorkflow', job.in_workflow);
          for (const t of (job.depends_on_job as string[] | undefined) ?? []) queueEdge(id, 'dependsOnJob', t);
          for (const t of (job.executes_gate as string[] | undefined) ?? []) queueEdge(id, 'executesGate', t);
          for (const t of (job.runs_seam as string[] | undefined) ?? []) queueEdge(id, 'runsSeam', t);
          for (const t of (job.produces_artifact as string[] | undefined) ?? []) queueEdge(id, 'producesArtifact', t);
          for (const t of (job.deploys_to as string[] | undefined) ?? []) queueEdge(id, 'deploysTo', t);
        }

        for (const gate of doc.quality_gates ?? []) {
          const id = `delivery:gate:${String(gate.gate_id)}`;
          addNode({
            id,
            level: 'delivery',
            slice: 'delivery',
            kind: 'quality-gate',
            label: String(gate.label ?? gate.gate_id),
            summary: typeof gate.gate_command === 'string' ? gate.gate_command : undefined,
            meta: {
              command: String(gate.gate_command ?? ''),
              blockingMode: String(gate.blocking_mode ?? 'blocking'),
              ...(typeof gate.gate_script === 'string' ? { script: gate.gate_script, path: gate.gate_script } : {}),
            },
          });
          for (const t of (gate.enforces_seam as string[] | undefined) ?? []) queueEdge(id, 'enforcesSeam', t);
          for (const t of (gate.guards_package as string[] | undefined) ?? []) queueEdge(id, 'guardsPackage', t);
        }

        for (const art of doc.artifacts ?? []) {
          const id = `delivery:artifact:${String(art.artifact_id)}`;
          addNode({
            id,
            level: 'delivery',
            slice: 'delivery',
            kind: 'artifact',
            label: String(art.label ?? art.artifact_id),
            meta: { artifactKind: String(art.artifact_kind ?? '') },
          });
          for (const t of (art.built_from_package as string[] | undefined) ?? []) queueEdge(id, 'builtFromPackage', t);
          for (const t of (art.deployed_to as string[] | undefined) ?? []) queueEdge(id, 'deploysTo', t);
        }

        for (const tgt of doc.deployment_targets ?? []) {
          const id = `delivery:target:${String(tgt.target_id)}`;
          addNode({
            id,
            level: 'delivery',
            slice: 'delivery',
            kind: 'deploy-target',
            label: String(tgt.label ?? tgt.target_id),
            summary: typeof tgt.base_url === 'string' ? tgt.base_url : undefined,
            meta: {
              environmentKind: String(tgt.environment_kind ?? ''),
              ...(typeof tgt.base_url === 'string' ? { baseUrl: tgt.base_url } : {}),
            },
          });
          for (const t of (tgt.hosts_surface as string[] | undefined) ?? []) queueEdge(id, 'hostsSurface', t);
        }

        for (const pg of doc.promotion_gates ?? []) {
          const id = `delivery:promotion:${String(pg.promotion_id)}`;
          addNode({
            id,
            level: 'delivery',
            slice: 'delivery',
            kind: 'promotion-gate',
            label: String(pg.label ?? pg.promotion_id),
          });
          if (typeof pg.from_target === 'string') queueEdge(id, 'promotesFrom', pg.from_target);
          if (typeof pg.to_target === 'string') queueEdge(id, 'promotesTo', pg.to_target);
          for (const t of (pg.requires_gate as string[] | undefined) ?? []) queueEdge(id, 'requiresGate', t);
          for (const t of (pg.requires_seam as string[] | undefined) ?? []) queueEdge(id, 'requiresSeam', t);
        }

        for (const sk of doc.agent_skills ?? []) {
          const id = `delivery:skill:${String(sk.skill_id)}`;
          addNode({
            id,
            level: 'delivery',
            slice: 'delivery',
            kind: 'agent-skill',
            label: String(sk.label ?? sk.skill_id),
            summary: typeof sk.skill_path === 'string' ? sk.skill_path : undefined,
            meta: {
              path: String(sk.skill_path ?? ''),
              triggersOnLayer: ((sk.triggers_on_layer as string[] | undefined) ?? []).map(String),
            },
          });
          for (const t of (sk.enforced_by_gate as string[] | undefined) ?? []) queueEdge(id, 'enforcedByGate', t);
        }

        for (const mig of doc.schema_migrations ?? []) {
          const id = `delivery:migration:${String(mig.migration_id)}`;
          addNode({
            id,
            level: 'delivery',
            slice: 'delivery',
            kind: 'migration',
            label: String(mig.label ?? mig.migration_id),
            meta: { dbVersion: Number(mig.db_version ?? 0) },
          });
          for (const t of (mig.migrates_class as string[] | undefined) ?? []) queueEdge(id, 'migratesClass', t);
          for (const t of (mig.verified_by_seam as string[] | undefined) ?? []) queueEdge(id, 'verifiedAtSeam', t);
          for (const t of (mig.governed_by_adr as string[] | undefined) ?? []) queueEdge(id, 'governedByDecision', t);
        }
      } catch (err) {
        warnings.push(`skipped unreadable data/delivery.yaml: ${(err as Error).message}`);
      }
    }
  }

  // --- Stage 8: Resolve CURIE targets to canonical node IDs & deduplicate edges
  const resolveTargetId = (raw: string): string => {
    if (nodeMap.has(raw)) return raw;
    const byUri = classUriToNodeId.get(raw);
    if (byUri && nodeMap.has(byUri)) return byUri;
    const byPkg = pkgNameToNodeId.get(raw);
    if (byPkg && nodeMap.has(byPkg)) return byPkg;

    // Fallback: match bare class suffix (e.g. 'core:Note' -> 'domain:Note')
    const colonIdx = raw.lastIndexOf(':');
    if (colonIdx !== -1) {
      const suffix = raw.slice(colonIdx + 1);
      const byClassName = classNameToNodeId.get(suffix);
      if (byClassName && nodeMap.has(byClassName)) return byClassName;
      const byEnumName = enumNameToNodeId.get(suffix);
      if (byEnumName && nodeMap.has(byEnumName)) return byEnumName;
    }
    return raw;
  };

  const edgeSet = new Set<string>();
  const edges: GraphEdge[] = [];
  for (const rawEdge of pendingEdges) {
    const source = resolveTargetId(rawEdge.source);
    const target = resolveTargetId(rawEdge.target);
    if (!nodeMap.has(source) || !nodeMap.has(target)) {
      warnings.push(`dropped dangling edge ${rawEdge.source} -[${rawEdge.predicate}]-> ${rawEdge.target}`);
      continue;
    }
    const key = `${source}|${rawEdge.predicate}|${target}`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      edges.push({ source, predicate: rawEdge.predicate, target });
    }
  }

  const nodes = Array.from(nodeMap.values());
  const byLayer = emptyByLayer();
  for (const n of nodes) byLayer[n.level] += 1;

  // Populate byLevel with canonical layers + ADR-0012 aliases so wod-wiki/qa
  // ontology_router.py and legacy readers work seamlessly.
  const byLevel: Record<string, number> = {
    ...byLayer,
    idea: byLayer.domain,
    process: byLayer.workflow,
    test: byLayer.qa,
  };

  // Derive cross-layer bridge descriptors from actual edges.
  const bridgeMap = new Map<string, GraphBridgeDescriptor>();
  for (const e of edges) {
    const src = nodeMap.get(e.source);
    const tgt = nodeMap.get(e.target);
    if (!src || !tgt || src.level === tgt.level) continue;
    const key = `${src.level}|${e.predicate}|${tgt.level}`;
    if (!bridgeMap.has(key)) {
      bridgeMap.set(key, {
        predicate: e.predicate,
        source_layer: src.level,
        target_layer: tgt.level,
        forward_label: e.predicate,
        inverse_label: `inverse of ${e.predicate}`,
      });
    }
  }
  const bridges = Array.from(bridgeMap.values());

  const linkContracts: GraphLinkContractDescriptor[] = [
    { predicate: 'renders', target_layer: 'code', forward_label: 'renders module', inverse_label: 'rendered by view' },
    { predicate: 'usesTestId', target_layer: 'code', forward_label: 'uses TEST_IDS', inverse_label: 'mounted in view' },
    { predicate: 'mountsTool', target_layer: 'code', forward_label: 'mounts tool', inverse_label: 'mounted by view' },
    { predicate: 'exposes', target_layer: 'code', forward_label: 'exposes subpath', inverse_label: 'exposed by package' },
    { predicate: 'coversCode', target_layer: 'code', forward_label: 'covers file', inverse_label: 'covered by journey', allow_historical_missing_target: true },
  ];

  const index: GraphIndex = {
    schemaVersion: '3.0',
    generatedAt: new Date().toISOString(),
    project: 'wod-wiki',
    layers: GRAPH_LAYERS,
    levels: GRAPH_LAYERS,
    bridges,
    link_contracts: linkContracts,
    linkContracts,
    stats: { totalNodes: nodes.length, totalEdges: edges.length, byLayer, byLevel },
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
        if (levelFilter && !levelFilter.has(nodeLayerOrFallback(neighbor))) continue;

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
      } else if (n.kind === 'package' && typeof n.meta?.path === 'string' && (t === n.meta.path || t.startsWith(`${n.meta.path}/`))) {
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
      } else if (n.kind === 'adr' && (n.meta?.path === t || `adr:${String(n.meta?.number ?? '')}` === t || `arch:adr:${String(n.meta?.number ?? '')}` === t)) {
        seedMap.set(n.id, n);
      } else if (
        (n.kind === 'module' || n.kind === 'ci-workflow' || n.kind === 'quality-gate' || n.kind === 'agent-skill') &&
        typeof n.meta?.path === 'string' &&
        n.meta.path === t
      ) {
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
  // Exclude global UFO stereotype hubs (`patterns` layer) during impact BFS so
  // unrelated domain models sharing `«kind»` or `«information_object»` do not
  // pollute blast-radius results (unless a seed itself lives in `patterns`).
  const impactLevels = GRAPH_LAYERS.filter((l) => l !== 'patterns');

  const impactedMap = new Map<string, GraphNode>();
  const edgeMap = new Map<string, GraphEdge>();

  for (const seed of seeds) {
    const traced = traceNode(graph, seed.id, {
      hops,
      direction: 'both',
      levels: seed.level === 'patterns' ? undefined : impactLevels,
      maxNodes: 500,
    });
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
    const layer = nodeLayerOrFallback(n);
    impactedByLayer[layer].push(n);
  }
  for (const layer of GRAPH_LAYERS) {
    impactedByLayer[layer].sort((a, b) => a.id.localeCompare(b.id));
  }

  const tests = [...impactedByLayer.qa];
  const workflows = [...impactedByLayer.workflow];
  const domain = [...impactedByLayer.domain];
  const delivery = [...impactedByLayer.delivery];
  return {
    seeds,
    impactedByLayer,
    recommendedTests: {
      tier1: tests.filter((t) => t.kind === 'tier1-suite'),
      tier2: tests.filter((t) => t.kind === 'tier2-story'),
      tier3: tests.filter((t) => t.kind === 'tier3-journey'),
    },
    recommendedGates: delivery.filter((d) => d.kind === 'quality-gate'),
    recommendedSkills: delivery.filter((d) => d.kind === 'agent-skill'),
    impactedTargets: delivery.filter((d) => d.kind === 'deploy-target'),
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
      const hasCode =
        out.some((e) => e.predicate === 'implementedBy' || e.predicate === 'ownsDomainClass') ||
        inc.some((e) => e.predicate === 'ownsDomainClass');
      if (!hasCode) unlinkedDomainClasses.push(n);
    }
    if (check('workflow') && n.kind === 'workflow') {
      const hasTest = out.some((e) => e.predicate === 'verifiedBy');
      if (!hasTest) unverifiedWorkflows.push(n);
    }
    if (check('code') && n.kind === 'module') {
      const hasOwner = inc.some(
        (e) => e.predicate === 'implementedBy' || e.predicate === 'renders' || e.predicate === 'coversCode',
      );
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
