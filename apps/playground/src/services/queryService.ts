/**
 * Query Service Factory — app-side persistence wiring (issue #970, AC 4).
 *
 * Wires the pure `QueryService` from `@bitcobblers/wod-wiki-engine` to the app's
 * IndexedDB stores. The engine package itself is store-free: its default
 * constructor stores are empty stubs, so every app surface imports the
 * singleton (or factory) from here.
 *
 * Unified event store (0.6.36, tickets 003/005): the old FactQueryStore +
 * ResultLogStore seam collapsed into the single EventStore, served by
 * IndexedDBService's `events` store. The content plane (notes / blocks /
 * efforts) is unchanged.
 */

import {
  QueryService,
  buildContextualPageSource,
  buildQueryServiceStoresFromStorage,
  type BuildContextualPageSourceScope,
  type NoteQueryStore,
  type BlockQueryStore,
  type EffortQueryStore,
  type EventStore,
  type IEffort,
} from '@bitcobblers/wod-wiki-engine';
import {
  PageSourceRegistry,
  captureContext,
  civilDateOf,
  civilDateAdd,
  zonedStartOfDay,
  toEventRows,
  type AnyParsedQuery,
  type ParsedRowsQuery,
  type PageSourceEntry,
  type ExecutionContext,
} from '@bitcobblers/wod-wiki-wql';
import { toStoredOutputStatement } from '@bitcobblers/wod-wiki-lang';
import type { IOutputStatement, Note } from '@bitcobblers/wod-wiki-core';
import type { IStorage } from '@bitcobblers/wod-wiki-storage';
import { useActiveRunStore } from '@/stores/activeRunStore';
import { getAppEffortRegistry, hydrateAppEffortRegistry } from '@/services/effortRegistry';
import { storageService, storage, type StorageService } from '@/services/storage';
import { mergeCustomOverridesIntoList } from '@/services/db/mergeCustomOverrides';
import { playgroundFeedCatalogStore } from '@/services/feed/feedCatalog';
import { isNotebookSubscribed } from '@/services/feed/feedSubscriptions';
import { waitForAllPendingNoteSaves } from '@/services/persistence/pendingNoteSaves';
import { flushPendingUnloadResults } from '@/services/resultRecorder';
/**
 * Production effort store: the CompositeEffortRegistry (bundled + user,
 * IndexedDB-backed), lazily constructed on first query. The registry rows
 * are projections of definition notes — one authoritative IEffort shape
 * (lang), re-exported by both engine and wql.
 */
export class RegistryEffortStore implements EffortQueryStore {
  async getAllEfforts(): Promise<IEffort[]> {
    const registry = getAppEffortRegistry();
    if (!registry.isInitialized()) {
      await hydrateAppEffortRegistry(registry);
    }
    return mergeCustomOverridesIntoList(storage, 'effort', [...registry.list()]);
  }
}

/** Unified event store over IndexedDB — the `events` object store (V16).
 *
 *  Wrapped in `coalescingEventStore`: dashboard widgets sharing one resolved
 *  range join ONE in-flight IndexedDB range read instead of each issuing its
 *  own. The wrapper is transparent — every other seam passes through. */
const defaultStores = buildQueryServiceStoresFromStorage(storage, {
  coalesce: true,
  effortStore: new RegistryEffortStore(),
});
export const indexedDbEventStore: EventStore = defaultStores.eventStore!;
export const indexedDbNoteStore: NoteQueryStore = defaultStores.noteStore!;
export const indexedDbBlockStore: BlockQueryStore = defaultStores.blockStore!;

// ─── Page-source datasets (@session / @today) ─────────────────────────────
//
// The registry is populated ONCE per page context — `ensurePageSources` is
// memoized and every production query method awaits it before executing —
// so `@session | :sum{metric:tis}` and `@today | …` pipelines resolve
// in-memory through `QueryServiceStores.datasetStore` and never roundtrip
// the database. `@session` projects the ACTIVE workbench runtime at query
// time (no stale cross-provider runtime); `@today` is the DST-safe civil
// day snapshot: telemetry events plus journal-day notes (junction page
// date first, the note's own domain date as fallback).

export const pageSourceRegistry = new PageSourceRegistry();

