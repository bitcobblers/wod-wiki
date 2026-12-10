import { blockContentId, parseDocumentSections, validateNoteBlocks, type OverridePropertyKind } from '@bitcobblers/wod-wiki-core';
import {
  SEED_REGISTERED_WIDGETS,
  SEED_SCHEMA,
  isSupportedSeedSchema,
  type FeedHeadManifest,
  type FeedHeadNotebookDigest,
  type NotebookIndex,
  type NotebookIndexDelta,
  type NotebookIndexMeta,
  type NotebookIndexPage,
  type NotebookIndexPageRef,
  type NotebookIndexSummary,
  type NotebookOverrideEntry,
  type SeedManifest,
  type SeedMetricValue,
  type SeedRecordRef,
  type SeedRecordVersionRef,
  type SeedRow,
  type SeedStatementSummary,
} from './contract';

const OVERRIDE_PROPERTY_KINDS: ReadonlySet<string> = new Set(['effort', 'equipment', 'tag', 'tag-type']);

function validateOverrideCounts(raw: unknown): Partial<Record<OverridePropertyKind, number>> | undefined {
  if (raw === undefined) return undefined;
  if (!object(raw)) throw new Error('seed manifest failed shape validation: invalid overrideCounts');
  const out: Partial<Record<OverridePropertyKind, number>> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!OVERRIDE_PROPERTY_KINDS.has(k) || !nonnegative(v)) {
      throw new Error('seed manifest failed shape validation: invalid overrideCounts');
    }
    out[k as OverridePropertyKind] = v;
  }
  return out;
}

function validateNotebookOverrides(raw: unknown): NotebookOverrideEntry[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) throw new Error('notebook index failed shape validation: invalid overrides');
  const out: NotebookOverrideEntry[] = [];
  for (const item of raw) {
    if (
      !object(item) ||
      typeof item.kind !== 'string' ||
      !OVERRIDE_PROPERTY_KINDS.has(item.kind) ||
      typeof item.slug !== 'string' ||
      !item.slug.trim() ||
      typeof item.label !== 'string' ||
      typeof item.rawContent !== 'string' ||
      (item.sha256 !== undefined && typeof item.sha256 !== 'string')
    ) {
      throw new Error('notebook index failed shape validation: invalid override entry');
    }
    out.push({
      kind: item.kind as OverridePropertyKind,
      slug: item.slug.trim().toLowerCase(),
      label: item.label,
      rawContent: item.rawContent,
      ...(typeof item.sha256 === 'string' ? { sha256: item.sha256 } : {}),
    });
  }
  return out;
}

function object(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value); }
function positive(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0; }
function nonnegative(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0; }
function finite(value: unknown): value is number { return typeof value === 'number' && Number.isFinite(value); }
function isStringArray(value: unknown): value is string[] { return Array.isArray(value) && value.every((item) => typeof item === 'string'); }
function isIsoDateString(value: unknown): value is string { return typeof value === 'string' && Number.isFinite(Date.parse(value)); }

function isSafeRelativePath(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !value.startsWith('/') && !value.split('/').includes('..');
}

function isSafeRawUrlOrPath(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password;
    } catch {
      return false;
    }
  }
  return isSafeRelativePath(value);
}

