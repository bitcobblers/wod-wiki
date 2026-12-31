/**
 * NotebookItemPage — /notebook/:slug/:itemDate/:item
 *
 * Renders a single dated notebook item in the JournalPageShell.
 * Content is read-only at source (build-time), but local edits are
 * saved to playgroundContent under `notebook/{slug}/{date}/{item}` so
 * scratch edits are preserved across sessions.
 * Action bar exposes:
 *   - Add to Today   → appends the wod block to today's journal
 *   - Plan for date  → appends to a specific date's journal (calendar picker)
 *   - Run Now        → adopts to today's journal + navigates to start timer
 */

import { useState, useCallback, useMemo, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { v7 as uuidv7 } from 'uuid';
import { EditorView } from '@codemirror/view';
import { NoteEditor } from '@/components/organisms/editor/NoteEditor';
import { JournalPageShell } from '@/panels/page-shells';
import type { ScriptBlock } from '@/components/Editor/types';
import { CalendarCard } from '@/components/atoms/CalendarCard';
import { EditorDialog } from '@bitcobblers/wod-wiki-ui';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { toNotebookId } from '@bitcobblers/wod-wiki-core';
import { parseRemoteNoteId } from '@bitcobblers/wod-wiki-engine';
import { notebookOriginOfItem } from '@bitcobblers/wod-wiki-wql';
import { buildScriptNotebooks, findNotebookItem } from '@/repositories/script-notebooks';
import { useSeedContent } from '@/services/content/seedContent';
import { storageService } from '@/services/storage';
import { onResultSaved } from '@/services/resultRecorder';
import { captureRun, captureStoredRun } from '@/services/runCapture';
import type { Note, NoteRevision, Session } from '@/types/storage';
import { journalSchedule } from '../services/journalSchedule';
import {
  ForkToMyNotesDialog,
  PublicationPill,
  WorkoutSessionsList,
  resolveOwnershipPresentation,
} from '@/components/molecules/PublicationPill';
import { TEST_IDS } from '@/lib/testIds';
import { feedSourceById } from '@/services/feed/feedSources';
import {
  lookupRemoteRecord,
  playgroundFeedCatalogStore,
  resolveRemoteWorkout,
  type ResolvedRemoteWorkout,
} from '@/services/feed/feedCatalog';
import { enqueueLazyBodySync } from '@/services/feed/lazySyncQueue';
import { useCastTransport } from '@/contexts/CastTransportContext';
import { usePlaygroundContent } from '../hooks/usePlaygroundContent';
import { preloadScopedEditorCatalog } from '@/app/editor/noteEditorServices';
import { resolveNotebookDisplayTitle, useNotebookDisplayTitle } from '@/lib/notebookTitleStore';
import { createJournalNoteFromWorkout } from '../services/journalWorkout';
import { pendingRuntimes } from '../runtimeStore';
import { dayPath, notePath, notebookPath, runPath } from '../lib/routes';
import { Play, RefreshCw } from 'lucide-react';
import { useNotePageNav, type NoteHelpfulAction } from './shared/useNotePageNav';
import { NoteSourceSplitButton, buildProvenanceSection } from './shared/NoteSourceChrome';
import { feedPath } from '@/lib/routes';
import {
  ChangedSinceRunBanner,
  NoteContextNav,
  OfflineIndexedSummaryCard,
  isLazyBodyStale,
  loadIndexedSummaryMetadata,
  needsLazyBodyHydration,
  noteOwnership,
  revisionLinks,
  useNoteContextLinks,
  type IndexedSummaryData,
} from './shared/noteContextLinks';
import { useScriptBlockCommands } from '../hooks/useScriptBlockCommands';
import { shareBlock, openBlockInPlayground } from '../services/openInPlayground';
import { PageActions } from './shared/PageActions';
import { useNav } from '../nav/NavContext';
import { ResponsiveActions } from '../nav/ResponsiveActions';
import { toast } from '@/hooks/use-toast';
import { localDateKey } from '@/lib/dateFormat';
import { useNotebookTitlesVersion } from '@/lib/notebookTitleStore';
import { useEnsureNotebookTitle } from '../hooks/useEnsureNotebookTitle';

export interface NotebookItemPageProps {
  slug: string;
  itemDate: string;
  item: string;
  theme: string;
  onViewCreated?: (view: EditorView) => void;
  onScrollToSection?: (id: string) => void;
}

export function NotebookItemPage({
  slug,
  itemDate,
  item,
  theme,
  onViewCreated,
}: NotebookItemPageProps) {
  const navigate = useNavigate();
  const { openPeek, closePeek } = useNav();
  const [searchParams] = useSearchParams();
  const feedParam = searchParams.get('feed') ?? undefined;
  const remoteParam = searchParams.get('remote') ?? undefined;

  const files = useSeedContent();
  useEffect(() => {
    void preloadScopedEditorCatalog(toNotebookId(slug));
    return () => {
      void preloadScopedEditorCatalog(undefined);
    };
  }, [slug]);
  const [storedNote, setStoredNote] = useState<Note | null>(null);
  const [resolvedRemote, setResolvedRemote] = useState<ResolvedRemoteWorkout | null>(null);
  const [resolvingNote, setResolvingNote] = useState(true);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [offlineSummary, setOfflineSummary] = useState<IndexedSummaryData | null>(null);
  const [remoteRetryTick, setRemoteRetryTick] = useState(0);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [noteRevisions, setNoteRevisions] = useState<NoteRevision[]>([]);
  const [showPinnedSnapshot, setShowPinnedSnapshot] = useState(false);
  const [forkOpen, setForkOpen] = useState(false);

  const notebookItem = useMemo(() => {
    if (storedNote) {
      return { id: item, name: storedNote.title || item, content: storedNote.rawContent, date: itemDate };
    }
    if (!files) return undefined;
    return findNotebookItem(buildScriptNotebooks(files).find((n) => n.id === slug), itemDate, item);
  }, [storedNote, files, slug, itemDate, item]);

  useEffect(() => {
    let cancelled = false;
    setResolvingNote(true);
    setStoredNote(null);
    setResolvedRemote(null);
    setRemoteError(null);
    setOfflineSummary(null);
    setShowPinnedSnapshot(false);
    const targetSourceId = `notebook:${slug}/${itemDate}/${item}`;
    const resolveLocalOrRemote = async () => {
      try {
        const decodedItem = (() => {
          try { return decodeURIComponent(item); } catch { return item; }
        })();
        const itemLower = decodedItem.toLowerCase();
        const itemSlug = itemLower.trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const nbId = toNotebookId(slug);
        const notes = await storageService.getAllNotes().catch(() => [] as Note[]);
        if (cancelled) return;
        const inNotebook = (n: Note): boolean =>
          n.notebookId === nbId ||
          Boolean(n.notebookIds?.includes(nbId)) ||
          (slug === 'journal' && (n.type === 'journal' || !n.notebookId));
        const found = notes.find(
          (n) =>
            (remoteParam && n.id === remoteParam) ||
            n.id === decodedItem ||
            n.sourceId === targetSourceId ||
            n.sourcePath?.includes(`${slug}/${itemDate}/${decodedItem}`) ||
            (inNotebook(n) && (
              n.title?.toLowerCase() === itemLower ||
              (itemSlug.length > 0 && n.title?.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') === itemSlug)
            )),
        );
        if (found) {
          if (needsLazyBodyHydration(found)) {
            setRemoteLoading(true);
            const feedIdForStub = feedParam ?? found.feedSourceId;
            const locator = feedIdForStub
              ? `remote:${feedIdForStub}:${found.id}`
              : found.id;
            const isStaleCachedBody = isLazyBodyStale(found);
            try {
              const res = await resolveRemoteWorkout(locator, {
                storage: storageService.storage,
                forceRefresh: isStaleCachedBody,
                ...(feedIdForStub ? { feedId: feedIdForStub } : {}),
              });
              if (cancelled) return;
              if (res) {
                setResolvedRemote(res);
                setStoredNote(res.note);
                setOfflineSummary(null);
                return;
              }
              const meta = lookupRemoteRecord(found.id);
              const summary = await loadIndexedSummaryMetadata(found, {
                remoteEfforts: meta?.record.efforts,
                remoteTags: meta?.record.tags,
                remoteStatements: meta?.record.statements,
                errorMessage: 'This workout body could not be downloaded while offline.',
              });
              if (cancelled) return;
              setStoredNote(found);
              setOfflineSummary(summary);
              return;
            } catch (lazyErr) {
              if (cancelled) return;
              const meta = lookupRemoteRecord(found.id);
              const summary = await loadIndexedSummaryMetadata(found, {
                remoteEfforts: meta?.record.efforts,
                remoteTags: meta?.record.tags,
                remoteStatements: meta?.record.statements,
                errorMessage:
                  lazyErr instanceof Error
                    ? lazyErr.message
                    : 'Unable to download this workout body while offline.',
              });
              if (cancelled) return;
              setStoredNote(found);
              setOfflineSummary(summary);
              return;
            } finally {
              if (!cancelled) setRemoteLoading(false);
            }
          }
          setStoredNote(found);
          setResolvedRemote(null);
          return;
        }
        const bundledMatch = files
          ? findNotebookItem(buildScriptNotebooks(files).find((n) => n.id === slug), itemDate, item)
          : undefined;
        if (bundledMatch) return;

        const remoteCandidates = await playgroundFeedCatalogStore
          .getRemoteNotebookNotes(slug, feedParam)
          .catch(() => [] as Note[]);
        if (cancelled) return;
        const matchedRemote = remoteCandidates.find((r) => {
          const parsed = parseRemoteNoteId(r.id);
          const uuid = parsed.isRemote ? parsed.uuid : r.id;
          return (
            (remoteParam && (uuid === remoteParam || r.id === remoteParam)) ||
            r.title.toLowerCase() === item.toLowerCase() ||
            r.sourceId?.toLowerCase().endsWith(`/${item.toLowerCase()}`) ||
            r.sourcePath?.toLowerCase().includes(`/${item.toLowerCase()}.`)
          );
        });
        const locator =
          remoteParam && feedParam
            ? `remote:${feedParam}:${remoteParam}`
            : matchedRemote
              ? matchedRemote.id
              : remoteParam;
        if (!locator) return;

        setRemoteLoading(true);
        try {
          const res = await resolveRemoteWorkout(locator, {
            storage: storageService.storage,
            ...(feedParam ? { feedId: feedParam } : {}),
          });
          if (cancelled) return;
          if (!res) {
            const meta = lookupRemoteRecord(locator);
            if (matchedRemote || meta) {
              const summary = await loadIndexedSummaryMetadata(
                matchedRemote ?? {
                  id: meta!.record.uuid,
                  title: meta!.record.title ?? meta!.record.uuid,
                  tags: meta!.record.tags,
                  sourceRevision: meta!.record.version,
                  retention: 'indexed',
                },
                {
                  remoteEfforts: meta?.record.efforts,
                  remoteTags: meta?.record.tags,
                  remoteStatements: meta?.record.statements,
                  errorMessage: 'This workout could not be fetched from its feed.',
                },
              );
              if (!cancelled) setOfflineSummary(summary);
            } else {
              setRemoteError('This workout could not be fetched from its feed.');
            }
          } else {
            setResolvedRemote(res);
            setStoredNote(res.note);
            setOfflineSummary(null);
          }
        } catch (err) {
          if (!cancelled) {
            const meta = lookupRemoteRecord(locator);
            if (matchedRemote || meta) {
              const summary = await loadIndexedSummaryMetadata(
                matchedRemote ?? {
                  id: meta!.record.uuid,
                  title: meta!.record.title ?? meta!.record.uuid,
                  tags: meta!.record.tags,
                  sourceRevision: meta!.record.version,
                  retention: 'indexed',
                },
                {
                  remoteEfforts: meta?.record.efforts,
                  remoteTags: meta?.record.tags,
                  remoteStatements: meta?.record.statements,
                  errorMessage: err instanceof Error ? err.message : 'Unable to fetch workout from feed.',
                },
              );
              if (!cancelled) setOfflineSummary(summary);
            } else {
              setRemoteError(err instanceof Error ? err.message : 'Unable to fetch workout from feed.');
            }
          }
        } finally {
          if (!cancelled) setRemoteLoading(false);
        }
      } finally {
        if (!cancelled) setResolvingNote(false);
      }
    };
    void resolveLocalOrRemote();
    return () => {
      cancelled = true;
    };
  }, [slug, itemDate, item, files, feedParam, remoteParam, remoteRetryTick]);

  const playgroundCategory = `notebook/${slug}/${itemDate}`;
  const { content, loading: contentLoading, noteBlocks, sourceRevision } = usePlaygroundContent({
    category: playgroundCategory,
    name: item,
    mdContent: resolvedRemote?.note.rawContent ?? notebookItem?.content ?? '',
    seedOnMount: false,
  });

  const [scriptBlocks, setScriptBlocks] = useState<ScriptBlock[]>([])
  const noteId = `notebook/${slug}/${itemDate}/${item}`;
  const canonicalNoteId = resolvedRemote?.canonicalNoteId ?? storedNote?.id ?? noteId;
  const runTargetId = resolvedRemote?.remoteNoteId ?? canonicalNoteId;
  const effectiveContent = resolvedRemote?.note.rawContent ?? storedNote?.rawContent ?? content;
  const effectiveBlocks = resolvedRemote?.note.blocks ?? storedNote?.blocks ?? noteBlocks;
  const effectiveRevision = resolvedRemote?.note.sourceRevision ?? storedNote?.sourceRevision ?? sourceRevision;
  const displayTitle = resolvedRemote?.note.title || notebookItem?.name || item;

  useEffect(() => {
    setSessions([]);
    setNoteRevisions([]);
    const refresh = () => {
      void storageService.getSessionsForNote(canonicalNoteId).then(setSessions).catch(() => {});
      void journalSchedule.listNoteRevisions(canonicalNoteId).then(setNoteRevisions).catch(() => {});
    };
    refresh();
    const unsub = onResultSaved((saved) => {
      if (saved.noteId === canonicalNoteId) refresh();
    });
    return () => {
      unsub();
    };
  }, [canonicalNoteId]);

  const ownershipMeta = useMemo(() => {
    const stub = resolvedRemote?.note ?? storedNote;
    return resolveOwnershipPresentation(stub, {
      noteId: runTargetId,
      notebookOrigin: stub ? notebookOriginOfItem(stub) : feedParam ? 'feed' : undefined,
      resolvedNotebookId: toNotebookId(slug),
      fallbackReadOnly: true,
    });
  }, [resolvedRemote?.note, storedNote, runTargetId, feedParam, slug]);

  const buildRemoteResolver = useCallback(
    () => async (id: string) => {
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
        notebookSlug: meta?.notebookSlug ?? slug,
        record: meta?.record,
      };
    },
    [feedParam, slug],
  );

  const itemPath = `/notebook/${encodeURIComponent(slug)}/${itemDate}/${encodeURIComponent(item)}`;

  const handleStartWorkout = useCallback(
    async (block: ScriptBlock) => {
      try {
        const runtimeId = uuidv7();
        const resolveRemote = buildRemoteResolver();
        const noteExists = Boolean(storedNote || resolvedRemote);
        if (noteExists) {
          const captured = await captureStoredRun(runTargetId, block, runtimeId, 'journal', {
            resolveRemoteWorkout: resolveRemote,
          });
          const refreshed = await storageService.getNote(captured.note.id).catch(() => undefined);
          if (refreshed) setStoredNote(refreshed);
          pendingRuntimes.set(runtimeId, { block: captured.block, noteId: captured.note.id, captured, returnTo: itemPath });
          void navigate(runPath(captured.session.id));
          return;
        }
        const captured = await captureRun(
          {
            noteId: canonicalNoteId,
            rawContent: effectiveContent,
            blocks: effectiveBlocks,
            expectedSourceRevision: effectiveRevision,
            metadata: { title: displayTitle },
          },
          block,
          runtimeId,
          'journal',
          undefined,
          { deferPersist: true },
        );
        pendingRuntimes.set(runtimeId, { block: captured.block, noteId: captured.note.id, captured, returnTo: itemPath });
        void navigate(runPath(captured.session.id));
      } catch (error) {
        toast({ title: 'Workout not started', description: error instanceof Error ? error.message : 'Save failed. Your draft is kept.', variant: 'destructive' });
      }
    },
    [buildRemoteResolver, storedNote, resolvedRemote, runTargetId, canonicalNoteId, effectiveContent, effectiveBlocks, effectiveRevision, displayTitle, itemPath, navigate],
  );

  const handleAddToToday = useCallback(async (block: ScriptBlock) => {
    try {
      const journalNote = await createJournalNoteFromWorkout({
        workoutName: displayTitle,
        category: slug,
        sourceNoteId: runTargetId,
        sourceNoteLabel: ownershipMeta.feedLabel ?? resolveNotebookDisplayTitle(slug),
        sourceNotePath: itemPath,
        wodContent: block.content,
        resolveRemoteWorkout: buildRemoteResolver(),
      });
      const today = localDateKey(new Date());
      toast({
        title: 'Added to journal',
        description: journalNote.journalDate === today ? `Added to today's journal` : `Added to ${journalNote.journalDate}`,
        action: {
          label: 'Open',
          onAction: () => navigate(dayPath(journalNote.journalDate ?? today)),
        },
      });
    } catch {
      toast({ title: 'Error', description: 'Could not add to journal', variant: 'destructive' });
    }
  }, [slug, displayTitle, itemPath, runTargetId, ownershipMeta.feedLabel, buildRemoteResolver, navigate]);

  const [pendingScheduleBlock, setPendingScheduleBlock] = useState<ScriptBlock | null>(null);

  const handleScheduleBlock = useCallback(async (block: ScriptBlock, date: Date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const dateKey = `${y}-${m}-${d}`;
    try {
      await createJournalNoteFromWorkout({
        workoutName: displayTitle,
        category: slug,
        sourceNoteId: runTargetId,
        sourceNoteLabel: ownershipMeta.feedLabel ?? resolveNotebookDisplayTitle(slug),
        sourceNotePath: itemPath,
        wodContent: block.content,
        date: date,
        resolveRemoteWorkout: buildRemoteResolver(),
      });
      void navigate(dayPath(dateKey));
      toast({
        title: 'Scheduled',
        description: `Added to journal for ${dateKey}`,
        action: {
          label: 'Open',
          onAction: () => navigate(dayPath(dateKey)),
        },
      });
    } catch {
      toast({ title: 'Error', description: 'Could not schedule workout', variant: 'destructive' });
    }
  }, [slug, displayTitle, itemPath, runTargetId, ownershipMeta.feedLabel, buildRemoteResolver, navigate]);

  // Whiteboard notebook-member L3: Add to today, Plan, Open in playground
  // after the outline — page-level shortcuts over the first runnable block
  // (each block keeps its own command bar). Index deps on scriptBlocks keep
  // the published closures fresh.
  const firstWodBlock = useMemo(
    () => scriptBlocks.find(b => b.dialect === 'time' || b.dialect === 'log') ?? null,
    [scriptBlocks],
  );
  const itemHelpfulActions = useMemo<NoteHelpfulAction[]>(() => {
    const actions: NoteHelpfulAction[] = [];
    if (firstWodBlock) {
      actions.push({
        id: 'run-workout',
        label: ownershipMeta.isNonOwned ? 'Start / Log Workout' : 'Run Workout',
        icon: Play,
        group: 'primary',
        testId: TEST_IDS.L3_RUN_WORKOUT,
        onRun: () => { void handleStartWorkout(firstWodBlock); },
      });
    }
    if (!firstWodBlock) return actions;
    actions.push(
      { id: 'add-to-today', label: 'Add to today', onRun: () => void handleAddToToday(firstWodBlock) },
      { id: 'plan', label: 'Plan for a date', onRun: () => setPendingScheduleBlock(firstWodBlock) },
      { id: 'open-in-playground', label: 'Open in playground', onRun: () => void openBlockInPlayground(firstWodBlock, navigate) },
    );
    return actions;
  }, [firstWodBlock, ownershipMeta.isNonOwned, handleStartWorkout, handleAddToToday, navigate]);

  // Canonical corpus id (`notebook/<slug>/<date>/<item>`) drives ownership
  // and the block indexes. Notebook runs stamp the listing path as
  // sourceNote, so per-item journal-copy backlinks don't exist in the data.
  const corpusId = `notebook/${slug}/${itemDate}/${item}`;

  useNotePageNav({
    content: effectiveContent,
    scriptBlocks,
    onStartWorkout: (block) => {
      void handleStartWorkout(block);
    },
    noteId: corpusId,
    helpfulActions: itemHelpfulActions,
  });

  const notebookTitlesVersion = useNotebookTitlesVersion();
  useEnsureNotebookTitle(slug);
  const ownership = useMemo(() => noteOwnership({ id: corpusId, type: 'note' }), [corpusId, notebookTitlesVersion]);
  const contextData = useNoteContextLinks({
    noteId: corpusId,
    stamps: ownership.stamps,
    liveContent: effectiveContent,
    revision: effectiveRevision,
  });

  const commands = useScriptBlockCommands('notebook-readonly', {
    onPlay: (block) => {
      void handleStartWorkout(block);
    },
    onShare: shareBlock,
    onAddToToday: (block) => {
      void handleAddToToday(block);
    },
    onSchedule: setPendingScheduleBlock,
    onOpenInPlayground: (block) => {
      void openBlockInPlayground(block, navigate);
    },
  });

  const notebookTitle = useNotebookDisplayTitle(slug);
  const headerParent = ownership.up?.to
    ? { label: ownership.up.title, to: ownership.up.to }
    : { label: notebookTitle, to: notebookPath(slug) };

  const currentRevision = effectiveRevision ?? 1;
  const staleSessions = useMemo(
    () => sessions.filter((s) => typeof s.noteSourceRevision === 'number' && s.noteSourceRevision < currentRevision),
    [sessions, currentRevision],
  );
  const oldestStaleRevision = useMemo(
    () => (staleSessions.length > 0 ? Math.min(...staleSessions.map((s) => s.noteSourceRevision!)) : undefined),
    [staleSessions],
  );
  const pinnedSnapshot = useMemo(
    () => (oldestStaleRevision !== undefined ? noteRevisions.find((r) => r.version === oldestStaleRevision) : undefined),
    [noteRevisions, oldestStaleRevision],
  );
  const contextWithRevisions = useMemo(() => {
    if (noteRevisions.length === 0) return contextData;
    return {
      ...contextData,
      revisions: revisionLinks(noteRevisions, currentRevision, () => setShowPinnedSnapshot(true)),
    };
  }, [contextData, noteRevisions, currentRevision]);

  const castTransport = useCastTransport();
  const isWorkoutUnavailable =
    !contentLoading &&
    !resolvingNote &&
    !remoteLoading &&
    !offlineSummary &&
    Boolean(remoteError || (!storedNote && !notebookItem && !resolvedRemote && !effectiveContent.trim()));

  // When a non-local/remote note fails to load, return the Chromecast receiver
  // to idle so the TV stays cleanly browsable instead of freezing on a stale view.
  useEffect(() => {
    if (!isWorkoutUnavailable || !castTransport?.connected) return;
    try {
      castTransport.send({ type: 'rpc-workbench-update', mode: 'idle' });
    } catch {
      // Ignore transient disconnect
    }
  }, [isWorkoutUnavailable, castTransport]);

  if (contentLoading || resolvingNote || remoteLoading) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground" role="status">
        {remoteLoading ? 'Loading workout from feed…' : 'Loading…'}
      </div>
    );
  }

  if (offlineSummary) {
    return (
      <div className="flex flex-1 flex-col px-4 py-6">
        <OfflineIndexedSummaryCard
          summary={offlineSummary}
          onRetry={() => setRemoteRetryTick(t => t + 1)}
          onQueueSync={() => {
            const meta = lookupRemoteRecord(offlineSummary.noteId);
            const parsedSummaryId = parseRemoteNoteId(offlineSummary.noteId);
            const canonicalSummaryId =
              meta?.record.uuid ??
              (parsedSummaryId.isRemote ? parsedSummaryId.uuid : offlineSummary.noteId);
            const queueFeedId =
              feedParam ??
              storedNote?.feedSourceId ??
              meta?.feedId ??
              (parsedSummaryId.isRemote ? parsedSummaryId.feedId : undefined);
            const queueNotebookSlug = meta?.notebookSlug ?? slug;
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
            ).catch(() => undefined);
            toast({
              title: 'Queued for sync',
              description: 'Full workout body will download automatically when back online.',
            });
          }}
          onBrowseFeeds={() => navigate('/feeds')}
        />
      </div>
    );
  }

  if (isWorkoutUnavailable) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center" role="alert">
        <p className="text-sm font-semibold text-foreground">Workout unavailable</p>
        <p className="max-w-md text-xs text-muted-foreground">
          {remoteError ?? `Could not find "${item}" in notebook "${slug}".`}
        </p>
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
    );
  }

  return (
    <>
      <JournalPageShell
        parent={headerParent}
        title={displayTitle}
        actions={
          <div className="flex items-center gap-2">
            <ResponsiveActions label="Workout actions" />
            <PageActions
              mode="notebook-readonly"
              currentWorkout={{ name: displayTitle, content: effectiveContent }}
              index={[]}
            />
          </div>
        }
        actionsPrefix={
          <ResponsiveActions label="Source actions">
            <NoteSourceSplitButton
              sourcePill={
                <PublicationPill
                  iconOnly
                  noteId={canonicalNoteId}
                  notebookId={storedNote?.notebookId ?? resolvedRemote?.note.notebookId ?? toNotebookId(slug)}
                  sessions={sessions}
                  isReadOnlyFeedNote={ownershipMeta.isNonOwned}
                  note={storedNote ?? resolvedRemote?.note}
                  ownershipOverride={ownershipMeta.ownership}
                  resolveFeedLabel={(id) => feedSourceById(id)?.label}
                  resolveRemoteWorkoutFn={buildRemoteResolver()}
                  onCloneRequest={() => setForkOpen(true)}
                  onForked={(forked) => { void navigate(`${notePath(forked.id)}?edit=1`); }}
                />
              }
              onFork={() => setForkOpen(true)}
            />
          </ResponsiveActions>
        }
        editor={
          <div className="flex flex-col gap-4 px-4 py-6 sm:px-6 min-w-0 max-w-full">
            <NoteContextNav data={contextWithRevisions} up={ownership.up} peekMode onPeekEntity={openPeek} trailingSections={buildProvenanceSection([
              {
                id: 'notebook',
                label: notebookTitle,
                to: `${notebookPath(slug)}${feedParam ? `?feed=${encodeURIComponent(feedParam)}` : ''}`,
              },
              ...(feedParam ? [{ id: 'feed', label: ownershipMeta.feedLabel || feedParam, to: feedPath(feedParam) }] : []),
              ...(storedNote ? [{ id: 'local-copy', label: 'Open local note', to: notePath(storedNote.id) }] : []),
            ])} />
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
            <NoteEditor
              key={canonicalNoteId}
              readonly={true}
              value={effectiveContent}
              onChange={() => {}}
              noteId={canonicalNoteId}
              noteBlocks={effectiveBlocks}
              sourceRevision={effectiveRevision}
              commands={commands}
              enableInlineRuntime={false}
              onViewCreated={onViewCreated}
              theme={theme}
              showLineNumbers={false}
              onBlocksChange={setScriptBlocks}
              onPeekEntity={openPeek}
              onClosePeek={closePeek}
            />
            <WorkoutSessionsList
              sessions={sessions}
              onPeekSession={
                openPeek
                  ? (sess) =>
                      openPeek({
                        kind: 'session',
                        sessionId: sess.id,
                        title: displayTitle,
                      })
                  : undefined
              }
            />
          </div>
        }
      />
      <ForkToMyNotesDialog
        open={forkOpen}
        onOpenChange={setForkOpen}
        sourceNoteId={runTargetId}
        sourceTitle={displayTitle}
        storageInstance={storageService.storage}
        resolveRemoteWorkoutFn={buildRemoteResolver()}
        fallbackRemote={!storedNote && effectiveContent ? {
          title: displayTitle,
          content: effectiveContent,
          feedId: feedParam,
          notebookSlug: slug,
        } : undefined}
        onForked={(forked) => { void navigate(`${notePath(forked.id)}?edit=1`); }}
      />
      {pendingScheduleBlock && (
        <EditorDialog
          open
          onClose={() => setPendingScheduleBlock(null)}
          title="Schedule workout"
        >
            <CalendarCard
              selectedDate={null}
              onDateSelect={(date) => {
                void handleScheduleBlock(pendingScheduleBlock, date)
                setPendingScheduleBlock(null)
              }}
            />
        </EditorDialog>
      )}
    </>
  );
}