const sessionEntry: PageSourceEntry = { events: [], notes: [] };
const todayEntry: PageSourceEntry = { events: [], notes: [] };
pageSourceRegistry.set('@session', sessionEntry);
pageSourceRegistry.set('@today', todayEntry);

/** Project the active workbench runtime's outputs into event rows — the
 *  live `@session` facts and segment outputs. Returns the REGISTRY entry
 *  (mutated in place) so every reader sees the same current projection. */
function projectLiveSession(): PageSourceEntry {
  const { runtime, activeNoteId } = useActiveRunStore.getState();
  const outputs: IOutputStatement[] = runtime?.getOutputStatements() ?? [];
  sessionEntry.notes = [];
  if (outputs.length === 0) {
    sessionEntry.events = [];
    return sessionEntry;
  }
  const resolvedNoteId = activeNoteId ?? '';
  sessionEntry.events = toEventRows(outputs.map(toStoredOutputStatement), {
    noteId: resolvedNoteId,
    resultId: `live:${resolvedNoteId || 'session'}`,
    origin: 'playground',
  });
  return sessionEntry;
}

/** The note's civil day: the first junction page carrying a date wins
 *  (highest container), else the note's own domain date, else its creation
 *  date — every note resolves to exactly one civil day in the captured
 *  timezone (never a raw timestamp comparison). */