export function assertSeedManifest(value: unknown): SeedManifest {
  if (!object(value)) throw new Error('Incompatible seed schema; rebuild seed artifacts');
  const hasNotebooks = Array.isArray(value.notebooks);
  if (value.schema === undefined) {
    if (!hasNotebooks) throw new Error('Incompatible seed schema; rebuild seed artifacts');
  } else if (!positive(value.schema) || (!isSupportedSeedSchema(value.schema) && !hasNotebooks)) {
    throw new Error('Incompatible seed schema; rebuild seed artifacts');
  }

  const normalizedSchema = value.schema === undefined ? SEED_SCHEMA : (value.schema as number);
  const normalizedVersion =
    value.version === undefined && hasNotebooks
      ? 1
      : value.version;
  const normalizedBuiltAt =
    value.builtAt === undefined && hasNotebooks
      ? new Date(0).toISOString()
      : value.builtAt;
  const normalizedChunks =
    value.chunks === undefined && hasNotebooks
      ? []
      : value.chunks;

  if (
    !nonnegative(normalizedVersion) ||
    typeof normalizedBuiltAt !== 'string' ||
    !Number.isFinite(Date.parse(normalizedBuiltAt)) ||
    !Array.isArray(normalizedChunks)
  ) {
    throw new Error('seed manifest failed shape validation');
  }

  for (const key of ['versionLabel', 'commit', 'name', 'description']) {
    if (value[key] !== undefined && typeof value[key] !== 'string') throw new Error('invalid seed manifest metadata');
  }
  if (value.repositoryUrl !== undefined && (typeof value.repositoryUrl !== 'string' || !/^https:\/\//.test(value.repositoryUrl) || new URL(value.repositoryUrl).username || new URL(value.repositoryUrl).password)) {
    throw new Error('invalid seed repository URL');
  }
  if (value.readmePath !== undefined && !isSafeRelativePath(value.readmePath)) {
    throw new Error('invalid seed manifest metadata');
  }
  if (value.dirty !== undefined && typeof value.dirty !== 'boolean') throw new Error('invalid seed manifest metadata');
  for (const key of ['indexBytes', 'chunkBytes']) {
    if (value[key] !== undefined && !nonnegative(value[key])) throw new Error('invalid seed manifest metadata');
  }

  const ids = new Set<string>(), paths = new Set<string>();
  for (const chunk of normalizedChunks) {
    if (!object(chunk) || typeof chunk.id !== 'string' || !chunk.id || typeof chunk.path !== 'string' || !/^chunks\/[a-zA-Z0-9._-]+\.json$/.test(chunk.path) || typeof chunk.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(chunk.sha256) || !nonnegative(chunk.bytes) || !nonnegative(chunk.count) || (chunk.kind !== undefined && chunk.kind !== 'notes') || ids.has(chunk.id) || paths.has(chunk.path)) {
      throw new Error('seed manifest failed shape validation');
    }
    ids.add(chunk.id); paths.add(chunk.path);
  }

  let normalizedNotebooks: NotebookIndexSummary[] | undefined;
  if (value.notebooks !== undefined) {
    if (!Array.isArray(value.notebooks)) throw new Error('seed manifest failed shape validation');
    normalizedNotebooks = [];
    for (const nb of value.notebooks) {
      if (
        !object(nb) ||
        typeof nb.notebookId !== 'string' ||
        !nb.notebookId ||
        typeof nb.label !== 'string' ||
        !nonnegative(nb.count) ||
        !isSafeRawUrlOrPath(nb.indexPath)
      ) {
        throw new Error('seed manifest failed shape validation');
      }
      if ('records' in nb && Array.isArray((nb as Record<string, unknown>).records)) {
        throw new Error('seed manifest failed shape validation: manifest.notebooks must not contain inline records');
      }
      if (nb.version !== undefined && !nonnegative(nb.version)) throw new Error('seed manifest failed shape validation');
      if (nb.commit !== undefined && typeof nb.commit !== 'string') throw new Error('seed manifest failed shape validation');
      if (nb.builtAt !== undefined && typeof nb.builtAt !== 'string') throw new Error('seed manifest failed shape validation');
      if (nb.sha256 !== undefined && typeof nb.sha256 !== 'string') throw new Error('seed manifest failed shape validation');
      if (nb.bytes !== undefined && !nonnegative(nb.bytes)) throw new Error('seed manifest failed shape validation');
      if (nb.indexBytes !== undefined && !nonnegative(nb.indexBytes)) throw new Error('seed manifest failed shape validation');
      if (nb.chunkBytes !== undefined && !nonnegative(nb.chunkBytes)) throw new Error('seed manifest failed shape validation');
      if (nb.overrideCount !== undefined && !nonnegative(nb.overrideCount)) throw new Error('seed manifest failed shape validation');
      const overrideCounts = validateOverrideCounts(nb.overrideCounts);

      normalizedNotebooks.push({
        ...(nb as unknown as NotebookIndexSummary),
        version: (nb.version as number | undefined) ?? normalizedVersion,
        commit: (nb.commit as string | undefined) ?? '',
        builtAt: (nb.builtAt as string | undefined) ?? normalizedBuiltAt,
        sha256: (nb.sha256 as string | undefined) ?? '',
        bytes: (nb.bytes as number | undefined) ?? (nb.indexBytes as number | undefined) ?? 0,
        ...(overrideCounts !== undefined ? { overrideCounts } : {}),
      });
    }
  }

  return {
    ...(value as unknown as SeedManifest),
    schema: normalizedSchema,
    version: normalizedVersion,
    builtAt: normalizedBuiltAt,
    chunks: normalizedChunks as SeedManifest['chunks'],
    ...(normalizedNotebooks !== undefined ? { notebooks: normalizedNotebooks } : {}),
  };
}

function validateSeedMetricValue(raw: unknown, errPrefix: string): SeedMetricValue {
  if (
    !object(raw) ||
    typeof raw.type !== 'string' ||
    !raw.type.trim() ||
    (typeof raw.value === 'number' ? !Number.isFinite(raw.value) : typeof raw.value !== 'string') ||
    (raw.unit !== undefined && typeof raw.unit !== 'string')
  ) {
    throw new Error(`${errPrefix}: invalid statement metric`);
  }
  return raw as unknown as SeedMetricValue;
}

function validateSeedStatementSummary(raw: unknown, errPrefix: string): SeedStatementSummary {
  if (
    !object(raw) ||
    typeof raw.blockId !== 'string' ||
    !raw.blockId ||
    (raw.effort !== undefined && typeof raw.effort !== 'string') ||
    (raw.equipment !== undefined && !isStringArray(raw.equipment)) ||
    (raw.rounds !== undefined && (!finite(raw.rounds) || raw.rounds < 0)) ||
    (raw.timer !== undefined && typeof raw.timer !== 'string')
  ) {
    throw new Error(`${errPrefix}: invalid statement summary`);
  }
  if (raw.metrics !== undefined) {
    if (!Array.isArray(raw.metrics)) throw new Error(`${errPrefix}: invalid statement metrics`);
    for (const metric of raw.metrics) {
      validateSeedMetricValue(metric, errPrefix);
    }
  }
  return raw as unknown as SeedStatementSummary;
}

function validateSeedRecordVersionRef(raw: unknown, errPrefix: string): SeedRecordVersionRef {
  if (
    !object(raw) ||
    !nonnegative(raw.version) ||
    (raw.commit !== undefined && typeof raw.commit !== 'string') ||
    typeof raw.sha256 !== 'string' ||
    !raw.sha256 ||
    !isSafeRelativePath(raw.recordPath) ||
    (raw.savedAt !== undefined && !finite(raw.savedAt))
  ) {
    throw new Error(`${errPrefix}: invalid record version ref`);
  }
  return raw as unknown as SeedRecordVersionRef;
}

function validateSeedRecordRef(r: unknown, errPrefix: string): SeedRecordRef {
  if (
    !object(r) ||
    typeof r.uuid !== 'string' ||
    !r.uuid ||
    !isSafeRelativePath(r.path)
  ) {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  const hasRecordPath = r.recordPath !== undefined;
  const hasRawUrl = r.rawUrl !== undefined;
  const hasMdPath = /\.md$/i.test(r.path);
  if (hasRecordPath && !isSafeRelativePath(r.recordPath)) {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  if (hasRawUrl && !isSafeRawUrlOrPath(r.rawUrl)) {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  if (!hasRecordPath && !hasRawUrl && !hasMdPath) {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  if (r.commit !== undefined && typeof r.commit !== 'string') {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  if (r.version !== undefined && !nonnegative(r.version)) {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  if (r.sha256 !== undefined && typeof r.sha256 !== 'string') {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  if (r.title !== undefined && typeof r.title !== 'string') {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  if (r.date !== undefined && !finite(r.date)) {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  if (r.type !== undefined && (typeof r.type !== 'string' || !r.type.trim())) {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  if (r.tags !== undefined && !isStringArray(r.tags)) {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  if (r.efforts !== undefined && !isStringArray(r.efforts)) {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  if (r.equipment !== undefined && !isStringArray(r.equipment)) {
    throw new Error(`${errPrefix}: invalid record ref`);
  }
  if (r.statements !== undefined) {
    if (!Array.isArray(r.statements)) throw new Error(`${errPrefix}: invalid record ref`);
    for (const stmt of r.statements) {
      validateSeedStatementSummary(stmt, errPrefix);
    }
  }
  if (r.versions !== undefined) {
    if (!Array.isArray(r.versions)) throw new Error(`${errPrefix}: invalid record ref`);
    for (const ver of r.versions) {
      validateSeedRecordVersionRef(ver, errPrefix);
    }
  }

  return {
    ...(r as unknown as SeedRecordRef),
    commit: (r.commit as string | undefined) ?? '',
    version: (r.version as number | undefined) ?? 1,
    sha256: (r.sha256 as string | undefined) ?? '',
  };
}

export function assertSeedRecordRef(value: unknown): SeedRecordRef {
  return validateSeedRecordRef(value, 'seed record ref failed shape validation');
}

export function assertNotebookIndex(value: unknown): NotebookIndex {
  if (!object(value)) throw new Error('notebook index failed shape validation');
  if (
    typeof value.notebookId !== 'string' ||
    !value.notebookId ||
    typeof value.label !== 'string' ||
    !value.label ||
    !isSafeRawUrlOrPath(value.indexPath) ||
    !nonnegative(value.count) ||
    !Array.isArray(value.records)
  ) {
    throw new Error('notebook index failed shape validation: missing required index summary or records');
  }
  if (value.version !== undefined && !nonnegative(value.version)) throw new Error('notebook index failed shape validation: missing required index summary or records');
  if (value.commit !== undefined && typeof value.commit !== 'string') throw new Error('notebook index failed shape validation: missing required index summary or records');
  if (value.builtAt !== undefined && typeof value.builtAt !== 'string') throw new Error('notebook index failed shape validation: missing required index summary or records');
  if (value.sha256 !== undefined && typeof value.sha256 !== 'string') throw new Error('notebook index failed shape validation: missing required index summary or records');
  if (value.bytes !== undefined && !nonnegative(value.bytes)) throw new Error('notebook index failed shape validation: missing required index summary or records');
  if (value.overrideCount !== undefined && !nonnegative(value.overrideCount)) throw new Error('notebook index failed shape validation: invalid overrideCount');
  const overrideCounts = validateOverrideCounts(value.overrideCounts);
  const overrides = validateNotebookOverrides(value.overrides);

  const normalizedRecords: SeedRecordRef[] = value.records.map((r) =>
    validateSeedRecordRef(r, 'notebook index failed shape validation'),
  );

  return {
    ...(value as unknown as NotebookIndex),
    version: (value.version as number | undefined) ?? 1,
    commit: (value.commit as string | undefined) ?? '',
    builtAt: (value.builtAt as string | undefined) ?? new Date(0).toISOString(),
    sha256: (value.sha256 as string | undefined) ?? '',
    bytes: (value.bytes as number | undefined) ?? 0,
    records: normalizedRecords,
    ...(overrideCounts !== undefined ? { overrideCounts } : {}),
    ...(overrides !== undefined ? { overrides } : {}),
  };
}

export function assertFeedHeadManifest(value: unknown): FeedHeadManifest {
  if (!object(value)) throw new Error('feed head manifest failed shape validation');
  if (!isSupportedSeedSchema(value.schema)) {
    throw new Error('Incompatible feed head schema; rebuild seed artifacts');
  }
  if (
    !nonnegative(value.feedVersion) ||
    !isIsoDateString(value.builtAt) ||
    !object(value.notebooks) ||
    (value.manifestSha256 !== undefined && (typeof value.manifestSha256 !== 'string' || !value.manifestSha256))
  ) {
    throw new Error('feed head manifest failed shape validation');
  }
  if (value.capabilities !== undefined) {
    if (!Array.isArray(value.capabilities) || !value.capabilities.every((cap) => cap === 'dynamic-delta')) {
      throw new Error('feed head manifest failed shape validation: invalid capabilities');
    }
  }

  const notebooks: Record<string, FeedHeadNotebookDigest> = {};
  for (const [key, digest] of Object.entries(value.notebooks)) {
    if (
      !key.trim() ||
      !object(digest) ||
      typeof digest.slug !== 'string' ||
      !digest.slug.trim() ||
      typeof digest.notebookId !== 'string' ||
      !digest.notebookId.trim() ||
      !nonnegative(digest.version) ||
      typeof digest.indexSha256 !== 'string' ||
      !digest.indexSha256 ||
      !nonnegative(digest.count) ||
      (digest.overridesSha256 !== undefined && (typeof digest.overridesSha256 !== 'string' || !digest.overridesSha256)) ||
      (digest.pages !== undefined && !nonnegative(digest.pages)) ||
      (digest.latestDelta !== undefined && !isSafeRawUrlOrPath(digest.latestDelta)) ||
      (digest.deltaFloor !== undefined && !nonnegative(digest.deltaFloor)) ||
      (digest.updatedAt !== undefined && !isIsoDateString(digest.updatedAt))
    ) {
      throw new Error('feed head manifest failed shape validation: invalid notebook digest');
    }
    notebooks[key] = digest as unknown as FeedHeadNotebookDigest;
  }

  return {
    ...(value as unknown as FeedHeadManifest),
    notebooks,
  };
}

export function assertNotebookIndexMeta(value: unknown): NotebookIndexMeta {
  if (
    !object(value) ||
    typeof value.notebookId !== 'string' ||
    !value.notebookId.trim() ||
    typeof value.slug !== 'string' ||
    !value.slug.trim() ||
    !nonnegative(value.version) ||
    typeof value.indexSha256 !== 'string' ||
    !value.indexSha256 ||
    !nonnegative(value.count) ||
    !Array.isArray(value.pages) ||
    (value.overridesSha256 !== undefined && (typeof value.overridesSha256 !== 'string' || !value.overridesSha256)) ||
    (value.updatedAt !== undefined && !isIsoDateString(value.updatedAt))
  ) {
    throw new Error('notebook index meta failed shape validation');
  }

  const pageNumbers = new Set<number>();
  const pagePaths = new Set<string>();
  const pages: NotebookIndexPageRef[] = [];
  for (const page of value.pages) {
    if (
      !object(page) ||
      !nonnegative(page.page) ||
      !isSafeRelativePath(page.path) ||
      typeof page.sha256 !== 'string' ||
      !page.sha256 ||
      !nonnegative(page.count) ||
      (page.bytes !== undefined && !nonnegative(page.bytes)) ||
      pageNumbers.has(page.page) ||
      pagePaths.has(page.path)
    ) {
      throw new Error('notebook index meta failed shape validation: invalid page ref');
    }
    pageNumbers.add(page.page);
    pagePaths.add(page.path);
    pages.push(page as unknown as NotebookIndexPageRef);
  }

  const overrides = validateNotebookOverrides(value.overrides);
  return {
    ...(value as unknown as NotebookIndexMeta),
    pages,
    ...(overrides !== undefined ? { overrides } : {}),
  };
}

export function assertNotebookIndexPage(value: unknown): NotebookIndexPage {
  if (
    !object(value) ||
    typeof value.notebookId !== 'string' ||
    !value.notebookId.trim() ||
    !nonnegative(value.page) ||
    (value.sha256 !== undefined && (typeof value.sha256 !== 'string' || !value.sha256)) ||
    !Array.isArray(value.records)
  ) {
    throw new Error('notebook index page failed shape validation');
  }
  const records = value.records.map((r) =>
    validateSeedRecordRef(r, 'notebook index page failed shape validation'),
  );
  return {
    ...(value as unknown as NotebookIndexPage),
    records,
  };
}

export function assertNotebookIndexDelta(value: unknown): NotebookIndexDelta {
  if (
    !object(value) ||
    typeof value.notebookId !== 'string' ||
    !value.notebookId.trim() ||
    !nonnegative(value.fromVersion) ||
    !nonnegative(value.toVersion) ||
    value.toVersion < value.fromVersion ||
    !isIsoDateString(value.builtAt) ||
    !Array.isArray(value.upsert) ||
    !Array.isArray(value.remove)
  ) {
    throw new Error('notebook index delta failed shape validation');
  }
  const upsert = value.upsert.map((r) =>
    validateSeedRecordRef(r, 'notebook index delta failed shape validation'),
  );
  for (const id of value.remove) {
    if (typeof id !== 'string' || !id.trim()) {
      throw new Error('notebook index delta failed shape validation: invalid remove id');
    }
  }
  const overrides = validateNotebookOverrides(value.overrides);
  return {
    ...(value as unknown as NotebookIndexDelta),
    upsert,
    ...(overrides !== undefined ? { overrides } : {}),
  };
}

function assertTelemetry(row: Record<string, unknown>, blockIndex: unknown[]): void {
  if (row.telemetry === undefined) return;
  if (!object(row.telemetry) || !Array.isArray(row.telemetry.sessions) || !Array.isArray(row.telemetry.events)) throw new Error('invalid seed telemetry');
  const sessions = new Map<string, Record<string, unknown>>();
  for (const session of row.telemetry.sessions) {
    if (!object(session) || typeof session.id !== 'string' || !session.id || sessions.has(session.id)
      || typeof session.noteId !== 'string' || !session.noteId || (typeof row.uuid === 'string' && session.noteId !== row.uuid)
      || typeof session.blockId !== 'string' || !positive(session.blockVersion) || typeof session.blockContentId !== 'string'
      || !finite(session.startTime) || !finite(session.endTime) || !finite(session.duration)
      || typeof session.completed !== 'boolean' || !finite(session.createdAt)) throw new Error('invalid seed session');
    const projection = blockIndex.find((candidate: unknown) => object(candidate) && candidate.blockId === session.blockId);
    if (!object(projection) || projection.dataType !== 'wod' || projection.blockVersion !== session.blockVersion
      || projection.blockContentId !== session.blockContentId) throw new Error('orphan or incompatible seed session pin');
    sessions.set(session.id, session);
  }
  const eventIds = new Set<string>();
  for (const event of row.telemetry.events) {
    if (!object(event) || typeof event.id !== 'string' || !event.id || eventIds.has(event.id)
      || typeof event.resultId !== 'string' || typeof event.noteId !== 'string'
      || !finite(event.timestamp) || (event.grain !== 'event' && event.grain !== 'summary')
      || typeof event.outputType !== 'string' || !Array.isArray(event.metrics)
      || !event.metrics.every((metric) => object(metric) && typeof metric.type === 'string')
      || (event.grain === 'summary' && event.metrics.length !== 1)) throw new Error('invalid seed event');
    const session = sessions.get(event.resultId);
    if (!session || event.noteId !== session.noteId || event.blockId !== session.blockId
      || event.blockVersion !== session.blockVersion || event.blockContentId !== session.blockContentId) {
      throw new Error('orphan or incompatible seed event identity');
    }
    eventIds.add(event.id);
  }
}

export function assertSeedRows(value: unknown): SeedRow[] {
  if (!Array.isArray(value)) throw new Error('seed chunk is not an array');
  const paths = new Set<string>();
  for (const row of value) {
    if (!object(row) || typeof row.path !== 'string' || !row.path || row.path.startsWith('/') || row.path.split('/').includes('..') || paths.has(row.path) || typeof row.content !== 'string' || !object(row.blocks) || !Array.isArray(row.blockIndex) || !Array.isArray(row.blockEfforts) || !Array.isArray(row.blockEquipment)) throw new Error('seed chunk row failed shape validation');
    paths.add(row.path);
    for (const [id, block] of Object.entries(row.blocks)) {
      if (!object(block) || block.id !== id || !id || block.version !== 1 || block.sourceRevision !== 1 || !nonnegative(block.from) || !positive(block.to) || block.from >= block.to || block.to > row.content.length || !['wod', 'query', 'widget', 'embed'].includes(String(block.kind)) || (block.kind === 'wod' ? !['time', 'log'].includes(String(block.dialect)) : block.dialect !== undefined) || (block.sport !== undefined && typeof block.sport !== 'string')) throw new Error('invalid seed block range or revision');
    }
    validateNoteBlocks(row.content, row.blocks as SeedRow['blocks'], 1, { registeredWidgets: SEED_REGISTERED_WIDGETS });
    const indexed = new Set<string>();
    const sections = parseDocumentSections(row.content, { registeredWidgets: SEED_REGISTERED_WIDGETS });
    for (const projection of row.blockIndex) {
      if (!object(projection) || typeof projection.blockId !== 'string') throw new Error('invalid seed projection');
      const block = row.blocks[projection.blockId];
      if (!object(block) || indexed.has(projection.blockId) || typeof projection.id !== 'string' || typeof projection.noteId !== 'string' || projection.id !== `${projection.noteId}:${projection.blockId}` || projection.blockVersion !== 1 || projection.sourceRevision !== 1 || projection.from !== block.from || projection.to !== block.to || projection.dataType !== block.kind || projection.rawContent !== row.content.slice(Number(block.from), Number(block.to)) || typeof projection.noteTitle !== 'string' || typeof projection.createdAt !== 'number' || !Number.isFinite(projection.createdAt) || projection.sourcePath !== row.path || projection.isStatic !== true) throw new Error('orphan or incompatible seed projection');
      if ('segmentId' in projection || 'segmentVersion' in projection) throw new Error('incompatible seed projection');
      for (const key of ['sourceId', 'routeId', 'blockContentId']) if (projection[key] !== undefined && typeof projection[key] !== 'string') throw new Error('invalid seed projection metadata');
      if (projection.position !== undefined && !nonnegative(projection.position)) throw new Error('invalid seed projection position');
      if (block.kind === 'wod') {
        const section = sections.find((s) => s.from === block.from && s.to === block.to);
        if (projection.blockContentId !== blockContentId(section?.scriptBlock?.content ?? row.content.slice(Number(block.from), Number(block.to)))) throw new Error('invalid seed workout fingerprint');
      } else if (projection.blockContentId !== undefined) throw new Error('non-workout seed fingerprint');
      indexed.add(projection.blockId);
    }
    if (indexed.size !== Object.keys(row.blocks).length) throw new Error('missing actionable seed projection');
    const links = new Set<string>();
    for (const link of row.blockEfforts) {
      if (!object(link) || typeof link.blockId !== 'string' || typeof link.noteId !== 'string' || typeof link.effortSlug !== 'string' || !link.effortSlug) throw new Error('invalid seed effort identity');
      const block = row.blocks[link.blockId];
      if (link.id !== `${link.noteId}:${link.blockId}:${link.effortSlug}` || links.has(String(link.id)) || !object(block) || block.kind !== 'wod' || !indexed.has(link.blockId) || link.sourcePath !== row.path || link.isStatic !== true || typeof link.createdAt !== 'number') throw new Error('orphan or incompatible seed effort link');
      const projection = row.blockIndex.find((p: unknown) => object(p) && p.blockId === link.blockId);
      if (!object(projection) || link.noteId !== projection.noteId || link.blockContentId !== projection.blockContentId || !Number.isFinite(link.createdAt)) throw new Error('invalid seed effort metadata');
      links.add(String(link.id));
    }
    const equipmentLinks = new Set<string>();
    for (const link of row.blockEquipment) {
      if (!object(link) || typeof link.blockId !== 'string' || typeof link.noteId !== 'string' || typeof link.equipmentSlug !== 'string' || !link.equipmentSlug) throw new Error('invalid seed equipment identity');
      const block = row.blocks[link.blockId];
      if (link.id !== `${link.noteId}:${link.blockId}:${link.equipmentSlug}` || equipmentLinks.has(String(link.id)) || !object(block) || block.kind !== 'wod' || !indexed.has(link.blockId) || link.sourcePath !== row.path || link.isStatic !== true || typeof link.createdAt !== 'number') throw new Error('orphan or incompatible seed equipment link');
      const projection = row.blockIndex.find((p: unknown) => object(p) && p.blockId === link.blockId);
      if (!object(projection) || link.noteId !== projection.noteId || link.blockContentId !== projection.blockContentId || !Number.isFinite(link.createdAt)) throw new Error('invalid seed equipment metadata');
      equipmentLinks.add(String(link.id));
    }
    assertTelemetry(row, row.blockIndex);
  }
  return value as SeedRow[];
}

export function assertSeedRow(value: unknown): SeedRow {
  return assertSeedRows([value])[0];
}
