import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { v7 as uuidv7 } from 'uuid'
import { Button } from "@bitcobblers/wod-wiki-ui/primitives";
import { CalendarCard } from '@/components/atoms/CalendarCard'
import { JournalPageShell } from '@/panels/page-shells'
import { NoteEditor } from '@/components/organisms/editor/NoteEditor'
import { EditorErrorBoundary } from '@/components/organisms/editor/EditorErrorBoundary'
import { BlockHistory } from '@/components/organisms/editor/BlockHistory'
import { useNoteDraft, waitForPendingNoteSave } from '../hooks/useNoteDraft'
import { isColdSettlementActive, useColdRouteResolution } from '../hooks/useColdRouteResolution'
import { useNav, useNoteL1Zone } from '../nav/NavContext'
import { IndexedDBContentProvider } from '@/services/content/IndexedDBContentProvider'
import { storageService } from '@/services/storage'
import { notebookService } from '@/services/NotebookService'
import { useWodHost } from '../host/WodHostContext'
import { usePageSourcesReady } from '@/hooks/usePageSourcesReady'
import { queryService, refreshPageSources } from '@/services/queryService'
import { dayPath, notePath, pagePath, parseNotebookSubroute, ROUTE_PATTERNS } from '../lib/routes'
import { appendWidget, notebookOriginOfItem, resolveEntityScope } from '@bitcobblers/wod-wiki-wql'
import { isHiddenSystemNotebook, isNoteEditable, isUserVisibleNotebookTarget, notebookSlugFromId, type Note, type NoteRevision, type ScheduleItem } from '@bitcobblers/wod-wiki-core'
import { journalSchedule, subscribeSchedule } from '../services/journalSchedule'
import { parseRemoteNoteId } from '@bitcobblers/wod-wiki-engine'
import {
  ForkToMyNotesDialog,
  PublicationPill,
  WorkoutSessionsList,
  resolveOwnershipPresentation,
} from '@/components/molecules/PublicationPill'
import {
  lookupRemoteRecord,
  resolveRemoteWorkout,
} from '@/services/feed/feedCatalog'
import { enqueueLazyBodySync } from '@/services/feed/lazySyncQueue'
import { feedSourceById } from '@/services/feed/feedSources'
import { captureStoredRun } from '@/services/runCapture'
import { toast } from '@/hooks/use-toast'
import { BookOpen, Eye, GitFork, Pencil, Play, RefreshCw } from 'lucide-react'
import { resolveNotePropertyStack } from '@/app/editor/runtimeTimerModel'
import { preloadScopedEditorCatalog } from '@/app/editor/noteEditorServices'
import { WidgetComposerDialog } from '../views/dashboards/WidgetComposerDialog'
import { HaltedRunNotice } from '@/components/organisms/editor/RuntimeTimerPanel'
import { slugifyRoute } from '../components/organisms/journal/CreateJournalNoteDialog'
import { localDateKey } from '@/lib/dateFormat'
import type { HistoryRecord } from '@/types/history'
import type { NoteBlock, Session } from '@/types/storage'

const EMPTY_BLOCKS: Record<string, NoteBlock> = {}
import { onResultSaved } from '@/services/resultRecorder'
import { launchCapturedWorkoutRun } from '../lib/launchWorkoutRun'
import type { ScriptBlock } from '@/components/Editor/types'
import { useNotePageNav } from './shared/useNotePageNav'
import { useNoteActions } from './shared/useNoteActions'
import { TEST_IDS } from '@/lib/testIds'
import { deriveNoteTitle } from '@/lib/noteTitle'
import { useNotebookTitlesVersion } from '@/lib/notebookTitleStore'
import { useEnsureNotebookTitle } from '../hooks/useEnsureNotebookTitle'
import { PageActions } from './shared/PageActions'
import {
  ChangedSinceRunBanner,
  NoteContextNav,
  OfflineIndexedSummaryCard,
  isLazyBodyStale,
  loadIndexedSummaryMetadata,
  needsLazyBodyHydration,
  noteOwnership,
  provenanceLink,
  revisionLinks,
  useJournalEntryDates,
  useNoteContextLinks,
  versionedProvenanceLink,
  type ContextNoteLink,
  type IndexedSummaryData,
} from './shared/noteContextLinks'
import type { NoteHelpfulAction } from './shared/useNotePageNav'
const contentProvider = new IndexedDBContentProvider()

function noteToHistoryRecord(
  note: Note,
  canonicalId?: string,
  seedOrigin: HistoryRecord['seedOrigin'] = note.sourceId ? 'seed' : undefined,
): HistoryRecord {
  const id = canonicalId ?? note.id
  return {
    id,
    type: 'note',
    title: note.title,
    rawContent: note.rawContent,
    blocks: note.blocks,
    tags: note.tags ?? [],
    createdAt: note.createdAt,
    updatedAt: note.createdAt ?? Date.now(),
    targetDate: note.date ?? note.createdAt ?? Date.now(),
    schemaVersion: 1,
    sourceRevision: note.sourceRevision,
    sourceId: note.sourceId,
    seedOrigin,
    notebookId: note.notebookIds?.[0],
    notebookIds: note.notebookIds,
  }
}

export interface NoteByIdPageProps {
  noteId: string
  theme: string
}

/**
 * /notes/:noteId — the canonical single-note route.
 *
 * Loads exactly one note by id (any kind: journal, collection item,
 * playground, feed…) and renders it standalone. Read-first with the same
 * explicit Edit toggle the journal date page uses (?edit=1 opens in edit
 * mode); saves go through the content provider's guarded update path.
 */