function noteCivilDay(
  note: { id: string; date?: number; createdAt: number },
  links: Array<{ pageId: string; position?: number; createdAt: number }>,
  pages: ReadonlyMap<string, { date?: string } | undefined>,
  timeZone: string,
): string {
  const ordered = [...links].sort(
    (a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || a.createdAt - b.createdAt,
  );
  for (const link of ordered) {
    const date = pages.get(link.pageId)?.date;
    if (date) return date;
  }
  return civilDateOf(note.date ?? note.createdAt, timeZone);
}

export async function resolveTodayCandidateNotes(
  today: string,
  start: number,
  end: number,
  timeZone: string,
  deps: { storageService: StorageService; storage: IStorage } = { storageService, storage },
): Promise<Note[]> {
  const { storageService: svc, storage: store } = deps;
  const [dateRangeNotes, todayPages, scheduleItems] = await Promise.all([
    svc.getNotesByDateRange(start, end, { endExclusive: true }),
    store.readonly('page').getAllFromIndex('by-date', today).catch(() => []),
    store.readonly('schedule_items').getAllFromIndex('by-date', today).catch(() => []),
  ]);
  const todayPage = todayPages[0];

  const todayPageLinks = todayPage
    ? await store.readonly('page_notes').getAllFromIndex('by-page', todayPage.id).catch(() => [])
    : [];

  const scheduledTodayNoteIds = new Set(scheduleItems.map((item) => item.noteId));
  const byId = new Map<string, Note>();
  for (const note of dateRangeNotes) byId.set(note.id, note);

  const missingIds = new Set<string>();
  for (const link of todayPageLinks) {
    if (!byId.has(link.noteId)) missingIds.add(link.noteId);
  }
  for (const noteId of scheduledTodayNoteIds) {
    if (!byId.has(noteId)) missingIds.add(noteId);
  }
  if (missingIds.size > 0) {
    const extraNotes = await svc.getNotesByIds([...missingIds]);
    for (const note of extraNotes) byId.set(note.id, note);
  }

  const candidateIds = [...byId.keys()];
  if (candidateIds.length === 0) return [];

  const allCandidateLinkGroups = await store
    .readonly('page_notes')
    .getAllFromIndexMany('by-note', candidateIds)
    .catch(() => []);
  const linksByNote = new Map<string, Array<{ pageId: string; position?: number; createdAt: number }>>();
  const referencedPageIds = new Set<string>();
  for (const group of allCandidateLinkGroups) {
    for (const link of group) {
      referencedPageIds.add(link.pageId);
      const list = linksByNote.get(link.noteId);
      if (list) list.push(link);
      else linksByNote.set(link.noteId, [link]);
    }
  }

  const pages = new Map<string, { date?: string } | undefined>();
  if (todayPage) pages.set(todayPage.id, todayPage);
  const missingPageIds = [...referencedPageIds].filter((id) => !pages.has(id));
  if (missingPageIds.length > 0) {
    const fetchedPages = await store.readonly('page').getMany(missingPageIds).catch(() => []);
    for (const page of fetchedPages) {
      if (page) pages.set(page.id, page);
    }
  }

  const todays: Note[] = [];
  for (const note of byId.values()) {
    if (
      scheduledTodayNoteIds.has(note.id) ||
      noteCivilDay(note, linksByNote.get(note.id) ?? [], pages, timeZone) === today
    ) {
      todays.push(note);
    }
  }
  return todays;
}

async function populatePageSources(ctx: ExecutionContext, gen: number): Promise<void> {
  const today = civilDateOf(ctx.instant, ctx.timeZone);
  const start = zonedStartOfDay(today, ctx.timeZone);
  const end = zonedStartOfDay(civilDateAdd(today, 1), ctx.timeZone);

  const [rangeEvents, todays] = await Promise.all([
    storageService.getEventsByTimeRange(start, end),
    resolveTodayCandidateNotes(today, start, end, ctx.timeZone),
  ]);
  // The store's window query treats the end as inclusive — the civil day
  // is the half-open [local midnight, next local midnight).
  const events = rangeEvents.filter((e) => e.timestamp >= start && e.timestamp < end);

  // A newer page context superseded this population — never let an older
  // snapshot overwrite the registry or release the gate.
  if (gen !== generation) return;
  todayEntry.events = events;
  todayEntry.notes = todays;
  projectLiveSession();
}

let sourcesPromise: Promise<void> | null = null;
let capturedDay: string | null = null;
let generation = 0;
let sourcesReady = false;
const readyListeners = new Set<() => void>();

function notifyReady(): void {
  for (const l of readyListeners) l();
}

function startPopulation(ctx: ExecutionContext, today: string): Promise<void> {
  capturedDay = today;
  const gen = ++generation;
  sourcesPromise = populatePageSources(ctx, gen);
  // Release the gate on settle either way — a failure stays on the cached
  // rejection so child queries surface the real storage error.
  void sourcesPromise.then(
    () => {
      if (gen === generation) markReady();
    },
    () => {
      if (gen === generation) markReady();
    },
  );
  return sourcesPromise;
}

function markReady(): void {
  sourcesReady = true;
  notifyReady();
}

/** Populate the standard page-source datasets once per page context /
 *  civil day — awaited by every production query method BEFORE execution.
 *  Concurrent children coalesce on the in-flight promise; a stored failure
 *  stays on the cached promise so queries surface the real error instead of
 *  silently re-querying a broken store. One captured context drives both
 *  the day key and the snapshot, so a midnight crossing can never split
 *  them. */
export function ensurePageSources(): Promise<void> {
  const ctx = captureContext();
  const today = civilDateOf(ctx.instant, ctx.timeZone);
  if (!sourcesPromise || capturedDay !== today) return startPopulation(ctx, today);
  return sourcesPromise;
}

/** Page-load population: a new page context re-populates (@today may have
 *  changed since the previous page loaded). Resets the first-paint gate so
 *  children wait for the fresh snapshot. */
export function refreshPageSources(): Promise<void> {
  sourcesReady = false;
  const ctx = captureContext();
  const today = civilDateOf(ctx.instant, ctx.timeZone);
  return startPopulation(ctx, today);
}

/** Snapshot/subscribe gate for the first-paint hook — the pure service
 *  module stays React-free so direct runtime imports (page.evaluate smoke
 *  seams) never hit the React preamble. */
export function sourcesReadySnapshot(): boolean {
  return sourcesReady;
}
export function subscribePageSourcesReady(listener: () => void): () => void {
  readyListeners.add(listener);
  return () => {
    readyListeners.delete(listener);
  };
}

/**
 * Production executor: the IndexedDB-wired QueryService with page-source
 * population guaranteed before any query executes — Explorer, dashboards,
 * canvas and note surfaces all go through this one seam.
 */
async function flushPendingDurabilityQueues(): Promise<void> {
  await Promise.all([waitForAllPendingNoteSaves(), flushPendingUnloadResults()]);
}

function queryUsesStandardPageSources(
  rawOrParsed: string | AnyParsedQuery | ParsedRowsQuery,
): boolean {
  if (typeof rawOrParsed === 'string') {
    return /@(?:today|session)\b/i.test(rawOrParsed);
  }
  if ('source' in rawOrParsed && rawOrParsed.source?.kind === 'dataset') {
    const name = rawOrParsed.source.name.toLowerCase();
    return name === '@today' || name === '@session';
  }
  if ('raw' in rawOrParsed && typeof rawOrParsed.raw === 'string') {
    return /@(?:today|session)\b/i.test(rawOrParsed.raw);
  }
  return false;
}

class PlaygroundQueryService extends QueryService {
  override async runQuery(raw: string, options?: Parameters<QueryService['runQuery']>[1]) {
    if (queryUsesStandardPageSources(raw)) {
      await Promise.all([flushPendingDurabilityQueues(), ensurePageSources()]);
    } else {
      await flushPendingDurabilityQueues();
    }
    return super.runQuery(raw, options);
  }
  override async runPipeline(queryText: string, options?: Parameters<QueryService['runPipeline']>[1]) {
    if (queryUsesStandardPageSources(queryText)) {
      await Promise.all([flushPendingDurabilityQueues(), ensurePageSources()]);
    } else {
      await flushPendingDurabilityQueues();
    }
    return super.runPipeline(queryText, options);
  }
  override async runFind(parsed: Parameters<QueryService['runFind']>[0], options?: Parameters<QueryService['runFind']>[1]) {
    if (queryUsesStandardPageSources(parsed)) {
      await Promise.all([flushPendingDurabilityQueues(), ensurePageSources()]);
    } else {
      await flushPendingDurabilityQueues();
    }
    return super.runFind(parsed, options);
  }
  override async runRows(parsed: Parameters<QueryService['runRows']>[0], options?: Parameters<QueryService['runRows']>[1]) {
    if (queryUsesStandardPageSources(parsed)) {
      await Promise.all([flushPendingDurabilityQueues(), ensurePageSources()]);
    } else {
      await flushPendingDurabilityQueues();
    }
    return super.runRows(parsed, options);
  }
  override async run(parsed: Parameters<QueryService['run']>[0], options?: Parameters<QueryService['run']>[1]) {
    if (queryUsesStandardPageSources(parsed)) {
      await Promise.all([flushPendingDurabilityQueues(), ensurePageSources()]);
    } else {
      await flushPendingDurabilityQueues();
    }
    return super.run(parsed, options);
  }
}

let contextualPageSources: Map<string, PageSourceEntry> | null = null;
let contextualScopeGeneration = 0;

/**
 * Populate historical `@session`, `@block`, `@notebook`, and `@note` page
 * datasets for `/results/:sessionId` and workout-bound dashboards.
 */
export async function setContextualPageSources(
  scope: BuildContextualPageSourceScope,
): Promise<Map<string, PageSourceEntry>> {
  const gen = ++contextualScopeGeneration;
  const built = await buildContextualPageSource(storage, scope);
  if (gen === contextualScopeGeneration) {
    contextualPageSources = built as Map<string, PageSourceEntry>;
  }
  return built as Map<string, PageSourceEntry>;
}

/** Clear historical contextual datasets on route exit. */
export function clearContextualPageSources(): void {
  contextualScopeGeneration += 1;
  contextualPageSources = null;
}

export function getContextualPageSources(): ReadonlyMap<string, PageSourceEntry> | undefined {
  return contextualPageSources ?? undefined;
}

export function createQueryService(): QueryService {
  const stores = buildQueryServiceStoresFromStorage(storage, {
    coalesce: true,
    effortStore: new RegistryEffortStore(),
    feedCatalogStore: playgroundFeedCatalogStore,
    datasetStore: {
      getDataset: (name) => {
        if (name === '@session') {
          return projectLiveSession() ?? contextualPageSources?.get('@session');
        }
        return contextualPageSources?.get(name) ?? pageSourceRegistry.getDataset(name);
      },
    },
    isNotebookSubscribed: (feedId, chunkId) => isNotebookSubscribed(feedId, chunkId),
  });
  return new PlaygroundQueryService(stores);
}

/**
 * App-wide singleton — the replacement for the engine package's old
 * `queryService` default export, now wired to IndexedDB.
 */
export const queryService = createQueryService();

/** Playground-facing alias. */
export const createPlaygroundQueryService = createQueryService;
