/** Compiles exact source, occurrence maps and sparse projections into atomic notes chunks. */
import {
  blockContentId,
  parseDocumentSections,
  parseNoteBundleFromJsonl,
  reconcileNoteBlocks,
  serializeNoteBundleToJsonl,
  toNotebookId,
  type NoteKind,
} from '@bitcobblers/wod-wiki-core';
import type { BlockEffort, BlockEquipment, BlockIndexRow } from '@bitcobblers/wod-wiki-storage';
import {
  buildDashboardDocument,
  isDashboardWidgetType,
  parseDashboardNote,
  parseDocument,
  parseQuery,
  resolveWidgetType,
} from '@bitcobblers/wod-wiki-wql';
import {
  DASHBOARDS_CHUNK_ID,
  DEFAULT_INDEX_PAGE_SIZE,
  SEED_NAMESPACE,
  SEED_SCHEMA,
  SEED_REGISTERED_WIDGETS,
  assertFeedHeadManifest,
  assertNotebookIndex,
  assertNotebookIndexDelta,
  assertNotebookIndexMeta,
  assertNotebookIndexPage,
  assertSeedManifest,
  assertSeedRecordRef,
  assertSeedRows,
  buildSubscriberFeedReadme,
  canvasRouteSlug,
  extractStatementSummaries,
  extractTagsForSeedRecord,
  seedNoteSourceId,
  sortSeedRecordsNewestFirst,
  notebookSlugForChunkId,
  type FeedHeadManifest,
  type FeedHeadNotebookDigest,
  type ManifestChunk,
  type NotebookIndex,
  type NotebookIndexDelta,
  type NotebookIndexMeta,
  type NotebookIndexPage,
  type NotebookIndexPageRef,
  type NotebookIndexSummary,
  type SeedManifest,
  type SeedRecordRef,
  type SeedRecordVersionRef,
  type SeedRow,
} from './contract';
import { fileToDisplayName } from './filename';
import { createReferenceIndex, extractStatementRefs, parseEffortFile, parseEquipmentFile, slugifyRefLabel, type IEffort, type IEquipment } from '@bitcobblers/wod-wiki-lang';
import { resolveGitVersion } from './git-version';
import { writeFeedLanding, type LandingNotebook } from './landing';
import { writeBuildReport } from './report';
import { getScalar, parseFrontmatter } from './frontmatter';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { parseScript, whiteboardParser } from '@bitcobblers/wod-wiki-lang';

// BlockEffort/BlockIndexRow row types come from @bitcobblers/wod-wiki-storage
// (type-only import — chunk rows are plain JSON applied structurally by the
// app, mirroring cli/seed.ts).

/** Scan `dir` recursively for `*.md` files; returns POSIX paths relative to `dir`, sorted. */
function listMarkdownFiles(dir: string, prefix = ''): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listMarkdownFiles(join(dir, entry.name), rel));
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(rel);
  }
  return out.sort();
}

// ── Types ─────────────────────────────────────────────────────────────────

export interface ChunkGroup {
  id: string;
  files: string[];
}

export interface GenerateSeedOptions {
  /** The corpus directory (`markdown/`). Defaults to `<corpusRoot>/markdown`. */
  markdownDir?: string;
  /** Output directory. Defaults to `<corpusRoot>/dist`. */
  outDir?: string;
  /**
   * Explicit manifest version (tests). Defaults to the corpus repo's git
   * commit count — see git-version.ts.
   */
  version?: number;
  /** Repo root the corpus paths resolve against and versioning derives from. Defaults to cwd. */
  corpusRoot?: string;
  /** Automatically scaffold markdown files for newly discovered efforts. */
  scaffoldDiscoveredEfforts?: boolean;
  /** Repo-relative POSIX paths omitted from chunk rows and derived indexes. */
  excludePaths?: readonly string[];
}

export interface GenerateSeedResult {
  manifest: SeedManifest;
  outDir: string;
  totalFiles: number;
  reportPath: string;
  landingPath?: string;
  /** ms timings per pass (mirrored into report.html). */
  passMs: { scan: number; blockIndex: number; parseGate: number; blockEfforts: number; write: number };
}

// ── Corpus partition ──────────────────────────────────────────────────────

/**
 * Map one `markdown/…` path to its chunk id. Returns null for files outside
 * the known corpora — callers MUST treat that as a parity failure so new
 * content directories cannot bypass the seed.
 */
export function chunkIdFor(relPath: string): string | null {
  const parts = relPath.split('/');
  if (parts[0] !== 'markdown' || parts.length < 2) return null;
  const corpus = parts[1];
  // markdown/<corpus>/<rest…>; a file directly under markdown/ has no corpus.
  if (parts.length === 2) return null;
  const slug = parts[2]?.replace(/\.md$/, '');
  switch (corpus) {
    case 'canvas':
    case 'dashboards':
    case 'efforts':
    case 'equipment':
      return corpus;
    case 'notebooks':
      return parts.length === 3 ? `notebook._root` : `notebook.${slug}`;
    default:
      return null;
  }
}

/** Scan the markdown corpus; returns repo-relative POSIX paths of all .md files. */
export function collectCorpusMarkdown(markdownDir: string, excludePaths: readonly string[] = []): string[] {
  const excluded = new Set(excludePaths);
  return listMarkdownFiles(markdownDir)
    .map((p) => `markdown/${p}`)
    .filter((path) => !excluded.has(path));
}

/** Group markdown corpus paths into chunk groups; throws on paths outside the known corpora. */
export function partitionIntoChunks(paths: string[]): ChunkGroup[] {
  const byId = new Map<string, string[]>();
  for (const p of paths) {
    const id = chunkIdFor(p);
    if (id === null) {
      throw new Error(
        `[generate-seed] Parity failure: '${p}' is not part of any known corpus ` +
        `(canvas | dashboards | efforts | equipment | notebooks). ` +
        `Extend chunkIdFor() if this is a new corpus.`,
      );
    }
    const list = byId.get(id);
    if (list) list.push(p);
    else byId.set(id, [p]);
  }
  return [...byId.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, files]) => ({ id, files }));
}

// ── Dashboard gate (#906) ─────────────────────────────────────────────────

/**
 * Validate one dashboard note in the locked #899 format: dashboard
 * frontmatter, a title, known widget types, WQL bodies that parse (and are
 * aggregate queries, not find queries), and every `$token` reference
 * declared. Returns the problems found (empty = valid).
 */