export function NoteByIdPage({ noteId, theme }: NoteByIdPageProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const [entry, setEntry] = useState<HistoryRecord | null>(null)
  const [rawNote, setRawNote] = useState<Note | null>(null)
  const [missing, setMissing] = useState(false)
  const [tentativeMissing, setTentativeMissing] = useState(false)
  const [resolving, setResolving] = useState(true)
  const [remoteLoading, setRemoteLoading] = useState(false)
  const [remoteError, setRemoteError] = useState<string | null>(null)
  const [offlineSummary, setOfflineSummary] = useState<IndexedSummaryData | null>(null)
  const [remoteRetryTick, setRemoteRetryTick] = useState(0)
  const [showPinnedSnapshot, setShowPinnedSnapshot] = useState(false)
  const [forkOpen, setForkOpen] = useState(false)
  const flushRef = useRef<() => Promise<void>>(async () => {});
  const isPageView = location.pathname.startsWith('/page/')
  const parsedRemote = parseRemoteNoteId(noteId)
  const remoteUuid = parsedRemote.isRemote ? parsedRemote.uuid : undefined
  const feedParam = searchParams.get('feed') ?? (parsedRemote.isRemote ? parsedRemote.feedId : undefined)
  const remoteParam = searchParams.get('remote') ?? remoteUuid
  const host = useWodHost()
  const actorContext = useMemo(
    () => (host.actor ? { actorId: host.actor.actorId } : undefined),
    [host.actor],
  )
  const ownershipMeta = useMemo(() => {
    const stub = rawNote ?? entry
    return resolveOwnershipPresentation(stub, {
      noteId,
      notebookOrigin: stub ? notebookOriginOfItem(stub) : undefined,
      resolvedNotebookId: entry?.notebookId ?? rawNote?.notebookIds?.[0],
      resolveFeedLabel: (id) => feedSourceById(id)?.label,
      actorContext,
      resolvePrincipalLabel: host.resolvePrincipalLabel,
    })
  }, [rawNote, entry, noteId, actorContext, host.resolvePrincipalLabel])
  const isReadOnly = isPageView
    || (ownershipMeta.isNonOwned && !ownershipMeta.isEditable)
    || (entry !== null && (
      entry.seedOrigin === 'seed'
      || !isNoteEditable(
        rawNote ?? entry,
        notebookOriginOfItem(rawNote ?? entry),
        entry?.notebookId ?? rawNote?.notebookIds?.[0],
        actorContext,
      )
    ))
  const scopedNbForEditor =
    rawNote?.provenance?.sourceNotebookId ??
    rawNote?.notebookIds?.find((id) => id !== 'notebook/journal' && id !== 'notebook/playground') ??
    rawNote?.notebookId ??
    entry?.notebookId;
  useEffect(() => {
    void preloadScopedEditorCatalog(scopedNbForEditor);
    return () => {
      void preloadScopedEditorCatalog(undefined);
    };
  }, [scopedNbForEditor]);
  // saveError is managed by useNoteDraft
  const [editingPageSlug, setEditingPageSlug] = useState(false)
  const [pageSlugInput, setPageSlugInput] = useState('')
  const [savingPageSlug, setSavingPageSlug] = useState(false)
  const [widgetComposerOpen, setWidgetComposerOpen] = useState(false)
  const [sourceEntry, setSourceEntry] = useState<HistoryRecord | null>(null)
  // Page-source datasets (@session/@today) populate before the first child
  // query block evaluates; a new page context re-populates (@today may have
  // changed since the previous page loaded).
  const sourcesReady = usePageSourcesReady()
  const { isSettling, settlementTick } = useColdRouteResolution({
    loading: (!entry && !missing && !remoteError && !offlineSummary) || remoteLoading || resolving || tentativeMissing,
    missing: missing || tentativeMissing,
  })
  const isSettlingRef = useRef(isSettling)
  isSettlingRef.current = isSettling
  const prevLookupKeyRef = useRef<string | null>(null)
  const loadedEntryRef = useRef<HistoryRecord | null>(null)
  loadedEntryRef.current = entry
  const offlineSummaryRef = useRef<IndexedSummaryData | null>(null)
  offlineSummaryRef.current = offlineSummary
  const tentativeMissingRef = useRef(false)
  tentativeMissingRef.current = tentativeMissing
  const handlePublicationChanged = useCallback(async () => {
    const lookupKey = remoteUuid ?? noteId
    const [loaded, fetchedRaw] = await Promise.all([
      contentProvider.getRecord(lookupKey).catch(() => null),
      storageService.getNote(lookupKey).catch(() => undefined),
    ])
    if (loaded) setEntry(loaded)
    if (fetchedRaw !== undefined) setRawNote(fetchedRaw ?? null)
    setContextVersion((v) => v + 1)
  }, [remoteUuid, noteId])

  useEffect(() => {
    void refreshPageSources().catch(() => {
      // Failure stays on the cached promise — child queries surface it.
    })
  }, [noteId])

  useEffect(() => {
    let cancelled = false
    const lookupRouteKey = `${noteId}|${remoteUuid ?? ''}|${feedParam ?? ''}|${remoteParam ?? ''}|${remoteRetryTick}`
    const routeChanged = prevLookupKeyRef.current !== lookupRouteKey
    prevLookupKeyRef.current = lookupRouteKey
    if (!routeChanged && (loadedEntryRef.current || offlineSummaryRef.current)) {
      return
    }
    if (routeChanged) {
      setEntry(null)
      setMissing(false)
      setTentativeMissing(false)
      setRemoteError(null)
      setOfflineSummary(null)
      setShowPinnedSnapshot(false)
      setRemoteLoading(false)
      setResolving(true)
    } else if (tentativeMissingRef.current) {
      setResolving(true)
    }
    // saveError handled in draft
    // Await any in-flight draft flush for this noteId (e.g. Ctrl+S / unmount right before Back).
    const lookupKey = remoteUuid ?? noteId
    const startedWhileSettling = isSettlingRef.current || isColdSettlementActive()
    waitForPendingNoteSave(lookupKey)
      .then(async () => {
        let [loaded, fetchedRaw] = await Promise.all([
          contentProvider.getRecord(lookupKey),
          storageService.getNote(lookupKey),
        ])
        if (cancelled) return
        if (!loaded && !fetchedRaw && startedWhileSettling && !isSettlingRef.current && !isColdSettlementActive()) {
          // Settlement finished while the initial read was in flight — re-read
          // once against the settled vault before deciding not-found.
          await waitForPendingNoteSave(lookupKey)
          ;[loaded, fetchedRaw] = await Promise.all([
            contentProvider.getRecord(lookupKey),
            storageService.getNote(lookupKey),
          ])
          if (cancelled) return
        }
        if (loaded || fetchedRaw) {
          const candidateForLazy = fetchedRaw ?? (loaded as unknown as Note)
          if (needsLazyBodyHydration(candidateForLazy)) {
            setRemoteLoading(true)
            setOfflineSummary(null)
            const feedIdForStub = feedParam ?? fetchedRaw?.feedSourceId
            const locator = parsedRemote.isRemote
              ? noteId
              : feedIdForStub
                ? `remote:${feedIdForStub}:${lookupKey}`
                : lookupKey
            const isStaleCachedBody = isLazyBodyStale(candidateForLazy)
            try {
              const resolved = await resolveRemoteWorkout(locator, {
                storage: storageService.storage,
                forceRefresh: isStaleCachedBody,
                ...(feedIdForStub ? { feedId: feedIdForStub } : {}),
              })
              if (cancelled) return
              if (resolved) {
                const [afterRecord, afterRaw] = await Promise.all([
                  contentProvider.getRecord(resolved.canonicalNoteId),
                  storageService.getNote(resolved.canonicalNoteId),
                ])
                if (cancelled) return
                setRawNote(afterRaw ?? resolved.note)
                setEntry(afterRecord ?? noteToHistoryRecord(resolved.note, resolved.canonicalNoteId, 'seed'))
                setOfflineSummary(null)
                setMissing(false)
                setTentativeMissing(false)
                setRemoteLoading(false)
                setRemoteError(null)
                setResolving(false)
                return
              }
              const meta = lookupRemoteRecord(lookupKey)
              const summary = await loadIndexedSummaryMetadata(
                { ...(candidateForLazy as Note), id: lookupKey },
                {
                  remoteEfforts: meta?.record.efforts,
                  remoteTags: meta?.record.tags,
                  remoteStatements: meta?.record.statements,
                  errorMessage: 'This workout body could not be downloaded while offline.',
                },
              )
              if (cancelled) return
              setRawNote(fetchedRaw ?? null)
              setOfflineSummary(summary)
              setMissing(false)
              setTentativeMissing(false)
              setRemoteLoading(false)
              setRemoteError(null)
              setResolving(false)
              return
            } catch (lazyErr) {
              if (cancelled) return
              const meta = lookupRemoteRecord(lookupKey)
              const summary = await loadIndexedSummaryMetadata(
                { ...(candidateForLazy as Note), id: lookupKey },
                {
                  remoteEfforts: meta?.record.efforts,
                  remoteTags: meta?.record.tags,
                  remoteStatements: meta?.record.statements,
                  errorMessage:
                    lazyErr instanceof Error
                      ? lazyErr.message
                      : 'Unable to download this workout body while offline.',
                },
              )
              if (cancelled) return
              setRawNote(fetchedRaw ?? null)
              setOfflineSummary(summary)
              setMissing(false)
              setTentativeMissing(false)
              setRemoteLoading(false)
              setRemoteError(null)
              setResolving(false)
              return
            }
          }
          setRawNote(fetchedRaw ?? null)
          setEntry(loaded ?? noteToHistoryRecord(fetchedRaw!, lookupKey))
          setOfflineSummary(null)
          setMissing(false)
          setTentativeMissing(false)
          setRemoteLoading(false)
          setRemoteError(null)
          setResolving(false)
          return
        }
        if (parsedRemote.isRemote || feedParam || remoteParam) {
          setRemoteLoading(true)
          const locator = parsedRemote.isRemote
            ? noteId
            : feedParam
              ? `remote:${feedParam}:${remoteParam ?? noteId}`
              : (remoteParam ?? noteId)
          const resolved = await resolveRemoteWorkout(locator, {
            storage: storageService.storage,
            ...(feedParam ? { feedId: feedParam } : {}),
          })
          if (cancelled) return
          if (!resolved) {
            const meta = lookupRemoteRecord(remoteParam ?? noteId)
            if (meta) {
              const summary = await loadIndexedSummaryMetadata(
                {
                  id: meta.record.uuid,
                  title: meta.record.title ?? meta.record.uuid,
                  tags: meta.record.tags,
                  sourceRevision: meta.record.version,
                  retention: 'indexed',
                },
                {
                  remoteEfforts: meta.record.efforts,
                  remoteTags: meta.record.tags,
                  remoteStatements: meta.record.statements,
                  errorMessage: 'This remote workout could not be fetched from its feed.',
                },
              )
              if (cancelled) return
              setOfflineSummary(summary)
              setRemoteLoading(false)
              setResolving(false)
              return
            }
            setRemoteError('This remote workout could not be fetched from its feed.')
            setRemoteLoading(false)
            setResolving(false)
            return
          }
          const [afterRecord, afterRaw] = await Promise.all([
            contentProvider.getRecord(resolved.canonicalNoteId),
            storageService.getNote(resolved.canonicalNoteId),
          ])
          if (cancelled) return
          setRawNote(afterRaw ?? resolved.note)
          setEntry(afterRecord ?? noteToHistoryRecord(resolved.note, resolved.canonicalNoteId, 'seed'))
          setOfflineSummary(null)
          setMissing(false)
          setTentativeMissing(false)
          setRemoteLoading(false)
          setResolving(false)
          return
        }
        if (isSettlingRef.current || isColdSettlementActive()) {
          setTentativeMissing(true)
          setMissing(false)
          setResolving(false)
        } else {
          setTentativeMissing(false)
          setMissing(true)
          setResolving(false)
        }
      })
      .catch(async (err) => {
        if (cancelled) return
        if (parsedRemote.isRemote || feedParam || remoteParam) {
          const meta = lookupRemoteRecord(remoteParam ?? noteId)
          if (meta) {
            const summary = await loadIndexedSummaryMetadata(
              {
                id: meta.record.uuid,
                title: meta.record.title ?? meta.record.uuid,
                tags: meta.record.tags,
                sourceRevision: meta.record.version,
                retention: 'indexed',
              },
              {
                remoteEfforts: meta.record.efforts,
                remoteTags: meta.record.tags,
                remoteStatements: meta.record.statements,
                errorMessage: err instanceof Error ? err.message : 'Unable to load this remote workout.',
              },
            )
            if (!cancelled) {
              setOfflineSummary(summary)
              setRemoteLoading(false)
              setResolving(false)
            }
            return
          }
          setRemoteError(err instanceof Error ? err.message : 'Unable to load this remote workout.')
          setRemoteLoading(false)
          setResolving(false)
        } else if (isSettlingRef.current || isColdSettlementActive()) {
          setTentativeMissing(true)
          setMissing(false)
          setResolving(false)
        } else {
          setTentativeMissing(false)
          setMissing(true)
          setResolving(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [noteId, searchParams, parsedRemote.isRemote, remoteUuid, feedParam, remoteParam, remoteRetryTick, settlementTick])

  // Resolve the source lineage's title so it can link to the original note.
  const sourceId = entry?.provenance?.sourceNoteId ?? entry?.sourceId
  useEffect(() => {
    setSourceEntry(null)
    if (!sourceId) return
    let cancelled = false
    contentProvider
      .getRecord(sourceId)
      .then((src) => {
        if (!cancelled) setSourceEntry(src)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [sourceId])

  // ── WW-296: canonicalize stale `/notebook/:slug/:noteId` deep links.
  // When a note is exclusively re-homed (e.g. `alpha-qa` -> `beta-qa`), old
  // links keep rendering the note under a stale slug. Once the entry resolves,
  // redirect (replace) to the note's primary user-visible notebook, or to the
  // canonical `/note/:id` when unfiled / no visible notebook. Valid membership
  // and still-loading states never redirect (no loops).
  const routeSlugForNote = useMemo(() => {
    const subroute = parseNotebookSubroute(location.pathname)
    return subroute?.kind === 'note' ? subroute.slug : null
  }, [location.pathname])
  const redirectedMissingKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (!routeSlugForNote || !entry) return
    const memberships = entry.notebookIds ?? (entry.notebookId ? [entry.notebookId] : [])
    const memberSlugs = memberships.map((id) => notebookSlugFromId(id))
    if (memberSlugs.includes(routeSlugForNote)) return
    const primarySlug = memberships
      .filter((id) => isUserVisibleNotebookTarget(id))
      .map((id) => notebookSlugFromId(id))
      .find((slug) => slug && slug !== routeSlugForNote)
    navigate(
      primarySlug ? `/notebook/${encodeURIComponent(primarySlug)}/${encodeURIComponent(noteId)}` : notePath(noteId),
      { replace: true },
    )
  }, [routeSlugForNote, entry, noteId, navigate])
  useEffect(() => {
    if (!missing || tentativeMissing || isSettling || resolving || !routeSlugForNote) return
    const key = `${routeSlugForNote}:${noteId}`
    if (redirectedMissingKeyRef.current === key) return
    redirectedMissingKeyRef.current = key
    let cancelled = false
    notebookService
      .probeNotebook(routeSlugForNote)
      .then((probe) => {
        if (cancelled || !probe) return
        toast({
          title: 'Note not found',
          description: `That note is no longer in "${probe.title || routeSlugForNote}". Redirected to the notebook.`,
        })
        navigate(`/notebook/${encodeURIComponent(routeSlugForNote)}`, { replace: true })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [missing, tentativeMissing, isSettling, resolving, routeSlugForNote, noteId, navigate])

  // ── Source-aware navigation: owning list ("Up"), L1 zone, sourceNote stamps
  const notebookTitlesVersion = useNotebookTitlesVersion()
  const hasEntryForOwnership = Boolean(entry)
  const ownershipId = entry?.id
  const ownershipType = entry?.type
  const ownershipSourceId = entry?.sourceId
  const ownershipJournalDate = entry?.journalDate
  const ownershipSlug = entry?.slug
  const ownershipPageId = entry?.pageId
  const ownershipNotebookId = entry?.notebookId
  const ownershipNotebookIds = entry?.notebookIds
  const ownership = useMemo(
    () =>
      hasEntryForOwnership && ownershipId !== undefined
        ? noteOwnership({
            id: ownershipId,
            type: ownershipType,
            sourceId: ownershipSourceId,
            journalDate: ownershipJournalDate,
            slug: ownershipSlug,
            pageId: ownershipPageId,
            notebookId: ownershipNotebookId,
            notebookIds: ownershipNotebookIds,
          })
        : { zone: null, up: null, stamps: [] },
    [
      hasEntryForOwnership,
      ownershipId,
      ownershipType,
      ownershipSourceId,
      ownershipJournalDate,
      ownershipSlug,
      ownershipPageId,
      ownershipNotebookId,
      ownershipNotebookIds,
      notebookTitlesVersion,
    ],
  )
  useEnsureNotebookTitle(
    ownership.zone === 'notebooks' && ownership.up?.id && ownership.up.id !== 'playgrounds'
      ? ownership.up.id
      : undefined,
  )
  const nav = useNav()
  // Reconcile `/note/:id` L1 active zone: only fall back to entity ownership when
  // no canonical route zone in the nav tree already matched `location` (prevents
  // L1 `Pages` vs L2 `NOTEBOOKS` split on `/note/:id`).
  const routeMatchesL1 = useMemo(
    () => nav.tree.some((item) => item.isActive?.(location)),
    [nav.tree, location],
  )
  useNoteL1Zone(routeMatchesL1 ? null : ownership.zone)
  const parentLink: ContextNoteLink = useMemo(
    () =>
      ownership.up ??
      (isPageView
        ? { id: 'pages', title: 'Pages', to: ROUTE_PATTERNS.pages }
        : { id: 'notes', title: 'Notes', to: ROUTE_PATTERNS.notes }),
    [ownership.up, isPageView],
  )

  // ── Outline (L3) + Run + result badges, wired like the other note pages
  const [scriptBlocks, setScriptBlocks] = useState<ScriptBlock[]>([])
  const [results, setResults] = useState<Session[]>([])
  const [noteSchedules, setNoteSchedules] = useState<ScheduleItem[]>([])
  const [noteRevisions, setNoteRevisions] = useState<NoteRevision[]>([])
  const [scheduleTick, setScheduleTick] = useState(0)
  useEffect(() => subscribeSchedule(() => setScheduleTick(t => t + 1)), [])
  const noteKey = entry?.id
  const prevNoteKeyRef = useRef<string | undefined>(undefined)
  useEffect(() => {
    setResults([])
    setNoteSchedules([])
    setNoteRevisions([])
    if (prevNoteKeyRef.current !== undefined && prevNoteKeyRef.current !== noteKey) {
      setScriptBlocks([])
    }
    prevNoteKeyRef.current = noteKey
    if (!noteKey) return
    let cancelled = false
    const refresh = () => {
      storageService.getSessionsForNote(noteKey).then((rows) => {
        if (!cancelled) setResults(rows)
      }).catch(() => {})
      journalSchedule.listForNote(noteKey).then((items) => {
        if (!cancelled) setNoteSchedules(items)
      }).catch(() => {})
      journalSchedule.listNoteRevisions(noteKey).then((revs) => {
        if (!cancelled) setNoteRevisions(revs)
      }).catch(() => {})
    }
    refresh()
    const unsubscribe = onResultSaved((saved) => {
      if (!cancelled && saved.noteId === noteKey) refresh()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [noteKey, scheduleTick])

  const firstRunnableBlock = useMemo(
    () => scriptBlocks.find(b => b.dialect === 'time') ?? scriptBlocks[0] ?? null,
    [scriptBlocks],
  )

  const draft = useNoteDraft({
    noteId: entry?.id ?? noteId,
    initialContent: entry?.rawContent ?? '',
    initialBlocks: entry?.blocks ?? EMPTY_BLOCKS,
    initialRevision: entry?.sourceRevision ?? 0,
    metadata: entry ? { title: entry.title } : undefined,
    onExternalChange: (nextContent) => {
      setEntry(prev => prev ? { ...prev, rawContent: nextContent } : prev);
    },
    onSavedRecord: (saved) => {
      const nextTitle = deriveNoteTitle(saved.rawContent);
      setEntry(prev => prev ? {
        ...prev,
        rawContent: saved.rawContent,
        blocks: saved.blocks,
        sourceRevision: saved.sourceRevision,
        ...(nextTitle ? { title: nextTitle } : {}),
      } : prev);
    },
  });
  flushRef.current = draft.flush;

  const handleStartWorkout = useCallback(
    async (block: ScriptBlock) => {
      if (!entry) return;
      try {
        if (ownershipMeta.isNonOwned) {
          const runTargetId = parsedRemote.isRemote ? noteId : entry.id;
          const resolveRemote = async (id: string) => {
            const res = await resolveRemoteWorkout(id, {
              storage: storageService.storage,
              ...(feedParam ? { feedId: feedParam } : {}),
            }).catch(() => undefined);
            if (!res) return undefined;
            const meta = lookupRemoteRecord(id);
            return {
              ...(res.note ? { note: res.note } : {}),
              row: res.row,
              canonicalNoteId: res.canonicalNoteId,
              remoteNoteId: res.remoteNoteId,
              feedId: res.feedId,
              notebookSlug: meta?.notebookSlug,
              record: meta?.record,
            };
          };
          const captured = await captureStoredRun(
            runTargetId,
            block,
            uuidv7(),
            'journal',
            { resolveRemoteWorkout: resolveRemote },
          );
          const refreshedRaw = await storageService.getNote(captured.note.id).catch(() => undefined);
          if (refreshedRaw) setRawNote(refreshedRaw);
          launchCapturedWorkoutRun(captured, navigate, { returnTo: `${location.pathname}${location.search}` });
          return;
        }
        const captured = await draft.captureForRun(block, uuidv7());
        const targetNoteId = captured.note.id;
        launchCapturedWorkoutRun(captured, navigate, { returnTo: location.pathname.startsWith('/note/') ? notePath(targetNoteId) : `${location.pathname}${location.search}` });
      } catch (err) {
        toast({
          title: 'Workout not started',
          description: err instanceof Error ? err.message : 'Unable to start workout.',
          variant: 'destructive',
        });
      }
    },
    [entry, ownershipMeta.isNonOwned, parsedRemote.isRemote, noteId, feedParam, draft.captureForRun, navigate],
  );

  const liveContent = isReadOnly && entry ? entry.rawContent : draft.content

  const noteActions = useNoteActions({
    entry,
    liveContent,
    isReadOnly,
    onBeforeDelete: () => draft.cancel(),
    deleteRedirectTo:
      ownership.up?.to ??
      (entry?.journalDate ? dayPath(entry.journalDate) : ROUTE_PATTERNS.journal),
    provider: contentProvider,
    onRename: async (target, nextTitle) => {
      const updated = await draft.renameTitle(nextTitle)
      setEntry((prev) =>
        prev && prev.id === target.id
          ? {
              ...prev,
              title: updated.title,
              rawContent: updated.rawContent,
              blocks: updated.blocks,
              sourceRevision: updated.sourceRevision,
            }
          : prev,
      )
      setRawNote((prev) =>
        prev && prev.id === target.id
          ? {
              ...prev,
              title: updated.title,
              rawContent: updated.rawContent,
              blocks: updated.blocks,
              sourceRevision: updated.sourceRevision,
            }
          : prev,
      )
      return updated
    },
    onMutateContent: (_note, nextContent) => draft.onSourceMutate(nextContent),
    onEditPageSlug: (target) => {
      setPageSlugInput(target.slug || slugifyRoute(target.title) || `page-${target.id.slice(0, 8)}`)
      setEditingPageSlug(true)
    },
    onAddWidget: () => setWidgetComposerOpen(true),
    onUpdated: (updated) =>
      setEntry((prev) =>
        prev && prev.id === updated.id
          ? {
              ...prev,
              journalDate: updated.journalDate,
              slug: updated.slug,
              sourceId: updated.sourceId,
              placements: updated.placements,
            }
          : prev,
      ),
  })

  const noteScope = useMemo(
    () => (entry ? resolveEntityScope({ noteId: entry.id, label: entry.title, rawContent: liveContent }) : null),
    [entry, liveContent],
  );
  const stackedWidgets = useMemo(
    () => (entry ? resolveNotePropertyStack(liveContent, { noteId: entry.id }).dashboardWidgets : []),
    [entry, liveContent],
  );

  const l3HelpfulActions = useMemo<NoteHelpfulAction[]>(() => {
    const primary: NoteHelpfulAction[] = []
    if (firstRunnableBlock) {
      primary.push({
        id: 'run-workout',
        label: ownershipMeta.isNonOwned ? 'Start / Log Workout' : 'Run Workout',
        icon: Play,
        group: 'primary',
        onRun: () => {
          void handleStartWorkout(firstRunnableBlock)
        },
      })
    } else if (ownershipMeta.isNonOwned && !isPageView) {
      primary.push({
        id: 'fork-to-my-notes',
        label: 'Fork to My Notes',
        icon: GitFork,
        group: 'primary',
        onRun: () => setForkOpen(true),
      })
    }
    const extraNonOwned: NoteHelpfulAction[] =
      ownershipMeta.isNonOwned && !isPageView && firstRunnableBlock
        ? [
            {
              id: 'fork-to-my-notes',
              label: 'Fork to My Notes',
              icon: GitFork,
              group: 'organize',
              onRun: () => setForkOpen(true),
            },
          ]
        : []
    return [...primary, ...extraNonOwned, ...noteActions.helpfulActions]
  }, [firstRunnableBlock, ownershipMeta.isNonOwned, isPageView, handleStartWorkout, noteActions.helpfulActions])

  const handleNavStartWorkout = useCallback((block: ScriptBlock) => {
    void handleStartWorkout(block);
  }, [handleStartWorkout]);

  useNotePageNav({
    content: liveContent,
    scriptBlocks,
    onStartWorkout: handleNavStartWorkout,
    results,
    noteId: entry?.id,
    helpfulActions: l3HelpfulActions,
  });
  const [contextVersion, setContextVersion] = useState(0)
  const placementRevision = entry
    ? `${entry.sourceRevision ?? 0}:${contextVersion}:${(entry.placements ?? [])
        .map(p => `${p.pageId}:${p.slug ?? ''}:${p.date ?? ''}`)
        .join(',')}`
    : undefined;
  const contextLinks = useNoteContextLinks(
    entry
      ? {
          noteId: entry.id,
          stamps: ownership.stamps,
          liveContent,
          revision: placementRevision,
        }
      : { noteId: '', stamps: [] },
  );
  const journalDates = useJournalEntryDates();
  const calendar = entry?.journalDate ? (
    <CalendarCard
      selectedDate={new Date(`${entry.journalDate}T12:00:00`)}
      onDateSelect={(date) => navigate(dayPath(localDateKey(date)))}
      entryDates={journalDates}
    />
  ) : undefined;

  const handleCompleteWorkout = useCallback(() => Promise.resolve(), []);

  const currentRevision = entry?.sourceRevision ?? rawNote?.sourceRevision ?? 1
  const staleSessions = useMemo(
    () => results.filter((s) => typeof s.noteSourceRevision === 'number' && s.noteSourceRevision < currentRevision),
    [results, currentRevision],
  )
  const oldestStaleRevision = useMemo(
    () => (staleSessions.length > 0 ? Math.min(...staleSessions.map((s) => s.noteSourceRevision!)) : undefined),
    [staleSessions],
  )
  const pinnedSnapshot = useMemo(
    () => (oldestStaleRevision !== undefined ? noteRevisions.find((r) => r.version === oldestStaleRevision) : undefined),
    [noteRevisions, oldestStaleRevision],
  )
  const l3ContextWithRevisions = useMemo(() => {
    if (noteRevisions.length === 0) return contextLinks
    return {
      ...contextLinks,
      revisions: revisionLinks(noteRevisions, currentRevision, () => setShowPinnedSnapshot(true)),
    }
  }, [contextLinks, noteRevisions, currentRevision])
  const l3SourceLink = useMemo(
    () => (entry?.provenance ? versionedProvenanceLink(entry.provenance, sourceEntry?.title) : null),
    [entry?.provenance, sourceEntry?.title],
  )

  let body: ReactNode
  if (remoteLoading) {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
        <p>Loading workout from feed…</p>
      </div>
    )
  } else if (offlineSummary) {
    body = (
      <div className="flex flex-1 flex-col px-4 py-6">
        <OfflineIndexedSummaryCard
          summary={offlineSummary}
          onRetry={() => setRemoteRetryTick(t => t + 1)}
          onQueueSync={() => {
            const meta = lookupRemoteRecord(offlineSummary.noteId)
            const parsedSummaryId = parseRemoteNoteId(offlineSummary.noteId)
            const canonicalSummaryId =
              meta?.record.uuid ??
              (parsedSummaryId.isRemote ? parsedSummaryId.uuid : offlineSummary.noteId)
            const queueFeedId =
              feedParam ??
              rawNote?.feedSourceId ??
              meta?.feedId ??
              (parsedSummaryId.isRemote ? parsedSummaryId.feedId : undefined)
            const rawNb = rawNote?.notebookId ?? rawNote?.notebookIds?.[0]
            const queueNotebookSlug =
              meta?.notebookSlug ??
              (rawNb?.startsWith('notebook/') ? rawNb.slice('notebook/'.length) : undefined)
            void enqueueLazyBodySync(
              {
                noteId: canonicalSummaryId,
                ...(queueFeedId ? { feedId: queueFeedId } : {}),
                ...(queueNotebookSlug ? { notebookSlug: queueNotebookSlug } : {}),
                ...(offlineSummary.sourceRevision !== undefined
                  ? { version: offlineSummary.sourceRevision }
                  : {}),
              },
              { storage: storageService.storage },
            ).catch(() => undefined)
            toast({
              title: 'Queued for sync',
              description: 'Full workout body will download automatically when back online.',
            })
          }}
          onBrowseFeeds={() => navigate('/feeds')}
        />
      </div>
    )
  } else if (remoteError) {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center" role="alert">
        <p className="text-sm font-semibold text-foreground">Workout unavailable</p>
        <p className="max-w-md text-xs text-muted-foreground">{remoteError}</p>
        <div className="flex items-center gap-2">
          <Button variant="default" size="sm" onClick={() => setRemoteRetryTick(t => t + 1)} className="gap-1.5">
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Retry
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate('/feeds')}>
            Browse feeds
          </Button>
        </div>
      </div>
    )
  } else if (tentativeMissing || (missing && isSettling) || (resolving && isSettling)) {
    body = (
      <div role="status" data-testid={TEST_IDS.NOTE_LOADING_SETTLING} className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
        <p>Loading library content…</p>
      </div>
    )
  } else if (missing) {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
        <p>Note not found.</p>
        <Button variant="outline" onClick={() => navigate(-1)}>
          Go back
        </Button>
      </div>
    )
  } else if (!entry) {
    body = <div className="flex flex-1 items-center justify-center text-muted-foreground">Loading…</div>
  } else {
    // Whiteboard "canonical note" sticky: only Cast + shared chrome + page
    // options — Placements/Clone/Copy link live in L3 (helpfulActions above,
    // mirrored into the ⋯ menu via NavContext l3Items).
    const pageActions = (
      <PageActions
        mode="notebook-readonly"
        currentWorkout={{ name: entry.title || entry.id, content: entry.rawContent }}
        index={[]}
      />
    )

    body = (
      <>
        <JournalPageShell
          parent={parentLink.to ? { label: parentLink.title, to: parentLink.to } : null}
          title={entry.title}
          titleAccessory={
            !isReadOnly ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => noteActions.openRename()}
                aria-label="Rename note"
                title="Rename note"
                data-testid={TEST_IDS.NOTE_HEADER_RENAME_BTN}
                className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground shrink-0"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
              </Button>
            ) : undefined
          }
          actions={pageActions}
          editor={
            <div className="flex flex-col gap-4 px-4 py-6 sm:px-6 min-w-0 max-w-full">
              <NoteContextNav
                data={l3ContextWithRevisions}
                up={parentLink}
                source={l3SourceLink}
                calendar={calendar}
                peekMode
                onPeekEntity={nav.openPeek}
              />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border/50 pb-3 text-xs text-muted-foreground" data-testid="note-header-meta-row">
                <PublicationPill
                  noteId={entry.id}
                  notebookId={entry.notebookId}
                  sessions={results}
                  isReadOnlyFeedNote={isReadOnly}
                  note={rawNote ?? entry}
                  ownershipOverride={ownershipMeta.ownership}
                  resolveFeedLabel={(id) => feedSourceById(id)?.label}
                  resolveRemoteWorkoutFn={async (id) => {
                    const res = await resolveRemoteWorkout(id, { storage: storageService.storage, ...(feedParam ? { feedId: feedParam } : {}) }).catch(() => undefined);
                    if (!res) return undefined;
                    const meta = lookupRemoteRecord(id);
                    return { row: res.row, canonicalNoteId: res.canonicalNoteId, remoteNoteId: res.remoteNoteId, feedId: res.feedId, notebookSlug: meta?.notebookSlug, record: meta?.record };
                  }}
                  open={noteActions.promotionOpen}
                  onOpenChange={noteActions.setPromotionOpen}
                  onCloneRequest={() => noteActions.setPlacement('clone')}
                  onForked={(forked) => { void navigate(`${notePath(forked.id)}?edit=1`) }}
                  onChanged={handlePublicationChanged}
                />
                {staleSessions.length > 0 && oldestStaleRevision !== undefined && (
                  <ChangedSinceRunBanner
                    currentRevision={currentRevision}
                    pinnedRevision={oldestStaleRevision}
                    snapshot={pinnedSnapshot}
                    showSnapshot={showPinnedSnapshot}
                    onToggleSnapshot={() => setShowPinnedSnapshot((v) => !v)}
                    sessionsCount={staleSessions.length}
                  />
                )}
                {!isReadOnly && (() => {
                  const visibleNotebookIds = (entry.notebookIds ?? (entry.notebookId ? [entry.notebookId] : [])).filter(
                    (id) => !isHiddenSystemNotebook(id),
                  )
                  const isUnfiled = (entry.notebookIds?.length ?? -1) === 0 && contextLinks.collections.length === 0
                  const shouldShowBanner =
                    noteSchedules.length > 0 ||
                    results.length > 0 ||
                    Math.max(contextLinks.collections.length, visibleNotebookIds.length) > 1 ||
                    isUnfiled
                  if (!shouldShowBanner) return null
                  const notebookCount = Math.max(
                    contextLinks.collections.length,
                    visibleNotebookIds.length,
                  )
                  return (
                  <div
                    data-testid={TEST_IDS.NOTE_SHARED_BANNER}
                    className="mt-1 flex w-full flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/30 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                        {isUnfiled ? (
                          <span>Unfiled note · not in a Notebook</span>
                        ) : (
                          <button
                            type="button"
                            data-testid={TEST_IDS.NOTE_NOTEBOOK_COUNT_BTN}
                            onClick={() => noteActions.setPromotionOpen(true)}
                            aria-label={`Manage notebook membership (${notebookCount} notebook${notebookCount === 1 ? '' : 's'})`}
                            className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/80 px-2 py-0.5 max-lg:min-h-11 max-lg:px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                          >
                            In {notebookCount} notebook
                            {notebookCount === 1 ? '' : 's'}
                          </button>
                        )}
                        {noteSchedules.length > 0 && (
                          <span>· Scheduled on {noteSchedules.length} day{noteSchedules.length === 1 ? '' : 's'}</span>
                        )}
                        {results.length > 0 && (
                          <span>· {results.length} logged session{results.length === 1 ? '' : 's'}</span>
                        )}
                      </div>
                      {contextLinks.collections.length > 0 && (
                        <div aria-label="Notebooks" className="flex flex-wrap items-center gap-1.5">
                          {contextLinks.collections.map((nb) => (
                            <Link
                              key={nb.id}
                              to={nb.to ?? ROUTE_PATTERNS.notebooks}
                              title={`Open ${nb.title} notebook`}
                              className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-background px-2 py-0.5 max-lg:min-h-11 max-lg:px-3 text-xs font-medium text-foreground transition-colors motion-reduce:transition-none hover:border-primary/40 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span>{nb.title}</span>
                            </Link>
                          ))}
                        </div>
                      )}
                      {results.length > 0 && (
                        <p data-testid={TEST_IDS.NOTE_REVISIONS_NOTICE} className="text-[11px] text-muted-foreground">
                          Edits create a new version (v{(entry.sourceRevision ?? 1) + 1}). Your {results.length} historical session
                          {results.length === 1 ? '' : 's'} remain pinned to v{entry.sourceRevision ?? 1}
                          {noteRevisions.length > 0 ? ` (${noteRevisions.length} archived revision${noteRevisions.length === 1 ? '' : 's'})` : ''}.
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {isUnfiled && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => noteActions.setPromotionOpen(true)}
                          className="h-7 px-2.5 max-lg:min-h-11 max-lg:px-3 text-[11px]"
                        >
                          Add to notebook
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => noteActions.setPlacement('clone')}
                        className="h-7 px-2.5 max-lg:min-h-11 max-lg:px-3 text-[11px]"
                      >
                        Fork copy
                      </Button>
                    </div>
                  </div>
                  )
                })()}
                {ownershipMeta.isNonOwned && !isPageView && (
                  <div className="flex flex-wrap items-center gap-2">
                    {firstRunnableBlock && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleStartWorkout(firstRunnableBlock)}
                        className="h-8 gap-1.5 px-3 max-lg:min-h-11 text-xs"
                      >
                        <Play className="size-3.5" aria-hidden="true" />
                        Start / Log Workout
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setForkOpen(true)}
                      className="h-8 gap-1.5 px-3 max-lg:min-h-11 text-xs"
                    >
                      <GitFork className="size-3.5" aria-hidden="true" />
                      Fork to My Notes
                    </Button>
                  </div>
                )}
                {entry.journalDate && entry.journalDate !== entry.title && (
                    <Link to={dayPath(entry.journalDate)} className="underline-offset-2 hover:underline">
                      {entry.journalDate}
                    </Link>
                  )}
                  {editingPageSlug && !isReadOnly ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault()
                        const nextSlug = slugifyRoute(pageSlugInput)
                        if (!nextSlug || savingPageSlug) return
                        setSavingPageSlug(true)
                        try {
                          const existingPagePlacement = entry.placements?.find(p => p.slug && !p.date)
                          const updated = existingPagePlacement
                            ? existingPagePlacement.slug === nextSlug
                              ? entry
                              : await contentProvider.moveRecordPlacement(entry.id, existingPagePlacement.pageId, { slug: nextSlug })
                            : await contentProvider.addRecordPlacement(entry.id, { slug: nextSlug })
                          setEntry(prev => prev ? { ...prev, slug: updated.slug, placements: updated.placements } : prev)
                          setEditingPageSlug(false)
                        } finally {
                          setSavingPageSlug(false)
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5"
                      data-testid="note-page-slug-form"
                    >
                      <span className="font-mono text-muted-foreground">/page/</span>
                      <input
                        type="text"
                        value={pageSlugInput}
                        onChange={e => setPageSlugInput(e.target.value)}
                        autoFocus
                        disabled={savingPageSlug}
                        aria-label="Page slug"
                        placeholder="slug"
                        data-testid="note-page-slug-input"
                        className="w-36 bg-transparent font-mono text-xs text-foreground focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!slugifyRoute(pageSlugInput) || savingPageSlug}
                        data-testid="note-page-slug-save"
                        className="rounded bg-primary px-1.5 py-0.5 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingPageSlug(false)}
                        disabled={savingPageSlug}
                        className="px-1 text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : entry.slug ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Link to={pagePath(entry.slug)} className="font-mono underline-offset-2 hover:underline">
                        /p/{entry.slug}
                      </Link>
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            setPageSlugInput(entry.slug!)
                            setEditingPageSlug(true)
                          }}
                          data-testid="note-edit-page-slug-btn"
                          className="inline-flex items-center max-lg:min-h-11 max-lg:px-2 text-[11px] text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                        >
                          Edit slug
                        </button>
                      )}
                    </span>
                  ) : null}
                  {(entry.provenance || entry.sourceId) && (
                    <span data-testid="note-provenance-banner">
                      Cloned from{' '}
                      {sourceEntry ? (
                        <Link to={notePath(sourceEntry.id)} className="underline-offset-2 hover:underline">
                          {sourceEntry.title || sourceEntry.id}
                          {entry.provenance?.sourceVersion !== undefined ? ` (v${entry.provenance.sourceVersion})` : ''}
                        </Link>
                      ) : entry.provenance ? (
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {entry.provenance.sourceNotebookId
                            ? `${entry.provenance.sourceNotebookId.replace(/^notebook\//, '')}`
                            : entry.provenance.sourceNoteId}
                          {entry.provenance.sourceVersion !== undefined ? ` · v${entry.provenance.sourceVersion}` : ''}
                          {' (original unavailable)'}
                        </span>
                      ) : (
                        (() => {
                          const stamped = provenanceLink(entry.sourceId!)
                          return stamped ? (
                            <Link to={stamped.to} className="underline-offset-2 hover:underline">
                              {stamped.title}
                            </Link>
                          ) : (
                            entry.sourceId
                          )
                        })()
                      )}
                    </span>
                  )}
              </div>
              {!isReadOnly && stackedWidgets.length > 0 && (
                <div
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs"
                  data-testid="note-stacked-widgets-tray"
                >
                  <span className="font-semibold text-muted-foreground">Attach widget from tags/summaries:</span>
                  {stackedWidgets.map((sw) => (
                    <button
                      key={sw.key}
                      type="button"
                      onClick={() => {
                        draft.onSourceMutate(appendWidget(draft.content, {
                          title: sw.title,
                          type: sw.type,
                          wql: sw.wql,
                        }))
                      }}
                      className="rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 font-medium text-primary hover:bg-primary/20 transition-colors"
                    >
                      + {sw.title} ({sw.type})
                    </button>
                  ))}
                </div>
              )}
              {!sourcesReady ? <HaltedRunNotice noteId={entry.id} /> : null}
              {sourcesReady ? (
                <>
                  <div className="min-h-[240px] min-w-0">
                    <EditorErrorBoundary
                      key={entry.id}
                      onError={() => {
                        if (!isReadOnly) {
                          draft.stageCurrentDraft();
                          void draft.flush().catch(() => {});
                        }
                      }}
                    >
                      <NoteEditor
                        key={entry.id}
                        value={isReadOnly ? entry.rawContent : draft.content}
                        onChange={isReadOnly ? () => {} : draft.onSourceMutate}
                        {...(isReadOnly
                          ? {}
                          : {
                              onBlur: draft.onBlur,
                              onIdentityChange: draft.onIdentityChange,
                              onSaved: draft.accept,
                              beforeRun: async () => { await draft.flush(); return draft.committedSourceRevision(); },
                              onSaveRequest: draft.flush,
                              onCommitChange: draft.flush,
                              onCursorPositionChange: draft.onLineChange,
                            })}
                        noteId={entry.id}
                        noteBlocks={isReadOnly ? (entry.blocks ?? EMPTY_BLOCKS) : draft.committedBlocks}
                        sourceRevision={isReadOnly ? (entry.sourceRevision ?? 1) : draft.committedRevision}
                        readonly={isReadOnly}
                        enableInlineRuntime={false}
                        onStartWorkout={handleStartWorkout}
                        theme={theme}
                        showLineNumbers={false}
                        onCompleteWorkout={handleCompleteWorkout}
                        onBlocksChange={setScriptBlocks}
                        onPeekEntity={nav.openPeek}
                        onClosePeek={nav.closePeek}
                        placeholder="Write workout or notes here…"
                      />
                    </EditorErrorBoundary>
                  </div>
                  <div
                    data-testid={TEST_IDS.NOTE_EDITOR_PEEK_HINT}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Eye className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <span>
                        {isReadOnly
                          ? 'Click any movement, equipment, or #tag to peek details without leaving this note.'
                          : 'Click any token pill or Ctrl/⌘+Click a movement, equipment, or #tag to peek without leaving your draft.'}
                      </span>
                    </span>
                    {nav.openPeek && (
                      <button
                        type="button"
                        onClick={() => nav.openPeek?.({ kind: 'guide', slug: 'syntax', title: 'Whiteboard Script Quick Reference' })}
                        className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 max-lg:min-h-11 max-lg:px-3 text-xs font-medium text-foreground transition-colors motion-reduce:transition-none hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                      >
                        <BookOpen className="size-3" aria-hidden="true" />
                        <span>Syntax reference</span>
                      </button>
                    )}
                  </div>
                  {!isReadOnly && draft.saveError ? (
                    <p role="alert" className="text-sm text-destructive">
                      {draft.saveError}
                    </p>
                  ) : null}
                </>
              ) : (
                <div className="flex items-center justify-center text-muted-foreground text-sm py-8">Loading…</div>
              )}
              <WorkoutSessionsList
                sessions={results}
                onPeekSession={
                  nav.openPeek
                    ? (sess) =>
                        nav.openPeek?.({
                          kind: 'session',
                          sessionId: sess.id,
                          title: entry.title,
                        })
                    : undefined
                }
              />
              <BlockHistory noteId={entry.id} blocks={isReadOnly ? (entry.blocks ?? {}) : draft.committedBlocks} sourceRevision={isReadOnly ? (entry.sourceRevision ?? 1) : draft.committedRevision} onRevert={isReadOnly ? undefined : draft.restoreRevision} />
              <ForkToMyNotesDialog
                open={forkOpen}
                onOpenChange={setForkOpen}
                sourceNoteId={parsedRemote.isRemote ? noteId : entry.id}
                sourceTitle={entry.title}
                storageInstance={storageService.storage}
                resolveRemoteWorkoutFn={async (id) => {
                  const res = await resolveRemoteWorkout(id, { storage: storageService.storage, ...(feedParam ? { feedId: feedParam } : {}) }).catch(() => undefined);
                  if (!res) return undefined;
                  const meta = lookupRemoteRecord(id);
                  return { row: res.row, canonicalNoteId: res.canonicalNoteId, remoteNoteId: res.remoteNoteId, feedId: res.feedId, notebookSlug: meta?.notebookSlug, record: meta?.record };
                }}
                onForked={(forked) => { void navigate(`${notePath(forked.id)}?edit=1`) }}
              />
            </div>
          }
        />
        {noteActions.dialogs}
        <WidgetComposerDialog
          open={widgetComposerOpen}
          onClose={() => setWidgetComposerOpen(false)}
          mode="add"
          initialWql={noteScope?.primaryWql ?? ':session{}'}
          subsetQuery={noteScope?.notesWql ?? null}
          executor={queryService}
          tokenValues={noteScope?.tokens}
          onApply={(spec) => {
            draft.onSourceMutate(appendWidget(draft.content, spec))
          }}
        />
      </>
    )
  }

  return body
}