export function validateDashboardNote(raw: string): string[] {
  const problems: string[] = [];
  const { meta } = parseFrontmatter(raw);
  const { sections } = parseDashboardNote(raw);
  const doc = buildDashboardDocument(sections, meta);
  if (!doc.isDashboard) return ['file is not a dashboard note (missing dashboard frontmatter)'];
  if (doc.title === undefined) problems.push('dashboard has no title');
  if (doc.widgets.length < 3) problems.push(`dashboard has only ${doc.widgets.length} widgets (the locked format has ≥ 3)`);
  const declared = new Set(doc.tokens.map((t) => t.name));
  for (const widget of doc.widgets) {
    const where = `widget '${widget.title ?? widget.body.slice(0, 40)}'`;
    if (widget.title === undefined) problems.push(`${where}: missing title`);
    if (!isDashboardWidgetType(resolveWidgetType(widget.type))) {
      problems.push(`${where}: unknown widget type '${widget.type}'`);
    }
    if (widget.body.includes('\n')) {
      const docParsed = parseDocument(widget.body);
      if (docParsed.diagnostics.length > 0) {
        problems.push(`${where}: QueryDocument error: ${docParsed.diagnostics[0]}`);
      }
    } else {
      const parsed = parseQuery(widget.body);
      if (parsed.error !== undefined) problems.push(`${where}: WQL parse error: ${parsed.error}`);
    }
    for (const ref of [
      ...widget.body.matchAll(/\$([A-Za-z][\w-]*)/g),
      ...Object.values(widget.attributes).flatMap((v) => [...String(v).matchAll(/\$([A-Za-z][\w-]*)/g)]),
    ]) {
      if (!declared.has(ref[1])) problems.push(`${where}: undeclared token $${ref[1]}`);
    }
  }
  return problems;
}

/** Validate every dashboard file in a chunk group; throws on the first invalid file. */
function gateDashboards(groups: ChunkGroup[], corpusRoot: string): void {
  for (const group of groups) {
    if (group.id !== DASHBOARDS_CHUNK_ID) continue;
    for (const p of group.files) {
      const problems = validateDashboardNote(readFileSync(join(corpusRoot, p), 'utf8'));
      if (problems.length > 0) {
        throw new Error(`[generate-seed] Dashboard validation failed for '${p}':\n  - ${problems.join('\n  - ')}`);
      }
    }
  }
}

// ── Block index derivation ────────────────────────────────────────────────


interface GitPathStats {
  commit: string;
  ctMs: number;
  cI: string;
  count: number;
}

interface GitHistoryIndex {
  files: Map<string, GitPathStats>;
  dirs: Map<string, GitPathStats>;
}

const EMPTY_GIT_INDEX: GitHistoryIndex = { files: new Map(), dirs: new Map() };
const gitHistoryCache = new Map<string, GitHistoryIndex>();

function normalizeRelGitPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+|\/+$/g, '');
}

function getGitHistoryIndex(repoRoot: string, targetRelPath?: string): GitHistoryIndex {
  const normTarget = targetRelPath ? normalizeRelGitPath(targetRelPath) : '';
  const topSegment = normTarget.split('/')[0] ?? '';
  const scopeArg = topSegment && existsSync(join(repoRoot, topSegment)) ? topSegment : '.';

  let prefix: string;
  let headSha: string;
  try {
    const rev = execFileSync('git', ['rev-parse', '--show-prefix', 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const lines = rev.split('\n');
    prefix = lines[0] ?? '';
    headSha = (lines[1] ?? '').trim();
  } catch {
    return EMPTY_GIT_INDEX;
  }
  if (!headSha) return EMPTY_GIT_INDEX;

  const cacheKey = `${repoRoot}::${prefix}::${scopeArg}::${headSha}`;
  const cached = gitHistoryCache.get(cacheKey);
  if (cached) return cached;

  const files = new Map<string, GitPathStats>();
  const dirs = new Map<string, GitPathStats>();
  try {
    const out = execFileSync(
      'git',
      ['log', '--format=\x1e%H\t%ct\t%cI', '--name-only', 'HEAD', '--', scopeArg],
      {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    for (const block of out.split('\x1e')) {
      const trimmed = block.trim();
      if (!trimmed) continue;
      const lines = trimmed.split('\n');
      const header = lines[0] ?? '';
      const [commit = '', ctStr = '0', cI = ''] = header.split('\t');
      const ts = Number(ctStr) * 1000;
      const ctMs = Number.isFinite(ts) && ts > 0 ? ts : 0;
      const seenDirs = new Set<string>();

      for (let i = 1; i < lines.length; i++) {
        let rel = lines[i]!.trim();
        if (!rel) continue;
        if (prefix) {
          if (!rel.startsWith(prefix)) continue;
          rel = rel.slice(prefix.length);
        }
        rel = normalizeRelGitPath(rel);
        if (!rel) continue;

        const existingFile = files.get(rel);
        if (!existingFile) {
          files.set(rel, { commit, ctMs, cI, count: 1 });
        } else {
          existingFile.count += 1;
        }

        let slash = rel.lastIndexOf('/');
        while (slash > 0) {
          seenDirs.add(rel.slice(0, slash));
          slash = rel.lastIndexOf('/', slash - 1);
        }
      }

      for (const dir of seenDirs) {
        const existingDir = dirs.get(dir);
        if (!existingDir) {
          dirs.set(dir, { commit, ctMs, cI, count: 1 });
        } else {
          existingDir.count += 1;
        }
      }
    }
  } catch {
    return EMPTY_GIT_INDEX;
  }

  if (gitHistoryCache.size >= 8) {
    gitHistoryCache.clear();
  }
  const built: GitHistoryIndex = { files, dirs };
  gitHistoryCache.set(cacheKey, built);
  return built;
}

/** Created-at from the corpus repo's git history (notebooks/guides), 0 fallback when unknown. */
function getFileCreatedAt(file: string, repoRoot: string): number {
  const norm = normalizeRelGitPath(file);
  return getGitHistoryIndex(repoRoot, norm).files.get(norm)?.ctMs ?? 0;
}

export function seedNoteIdSync(path: string): string {
  const hash = createHash('sha1').update(`${SEED_NAMESPACE}:${path}`).digest();
  const bytes = new Uint8Array(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return [...bytes].map((b, i) => ([4, 6, 8, 10].includes(i) ? `-${b.toString(16).padStart(2, '0')}` : b.toString(16).padStart(2, '0'))).join('');
}

export function getFileCommit(file: string, repoRoot: string): string {
  const norm = normalizeRelGitPath(file);
  return getGitHistoryIndex(repoRoot, norm).files.get(norm)?.commit ?? '';
}

export function getFileVersion(file: string, repoRoot: string): number {
  const norm = normalizeRelGitPath(file);
  return getGitHistoryIndex(repoRoot, norm).files.get(norm)?.count ?? 1;
}

function lookupPathStats(targetPath: string, repoRoot: string): GitPathStats | undefined {
  const norm = normalizeRelGitPath(targetPath);
  const idx = getGitHistoryIndex(repoRoot, norm);
  return idx.dirs.get(norm) ?? idx.files.get(norm);
}

export function getPathVersion(targetPath: string, repoRoot: string): number {
  return lookupPathStats(targetPath, repoRoot)?.count ?? 1;
}

export function getPathCommit(targetPath: string, repoRoot: string): string {
  return lookupPathStats(targetPath, repoRoot)?.commit ?? '';
}

export function getPathUpdatedAt(targetPath: string, repoRoot: string): string | undefined {
  const cI = lookupPathStats(targetPath, repoRoot)?.cI;
  return cI || undefined;
}

export function groupCorpusPath(id: string): string {
  if (id.startsWith('notebook.')) {
    const slug = id.slice('notebook.'.length);
    return slug === '_root' ? 'markdown/notebooks' : `markdown/notebooks/${slug}`;
  }
  return `markdown/${id}`;
}

/**
 * Frontmatter `date: YYYY-MM-DD` → epoch ms at noon UTC (mirrors the seed
 * importer's Note.date, so the block and note planes place a post on the
 * same civil day). Absent/empty → undefined; anything else that is not a
 * real calendar day throws — the build fails loudly instead of silently
 * misdating or rolling the post to another day.
 */
export function frontmatterDateToCreatedAt(raw: string, path: string): number | undefined {
  const value = getScalar(parseFrontmatter(raw).meta, 'date');
  if (value === undefined || value === '') return undefined;
  const text = String(value);
  const parts = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const ts = parts ? Date.parse(`${text}T12:00:00Z`) : NaN;
  // Some engines roll impossible days (2026-02-30 → March 2) instead of
  // failing — round-trip the UTC components so the post can never silently
  // move to another day.
  const valid = !!parts && Number.isFinite(ts)
    && new Date(ts).getUTCMonth() === Number(parts[2]) - 1
    && new Date(ts).getUTCDate() === Number(parts[3]);
  if (!valid) {
    throw new Error(`[wod build] invalid frontmatter date '${text}' in '${path}' — expected a real calendar day (YYYY-MM-DD)`);
  }
  return ts;
}

/** Created-at timestamp for a dated notebook item's date key (`yyyy-mm-dd` from the path). */
export function dateKeyToCreatedAt(dateKey: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return 0;
  const ts = Date.parse(`${dateKey}T00:00:00Z`);
  return Number.isNaN(ts) ? 0 : ts;
}

// canvasRouteSlug lives in contract.ts — one derivation shared by the
// block plane (here) and the app's importer (note plane).


function compileCompanionTelemetry(path: string, jsonl: string, blockIndex: BlockIndexRow[]): SeedRow['telemetry'] {
  const firstWod = blockIndex.find((block) => block.dataType === 'wod');
  const noteId = seedNoteIdSync(path);
  const normalized = jsonl.split(/\r?\n/).map((line) => {
    if (!line.trim()) return line;
    const parsed: unknown = JSON.parse(line);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return line;
    const record: Record<string, unknown> = { ...parsed, noteId };
    if (record.kind === 'session' || record.kind === 'event') {
      if (!firstWod) throw new Error(`Telemetry for '${path}' requires a wod block`);
      if (record.blockId === undefined || record.blockId === '@first-wod') record.blockId = firstWod.blockId;
      if (record.blockVersion === undefined || record.blockVersion === '@first-wod') record.blockVersion = firstWod.blockVersion;
      if (record.blockContentId === undefined || record.blockContentId === '@first-wod') record.blockContentId = firstWod.blockContentId;
    }
    return JSON.stringify(record);
  }).join('\n');
  const parsed = parseNoteBundleFromJsonl(normalized);
  if (parsed.errors.length > 0) throw new Error(`Invalid telemetry companion '${path}': ${parsed.errors.join('; ')}`);
  return {
    sessions: parsed.bundles.flatMap((bundle) => bundle.sessions),
    events: parsed.bundles.flatMap((bundle) => bundle.events),
  };
}

export function compileSeedRow(path: string, content: string, metadata: { routeId?: string; noteTitle?: string; sourceId?: string; createdAt?: number; telemetryJsonl?: string } = {}): SeedRow {
  let ordinal = 0;
  const blocks = reconcileNoteBlocks(content, { sourceRevision: 1, registeredWidgets: SEED_REGISTERED_WIDGETS, createId: () => `seed:${path}:${ordinal++}` });
  const noteId = metadata.routeId ?? path;
  const sections = parseDocumentSections(content);
  const blockIndex: BlockIndexRow[] = Object.values(blocks).map((block, position) => {
    const section = sections.find((section) => section.from === block.from && section.to === block.to);
    return { id: `${noteId}:${block.id}`, noteId, blockId: block.id, blockVersion: 1, sourceRevision: 1, from: block.from, to: block.to, position, dataType: block.kind, ...(block.kind === 'wod' ? { blockContentId: blockContentId(section?.scriptBlock?.content ?? content.slice(block.from, block.to)) } : {}), rawContent: content.slice(block.from, block.to), noteTitle: metadata.noteTitle ?? fileToDisplayName(path.split('/').at(-1) ?? path), createdAt: metadata.createdAt ?? 0, isStatic: true, sourceId: metadata.sourceId, sourcePath: path, routeId: metadata.routeId };
  });
  const telemetry = metadata.telemetryJsonl === undefined ? undefined : compileCompanionTelemetry(path, metadata.telemetryJsonl, blockIndex);
  return { path, content, blocks, blockIndex, blockEfforts: [], blockEquipment: [], ...(telemetry ? { telemetry } : {}) };
}

export function buildBlockIndexRows(markdownDir: string, corpusRoot: string, excludePaths: readonly string[] = []): BlockIndexRow[] {
  const rows: BlockIndexRow[] = [];
  for (const path of collectCorpusMarkdown(markdownDir, excludePaths)) {
    const chunkId = chunkIdFor(path);
    if (!chunkId) continue;
    const content = readFileSync(join(corpusRoot, path), 'utf8');
    const parts = path.split('/');
    const stem = (parts.at(-1) ?? '').replace(/\.md$/, '');
    const slug = parts[2];
    const routeId = chunkId === 'canvas' ? canvasRouteSlug(content) ?? undefined : chunkId.startsWith('notebook.') ? (stem.toLowerCase() === 'readme' ? slug : parts.slice(2).join('/').replace(/\.md$/, '')) : undefined;
    const sourceId = seedNoteSourceId(path, content, chunkId);
    // Authored frontmatter date wins regardless of filename/directory; dated
    // notebooks keep their historical path-date placement, everything else
    // falls back to the corpus repo's git history.
    const createdAt = frontmatterDateToCreatedAt(content, path)
      ?? (chunkId.startsWith('notebook.') && /^\d{4}-\d{2}-\d{2}$/.test(parts.at(-2) ?? '') ? dateKeyToCreatedAt(parts.at(-2) ?? '') : getFileCreatedAt(path, corpusRoot));
    rows.push(...compileSeedRow(path, content, { routeId, sourceId, createdAt }).blockIndex);
  }
  return rows;
}

/**
 * Syntax gate — every `wod` block's script must parse cleanly.
 *
 * Plain fences get a strict scan of the Lezer tree for error nodes
 * (`WhiteboardScript.errors` only carries mapper exceptions; the parser
 * recovers silently, so the tree is scanned directly) with `path:line`
 * diagnostics. Dialect-fenced blocks (`log:climbing`, …) are owned by the
 * dialect stack — their `key: value` lines are recovered by dialect
 * handlers, not the base grammar — so those gate on the exception channel
 * of a dialect-aware parse instead, matching how the app consumes them.
 */
export function validateWodBlockSyntax(blocks: BlockIndexRow[]): string[] {
  const problems: string[] = [];
  for (const block of blocks) {
    if (block.dataType !== 'wod' || !block.rawContent?.trim()) continue;
    const section = parseDocumentSections(block.rawContent, { registeredWidgets: SEED_REGISTERED_WIDGETS })
      .find((s) => s.scriptBlock);
    const source = section?.scriptBlock?.content ?? block.rawContent;
    if (!source.trim()) continue;

    const where = block.sourcePath ?? block.noteId;
    if (section?.sport) {
      const parsed = parseScript(source, { sport: section.sport });
      for (const error of parsed.errors ?? []) {
        problems.push(`${where}: ${error.message}`);
      }
      continue;
    }

    const doc = source.endsWith('\n') ? source : source + '\n';
    const tree = whiteboardParser.parse(doc);
    tree.iterate({
      enter: (node) => {
        if (!node.type.isError) return;
        const line = doc.slice(0, node.from).split('\n').length;
        const snippet = source.slice(node.from, Math.min(node.to, node.from + 60)).split('\n')[0];
        problems.push(`${where}:${line} \`${snippet}\``);
      },
    });
  }
  return problems;
}

/**
 * Uncataloged effort discovered during workout block analysis.
 */
export interface DiscoveredEffort {
  slug: string;
  label: string;
  rawLabels: string[];
}

/** Static lookup — syntax/structure keywords and known non-effort labels that must never scaffold. */
const NON_EFFORT_SLUGS: Record<string, true> = {
  'amrap': true, 'emom': true, 'tabata': true, 'for-time': true, 'rounds': true, 'sets': true,
  'repetitions': true, 'count-down': true, 'total-reps': true,
  'warmup': true, 'cooldown': true, 'cool-down': true, 'transition': true, 'rest': true, 'break': true, 'work': true,
  'i-suck-at-this': true, 'isuckatthis': true, 'movement': true, 'movement-you': true, 'selected-exercise': true,
  'training-setup': true, 'grade-system': true, 'hangs': true, 'warm-light-wind': true, 'basin': true, 'rock-canyon': true,
  'b-onsight': true, 'a-redpoint': true, 'd-redpoint': true, 'v0-flash': true, 'v2-flash': true, 'v7-redpoint': true,
  'avgrpe-mean': true, 'calculate': true, 'totalload-sum': true, 'query': true, 'by': true,
  '': true, '-': true, '...': true, 'x': true, 's': true, 'bw': true,
};

function formatDiscoveredLabel(raw: string): string {
  const clean = raw.replace(/[-_]+/g, ' ').trim();
  return clean
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/**
 * ONE corpus reference catalog — both definition families parsed once into
 * real arrays, the direct feed for lang's `createReferenceIndex`. Effort and
 * equipment containment rows, discovery and the runtime all resolve through
 * that single index, so the static plane and runtime agree on canonical
 * slugs with no per-family copies.
 */
export function loadCorpusReferenceCatalog(markdownDir: string): { efforts: IEffort[]; equipment: IEquipment[] } {
  const efforts: IEffort[] = [];
  const equipment: IEquipment[] = [];
  const effortsDir = join(markdownDir, 'efforts');
  for (const file of listMarkdownFiles(effortsDir)) {
    const parsed = parseEffortFile(readFileSync(join(effortsDir, file), 'utf8'));
    if (parsed) efforts.push(parsed);
  }
  const equipmentDir = join(markdownDir, 'equipment');
  for (const file of listMarkdownFiles(equipmentDir)) {
    const parsed = parseEquipmentFile(readFileSync(join(equipmentDir, file), 'utf8'));
    if (parsed) equipment.push(parsed);
  }
  return { efforts, equipment };
}

export function discoverUncatalogedEfforts(markdownDir: string, corpusRoot: string, excludePaths: readonly string[] = []): DiscoveredEffort[] {
  const catalog = loadCorpusReferenceCatalog(markdownDir);
  const index = createReferenceIndex(catalog);
  const blocks = buildBlockIndexRows(markdownDir, corpusRoot, excludePaths);
  const discovered = new Map<string, { label: string; rawLabels: Set<string> }>();

  for (const block of blocks) {
    if (block.dataType !== 'wod' || !block.rawContent) continue;
    const section = parseDocumentSections(block.rawContent, { registeredWidgets: SEED_REGISTERED_WIDGETS }).find((section) => section.scriptBlock);
    const script = parseScript(section?.scriptBlock?.content ?? block.rawContent, { references: index });
    for (const statement of script.statements) {
      const effortMetric = statement.metrics?.getMetric?.('effort');
      const effortLabel = (effortMetric && typeof effortMetric.value === 'string' ? effortMetric.value : undefined) ?? statement.exerciseId;
      if (!effortLabel) continue;

      const slugified = slugifyRefLabel(effortLabel);
      if (!slugified || NON_EFFORT_SLUGS[slugified]) continue;

      // Known efforts are exactly the catalog's canonical slugs — discovery
      // only reports labels the shared index cannot resolve.
      if (index.resolveEffort(slugified) || index.resolveEffort(effortLabel)) continue;

      const existing = discovered.get(slugified);
      if (existing) {
        existing.rawLabels.add(effortLabel);
      } else {
        discovered.set(slugified, {
          label: formatDiscoveredLabel(effortLabel),
          rawLabels: new Set([effortLabel]),
        });
      }
    }
  }

  return Array.from(discovered.entries()).map(([slug, data]) => ({
    slug,
    label: data.label,
    rawLabels: Array.from(data.rawLabels),
  }));
}

export function scaffoldDiscoveredEfforts(
  discovered: DiscoveredEffort[],
  markdownDir: string,
): string[] {
  const targetDir = join(markdownDir, 'efforts', 'discovered');
  if (!existsSync(targetDir)) {
    mkdirSync(targetDir, { recursive: true });
  }

  const createdPaths: string[] = [];
  for (const effort of discovered) {
    const filePath = join(targetDir, `${effort.slug}.md`);
    if (existsSync(filePath)) continue;

    const aliases = effort.rawLabels
      .filter((l) => l.toLowerCase() !== effort.label.toLowerCase())
      .map((l) => `  - "${l.replace(/"/g, '\\"')}"`);

    const content = [
      '---',
      `id: effort-bundled-${effort.slug}`,
      `slug: ${effort.slug}`,
      `label: "${effort.label.replace(/"/g, '\\"')}"`,
      aliases.length > 0 ? `aliases:\n${aliases.join('\n')}` : 'aliases: []',
      'baseAttributes:',
      '  met: 5.0',
      '  discipline: general',
      '  intensityTier: moderate',
      'registrySource: bundled',
      '---',
      '',
    ].join('\n');

    writeFileSync(filePath, content, 'utf8');
    createdPaths.push(filePath);
  }

  return createdPaths;
}

/**
 * Derive BlockEffort[] containment rows from the block-index row set.
 * Requires a second pass over the source markdown to parse the script AST
 * (with the corpus reference index configured, so statements carry canonical
 * refs), which is safe because the corpus is static and compile-time.
 *
 * Only VALIDATED refs enter the durable index: a slug that survives is
 * confirmed by the shared index (`resolveEffort`); uncataloged movements
 * produce no durable link — that is discovery's reporting job.
 */
export function buildBlockEffortRows(markdownDir: string, corpusRoot: string, blocks: BlockIndexRow[] = buildBlockIndexRows(markdownDir, corpusRoot)): BlockEffort[] {
  const efforts: BlockEffort[] = [];
  const index = createReferenceIndex(loadCorpusReferenceCatalog(markdownDir));
  for (const block of blocks) {
    if (block.dataType !== 'wod' || !block.rawContent) continue;
    const section = parseDocumentSections(block.rawContent, { registeredWidgets: SEED_REGISTERED_WIDGETS }).find((section) => section.scriptBlock);
    const script = parseScript(section?.scriptBlock?.content ?? block.rawContent, { references: index });
    const linked = new Set<string>();
    for (const rawSlug of extractStatementRefs(script.statements).efforts) {
      const canonical = index.resolveEffort(rawSlug);
      const canonicalSlug = canonical?.slug;
      if (!canonicalSlug || NON_EFFORT_SLUGS[canonicalSlug] || NON_EFFORT_SLUGS[rawSlug]) {
        continue;
      }
      if (linked.has(canonicalSlug)) continue;
      linked.add(canonicalSlug);
      efforts.push({
        id: `${block.id}:${canonicalSlug}`,
        noteId: block.noteId,
        blockId: block.blockId,
        blockContentId: block.blockContentId,
        effortSlug: canonicalSlug,
        isStatic: block.isStatic,
        sourcePath: block.sourcePath,
        createdAt: block.createdAt,
      });
    }
  }
  return efforts;
}

/**
 * Derive BlockEquipment[] containment rows — the equipment twin of
 * {@link buildBlockEffortRows}. Parsed with the corpus reference index so
 * statements carry canonical equipment refs; only slugs the shared index
 * confirms (`resolveEquipment`) produce a durable link. Unknown equipment
 * stays visible as authored source + parser diagnostics.
 */
export function buildBlockEquipmentRows(markdownDir: string, corpusRoot: string, blocks: BlockIndexRow[] = buildBlockIndexRows(markdownDir, corpusRoot)): BlockEquipment[] {
  const links: BlockEquipment[] = [];
  const index = createReferenceIndex(loadCorpusReferenceCatalog(markdownDir));
  for (const block of blocks) {
    if (block.dataType !== 'wod' || !block.rawContent) continue;
    const section = parseDocumentSections(block.rawContent, { registeredWidgets: SEED_REGISTERED_WIDGETS }).find((s) => s.scriptBlock);
    const script = parseScript(section?.scriptBlock?.content ?? block.rawContent, { references: index });
    const linked = new Set<string>();
    for (const rawSlug of extractStatementRefs(script.statements).equipment) {
      const canonicalSlug = index.resolveEquipment(rawSlug)?.slug;
      if (!canonicalSlug || linked.has(canonicalSlug)) continue;
      linked.add(canonicalSlug);
      links.push({
        id: `${block.id}:${canonicalSlug}`,
        noteId: block.noteId,
        blockId: block.blockId,
        blockContentId: block.blockContentId,
        equipmentSlug: canonicalSlug,
        isStatic: block.isStatic,
        sourcePath: block.sourcePath,
        createdAt: block.createdAt,
      });
    }
  }
  return links;
}


// ── Generation ────────────────────────────────────────────────────────────

function sha256Hex(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

const MAX_RETAINED_DELTAS = 25;

interface PriorOutDirSnapshot {
  head?: FeedHeadManifest;
  recordsBySlug: Map<string, Map<string, SeedRecordRef>>;
  deltasBySlug: Map<string, Map<number, { raw: string; delta: NotebookIndexDelta }>>;
  versionedRecords: Map<string, string>;
}

function readPriorOutDirSnapshot(outDir: string): PriorOutDirSnapshot {
  const empty: PriorOutDirSnapshot = {
    recordsBySlug: new Map(),
    deltasBySlug: new Map(),
    versionedRecords: new Map(),
  };
  const headPath = join(outDir, 'head.json');
  if (!existsSync(headPath)) return empty;

  let head: FeedHeadManifest;
  try {
    head = assertFeedHeadManifest(JSON.parse(readFileSync(headPath, 'utf8')));
  } catch {
    return empty;
  }
  empty.head = head;

  for (const [slug] of Object.entries(head.notebooks)) {
    const recMap = new Map<string, SeedRecordRef>();
    const metaPath = join(outDir, 'indexes', slug, 'meta.json');
    if (existsSync(metaPath)) {
      try {
        const meta = assertNotebookIndexMeta(JSON.parse(readFileSync(metaPath, 'utf8')));
        for (const pageRef of meta.pages) {
          const pagePath = join(outDir, pageRef.path);
          if (!existsSync(pagePath)) continue;
          const page = assertNotebookIndexPage(JSON.parse(readFileSync(pagePath, 'utf8')));
          for (const rec of page.records) {
            recMap.set(rec.uuid, rec);
            for (const ver of rec.versions ?? []) {
              const verAbs = join(outDir, ver.recordPath);
              if (existsSync(verAbs) && !empty.versionedRecords.has(ver.recordPath)) {
                empty.versionedRecords.set(ver.recordPath, readFileSync(verAbs, 'utf8'));
              }
            }
          }
        }
      } catch {
        // Ignore corrupt prior index
      }
    }
    empty.recordsBySlug.set(slug, recMap);

    const deltaMap = new Map<number, { raw: string; delta: NotebookIndexDelta }>();
    const deltasDir = join(outDir, 'deltas', slug);
    if (existsSync(deltasDir)) {
      for (const entry of readdirSync(deltasDir)) {
        const m = /^v(\d+)\.json$/.exec(entry);
        if (!m) continue;
        try {
          const raw = readFileSync(join(deltasDir, entry), 'utf8');
          const parsed = assertNotebookIndexDelta(JSON.parse(raw));
          deltaMap.set(parsed.toVersion, { raw, delta: parsed });
        } catch {
          // Ignore corrupt delta
        }
      }
    }
    empty.deltasBySlug.set(slug, deltaMap);
  }

  return empty;
}

function resolveCompiledNoteKind(content: string, chunkId: string): NoteKind {
  const fmType = getScalar(parseFrontmatter(content).meta, 'type');
  if (typeof fmType === 'string' && fmType.trim()) {
    return fmType.trim() as NoteKind;
  }
  if (chunkId === 'efforts') return 'effort';
  if (chunkId === 'equipment') return 'equipment';
  if (chunkId === 'dashboards') return 'dashboard';
  if (chunkId === 'canvas') return 'guide';
  return 'note';
}

export function generateSeed(options: GenerateSeedOptions = {}): GenerateSeedResult {
  const t0 = Date.now();
  const passMs = { scan: 0, blockIndex: 0, parseGate: 0, blockEfforts: 0, write: 0 };
  const corpusRoot = options.corpusRoot ?? process.cwd();
  const markdownDir = options.markdownDir ?? join(corpusRoot, 'markdown');
  const outDir = options.outDir ?? join(corpusRoot, 'dist');
  const gitVersion = options.version !== undefined
    ? { ...resolveGitVersion(corpusRoot), version: options.version }
    : resolveGitVersion(corpusRoot);
  const packageFile = join(corpusRoot, 'package.json');
  const packageMetadata: unknown = existsSync(packageFile) ? JSON.parse(readFileSync(packageFile, 'utf8')) : {};
  const metadata = packageMetadata && typeof packageMetadata === 'object' ? packageMetadata : {};
  const repository = 'repository' in metadata ? metadata.repository : undefined;
  const repositoryUrl = typeof repository === 'string' ? repository : repository && typeof repository === 'object' && 'url' in repository && typeof repository.url === 'string' ? repository.url : undefined;
  const webRepositoryUrl = repositoryUrl?.replace(/^git\+/, '').replace(/\.git$/, '');
  const repositoryLink = webRepositoryUrl && URL.canParse(webRepositoryUrl) ? new URL(webRepositoryUrl) : undefined;
  if (options.scaffoldDiscoveredEfforts) {
    const discovered = discoverUncatalogedEfforts(markdownDir, corpusRoot, options.excludePaths);
    if (discovered.length > 0) {
      scaffoldDiscoveredEfforts(discovered, markdownDir);
    }
  }

  const tScan = Date.now();
  const paths = collectCorpusMarkdown(markdownDir, options.excludePaths);
  const groups = partitionIntoChunks(paths);
  gateDashboards(groups, corpusRoot);
  passMs.scan = Date.now() - tScan;

  const tBlockIndex = Date.now();
  const blockRows = buildBlockIndexRows(markdownDir, corpusRoot, options.excludePaths);
  passMs.blockIndex = Date.now() - tBlockIndex;
  const tParseGate = Date.now();
  const syntaxProblems = validateWodBlockSyntax(blockRows);
  passMs.parseGate = Date.now() - tParseGate;
  if (syntaxProblems.length > 0) {
    const shown = syntaxProblems.slice(0, 20).map((p) => `  ${p}`).join('\n');
    const more = syntaxProblems.length > 20 ? `\n  … and ${syntaxProblems.length - 20} more` : '';
    throw new Error(`[wod build] block syntax gate failed — ${syntaxProblems.length} block(s) do not parse:\n${shown}${more}`);
  }

  const priorSnapshot = readPriorOutDirSnapshot(outDir);
  const chunksDir = join(outDir, 'chunks');
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(chunksDir, { recursive: true });

  const manifestChunks: ManifestChunk[] = [];
  const tBlockEfforts = Date.now();
  const effortRows = buildBlockEffortRows(markdownDir, corpusRoot, blockRows);
  const equipmentRows = buildBlockEquipmentRows(markdownDir, corpusRoot, blockRows);
  const referenceIndex = createReferenceIndex(loadCorpusReferenceCatalog(markdownDir));
  passMs.blockEfforts = Date.now() - tBlockEfforts;
  const blocksByPath = new Map<string, BlockIndexRow[]>();
  const effortsByPath = new Map<string, BlockEffort[]>();
  const equipmentByPath = new Map<string, BlockEquipment[]>();
  for (const row of blockRows) {
    const rows = blocksByPath.get(row.sourcePath!) ?? [];
    rows.push(row); blocksByPath.set(row.sourcePath!, rows);
  }
  for (const row of effortRows) {
    const rows = effortsByPath.get(row.sourcePath!) ?? [];
    rows.push(row); effortsByPath.set(row.sourcePath!, rows);
  }
  for (const row of equipmentRows) {
    const rows = equipmentByPath.get(row.sourcePath!) ?? [];
    rows.push(row); equipmentByPath.set(row.sourcePath!, rows);
  }
  let totalFiles = 0;
  const manifestNotebooks: NotebookIndexSummary[] = [];
  const headNotebooks: Record<string, FeedHeadNotebookDigest> = {};
  const landingNotebooks: LandingNotebook[] = [];
  const manifestBuiltAt = new Date().toISOString();

  const tWrite = Date.now();
  for (const { id, files } of groups) {
    const slug = notebookSlugForChunkId(id) ?? (id === 'notebook._root' ? '_root' : id);
    const canonicalNbId = id.startsWith('notebook.') ? toNotebookId(slug) : id;
    const priorDigest = priorSnapshot.head?.notebooks[slug];
    const priorRecords = priorSnapshot.recordsBySlug.get(slug);
    const priorDeltas = priorSnapshot.deltasBySlug.get(slug);
    const records: SeedRecordRef[] = [];
    const landingNotes: LandingNotebook['notes'] = [];
    const rows: SeedRow[] = files.map((p) => {
      const raw = readFileSync(join(corpusRoot, p), 'utf8');
      const content = raw;
      const companionPath = join(corpusRoot, p.replace(/\.md$/, '.jsonl'));
      const compiled = compileSeedRow(p, content, { telemetryJsonl: existsSync(companionPath) ? readFileSync(companionPath, 'utf8') : undefined });
      compiled.blockIndex = blocksByPath.get(p) ?? compiled.blockIndex;
      compiled.blockEfforts = effortsByPath.get(p) ?? [];
      compiled.blockEquipment = equipmentByPath.get(p) ?? [];
      const fileCommit = getFileCommit(p, corpusRoot) || gitVersion.commit || '';
      const fileVer = getFileVersion(p, corpusRoot);
      const uuid = seedNoteIdSync(p);
      compiled.commit = fileCommit;
      compiled.uuid = uuid;
      compiled.version = fileVer;

      // Write compiled record JSON alongside markdown AND at records/<uuid>.json + records/<uuid>@v<n>.json
      const legacyRecordRelPath = p.replace(/\.md$/, '.json');
      const latestRecordRelPath = `records/${uuid}.json`;
      const versionedRecordRelPath = `records/${uuid}@v${fileVer}.json`;
      const recordBytes = Buffer.from(JSON.stringify(compiled, null, 2), 'utf8');
      const recordSha = sha256Hex(recordBytes);

      for (const rel of [legacyRecordRelPath, latestRecordRelPath, versionedRecordRelPath]) {
        const outFile = join(outDir, rel);
        mkdirSync(dirname(outFile), { recursive: true });
        writeFileSync(outFile, recordBytes);
      }
      if (compiled.telemetry) {
        writeFileSync(join(outDir, p.replace(/\.md$/, '.jsonl')), serializeNoteBundleToJsonl(compiled.telemetry) + '\n');
      }

      // Preserve any historical versioned records < fileVer referenced by prior builds
      const versionRefsMap = new Map<number, SeedRecordVersionRef>();
      const priorRec = priorRecords?.get(uuid);
      for (const priorVer of priorRec?.versions ?? []) {
        if (priorVer.version >= fileVer) continue;
        const cachedRaw = priorSnapshot.versionedRecords.get(priorVer.recordPath);
        if (!cachedRaw) continue;
        const histFile = join(outDir, priorVer.recordPath);
        mkdirSync(dirname(histFile), { recursive: true });
        writeFileSync(histFile, cachedRaw, 'utf8');
        versionRefsMap.set(priorVer.version, priorVer);
      }
      const dateMs = frontmatterDateToCreatedAt(content, p);
      versionRefsMap.set(fileVer, {
        version: fileVer,
        commit: fileCommit,
        sha256: recordSha,
        recordPath: versionedRecordRelPath,
        ...(dateMs !== undefined ? { savedAt: dateMs } : {}),
      });
      const versions = [...versionRefsMap.values()].sort((a, b) => a.version - b.version);

      const title = compiled.blockIndex[0]?.noteTitle ?? fileToDisplayName(p.split('/').at(-1) ?? p);
      const tags = extractTagsForSeedRecord(content);
      const efforts = [...new Set(compiled.blockEfforts.map((e) => e.effortSlug))];
      const equipment = [...new Set(compiled.blockEquipment.map((e) => e.equipmentSlug))];
      const statements = extractStatementSummaries(content, compiled.blocks, referenceIndex);
      const noteKind = resolveCompiledNoteKind(content, id);

      records.push(assertSeedRecordRef({
        uuid,
        path: p,
        recordPath: versionedRecordRelPath,
        commit: fileCommit,
        version: fileVer,
        sha256: recordSha,
        title,
        ...(dateMs !== undefined ? { date: dateMs } : {}),
        type: noteKind,
        ...(tags.length > 0 ? { tags } : {}),
        ...(efforts.length > 0 ? { efforts } : {}),
        ...(equipment.length > 0 ? { equipment } : {}),
        ...(statements.length > 0 ? { statements } : {}),
        versions,
      }));

      if (id.startsWith('notebook.') && id !== 'notebook._root') {
        landingNotes.push({
          title,
          path: p,
          ...(dateMs !== undefined ? { date: dateMs } : {}),
          recordPath: versionedRecordRelPath,
          content,
        });
      }

      return compiled;
    });
    assertSeedRows(rows);
    const bytes = Buffer.from(JSON.stringify(rows), 'utf8');
    const sha = sha256Hex(bytes);
    const file = `chunks/${id}.${sha.slice(0, 8)}.json`;
    writeFileSync(join(outDir, file), bytes);
    manifestChunks.push({ id, path: file, sha256: sha, bytes: bytes.length, count: rows.length });
    totalFiles += rows.length;

    const groupPath = groupCorpusPath(id);
    const groupVersion = getPathVersion(groupPath, corpusRoot);
    const groupCommit = getPathCommit(groupPath, corpusRoot) || gitVersion.commit || '';
    const groupUpdatedAt = getPathUpdatedAt(groupPath, corpusRoot);

    const sortedRecords = sortSeedRecordsNewestFirst(records);

    // Emit T2 sharded index artifacts: indexes/<slug>/meta.json + p<k>.<sha8>.json
    const pageRefs: NotebookIndexPageRef[] = [];
    for (let pageIdx = 0; pageIdx * DEFAULT_INDEX_PAGE_SIZE < sortedRecords.length; pageIdx++) {
      const pageRecords = sortedRecords.slice(
        pageIdx * DEFAULT_INDEX_PAGE_SIZE,
        (pageIdx + 1) * DEFAULT_INDEX_PAGE_SIZE,
      );
      const pagePayload: NotebookIndexPage = {
        notebookId: canonicalNbId,
        page: pageIdx,
        records: pageRecords,
      };
      assertNotebookIndexPage(pagePayload);
      const pageBytes = Buffer.from(JSON.stringify(pagePayload), 'utf8');
      const pageSha = sha256Hex(pageBytes);
      const pageRelPath = `indexes/${slug}/p${pageIdx}.${pageSha.slice(0, 8)}.json`;
      const pageOutFile = join(outDir, pageRelPath);
      mkdirSync(dirname(pageOutFile), { recursive: true });
      writeFileSync(pageOutFile, pageBytes);
      pageRefs.push({
        page: pageIdx,
        path: pageRelPath,
        sha256: pageSha,
        count: pageRecords.length,
        bytes: pageBytes.length,
      });
    }

    const indexSha256 = sha256Hex(
      JSON.stringify({ pages: pageRefs.map((p) => p.sha256), overridesSha256: null }),
    );

    // Diff against prior outDir head/index to emit deltas/<slug>/v<n>.json
    let nbVersion: number;
    let latestDelta: string | undefined;
    let deltaFloor: number;

    if (priorDigest && priorRecords) {
      if (priorDigest.indexSha256 === indexSha256) {
        nbVersion = priorDigest.version;
        latestDelta = priorDigest.latestDelta;
        deltaFloor = priorDigest.deltaFloor ?? nbVersion;
        if (priorDeltas && priorDeltas.size > 0) {
          for (const [ver, entry] of priorDeltas.entries()) {
            const deltaOutFile = join(outDir, `deltas/${slug}/v${ver}.json`);
            mkdirSync(dirname(deltaOutFile), { recursive: true });
            writeFileSync(deltaOutFile, entry.raw, 'utf8');
          }
        }
      } else {
        nbVersion = Math.max(groupVersion, priorDigest.version + 1);
        const upsert: SeedRecordRef[] = [];
        const nextUuids = new Set<string>();
        for (const rec of sortedRecords) {
          nextUuids.add(rec.uuid);
          const prev = priorRecords.get(rec.uuid);
          if (!prev || JSON.stringify(prev) !== JSON.stringify(rec)) {
            upsert.push(rec);
          }
        }
        const remove: string[] = [];
        for (const prevUuid of priorRecords.keys()) {
          if (!nextUuids.has(prevUuid)) remove.push(prevUuid);
        }
        const delta: NotebookIndexDelta = {
          notebookId: canonicalNbId,
          fromVersion: priorDigest.version,
          toVersion: nbVersion,
          builtAt: manifestBuiltAt,
          upsert,
          remove,
        };
        assertNotebookIndexDelta(delta);
        const deltaRelPath = `deltas/${slug}/v${nbVersion}.json`;
        const deltaOutFile = join(outDir, deltaRelPath);
        mkdirSync(dirname(deltaOutFile), { recursive: true });
        writeFileSync(deltaOutFile, JSON.stringify(delta, null, 2) + '\n', 'utf8');
        latestDelta = deltaRelPath;

        // Re-emit contiguous prior deltas up to MAX_RETAINED_DELTAS
        deltaFloor = priorDigest.version;
        if (priorDeltas && priorDeltas.size > 0) {
          let cursor = priorDigest.version;
          let retained = 1;
          while (retained < MAX_RETAINED_DELTAS && priorDeltas.has(cursor)) {
            const entry = priorDeltas.get(cursor)!;
            if (entry.delta.toVersion !== cursor || entry.delta.fromVersion >= cursor) break;
            const prevOut = join(outDir, `deltas/${slug}/v${cursor}.json`);
            mkdirSync(dirname(prevOut), { recursive: true });
            writeFileSync(prevOut, entry.raw, 'utf8');
            deltaFloor = entry.delta.fromVersion;
            cursor = entry.delta.fromVersion;
            retained++;
          }
        }
      }
    } else {
      nbVersion = groupVersion;
      deltaFloor = nbVersion;
    }

    const nbMeta: NotebookIndexMeta = {
      notebookId: canonicalNbId,
      slug,
      version: nbVersion,
      indexSha256,
      count: sortedRecords.length,
      pages: pageRefs,
      updatedAt: groupUpdatedAt ?? manifestBuiltAt,
    };
    assertNotebookIndexMeta(nbMeta);
    const nbMetaOutFile = join(outDir, `indexes/${slug}/meta.json`);
    mkdirSync(dirname(nbMetaOutFile), { recursive: true });
    writeFileSync(nbMetaOutFile, JSON.stringify(nbMeta, null, 2) + '\n', 'utf8');

    headNotebooks[slug] = {
      slug,
      notebookId: canonicalNbId,
      version: nbVersion,
      indexSha256,
      count: sortedRecords.length,
      pages: pageRefs.length,
      ...(latestDelta ? { latestDelta } : {}),
      deltaFloor,
      updatedAt: groupUpdatedAt ?? manifestBuiltAt,
    };

    // Emit backward-compatible notebook index
    const notebookIndexPath = `indexes/notebooks/${id}.json`;
    const summary: NotebookIndexSummary = {
      notebookId: id,
      label: fileToDisplayName(id.split('.').at(-1) ?? id),
      category: notebookSlugForChunkId(id),
      indexPath: notebookIndexPath,
      version: nbVersion,
      commit: groupCommit,
      updatedAt: groupUpdatedAt,
      builtAt: manifestBuiltAt,
      sha256: sha,
      bytes: bytes.length,
      count: rows.length,
    };
    const notebookIndex: NotebookIndex = {
      ...summary,
      records: sortedRecords,
    };
    assertNotebookIndex(notebookIndex);
    const indexOutFile = join(outDir, notebookIndexPath);
    mkdirSync(dirname(indexOutFile), { recursive: true });
    writeFileSync(indexOutFile, JSON.stringify(notebookIndex, null, 2) + '\n');
    manifestNotebooks.push(summary);
    if (id.startsWith('notebook.') && id !== 'notebook._root') {
      landingNotebooks.push({
        id,
        label: summary.label,
        ...(summary.description ? { description: summary.description } : {}),
        notes: landingNotes,
      });
    }
  }

  passMs.write = Date.now() - tWrite;

  const feedName = 'name' in metadata && typeof metadata.name === 'string' ? metadata.name : undefined;
  const feedDescription = 'description' in metadata && typeof metadata.description === 'string' ? metadata.description : undefined;
  const feedRepoUrl = repositoryLink?.protocol === 'https:' && !repositoryLink.username && !repositoryLink.password ? repositoryLink.href : undefined;
  const isDedicatedFeedRepo = existsSync(join(corpusRoot, 'PUBLISHING.md')) && existsSync(join(corpusRoot, 'README.md'));
  const feedReadmeText = isDedicatedFeedRepo
    ? readFileSync(join(corpusRoot, 'README.md'), 'utf8')
    : buildSubscriberFeedReadme({
        name: feedName ?? 'WOD Wiki Feed',
        description: feedDescription,
        repositoryUrl: feedRepoUrl,
        notebooks: manifestNotebooks.map((nb) => ({
          slug: notebookSlugForChunkId(nb.notebookId) ?? nb.notebookId,
          label: nb.label,
          ...(nb.description ? { description: nb.description } : {}),
          count: nb.count,
        })),
        totalNotes: totalFiles,
      });
  writeFileSync(join(outDir, 'README.md'), feedReadmeText, 'utf8');

  const manifest: SeedManifest = {
    name: feedName,
    description: feedDescription,
    repositoryUrl: feedRepoUrl,
    readmePath: 'README.md',
    schema: SEED_SCHEMA,
    version: gitVersion.version,
    versionLabel: gitVersion.versionLabel,
    commit: gitVersion.commit,
    dirty: gitVersion.dirty,
    builtAt: manifestBuiltAt,
    chunks: manifestChunks,
    notebooks: manifestNotebooks,
  };
  assertSeedManifest(manifest);
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  const manifestSha256 = sha256Hex(manifestBytes);
  writeFileSync(join(outDir, 'manifest.json'), manifestBytes);

  const head: FeedHeadManifest = {
    schema: SEED_SCHEMA,
    feedVersion: gitVersion.version,
    manifestSha256,
    builtAt: manifestBuiltAt,
    notebooks: headNotebooks,
  };
  assertFeedHeadManifest(head);
  writeFileSync(join(outDir, 'head.json'), JSON.stringify(head, null, 2) + '\n');

  const totalBuildMs = Date.now() - t0;
  const reportPath = writeBuildReport(outDir, {
    manifest,
    totalMs: totalBuildMs,
    passMs,
    fileCount: paths.length,
    outDir,
  });

  const landingPath = writeFeedLanding(outDir, {
    manifest,
    totalMs: totalBuildMs,
    passMs,
    fileCount: paths.length,
    notebooks: landingNotebooks,
  });

  return { manifest, outDir, totalFiles, reportPath, landingPath, passMs };
}
