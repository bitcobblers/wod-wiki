/**
 * DashboardViewPage — renders a dashboard at /dashboard/:slug.
 *
 * The slug resolves to one of two sources (useDashboardSource):
 *  - vault: an editable note — View/Edit mode toggle; edit mode exposes
 *    arrangement (add/edit/duplicate/remove/reorder/size) — every write goes
 *    through journalNotes after a FRESH read, identity-guarded by the
 *    widget's key + body so a stale parse can never retarget another widget.
 *  - prebuilt: a read-only seed (markdown/dashboards/) — widgets carry an
 *    always-visible inspect affordance (query + live preview in the shared
 *    composer, read-only) plus a "Clone to vault" action that stamps the
 *    slug and turns it editable.
 *
 * Authoring (add/edit/inspect) runs in the shared WidgetComposerDialog on
 * the EditorDialog shell; header actions (range, units, mode) ride the
 * ResponsiveActions module so they survive the mobile-hidden page header.
 *
 * The bare /dashboard route (no slug) is the WQL explorer — a separate page.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@bitcobblers/wod-wiki-ui/primitives';
import { queryService } from '@/services/queryService';
import { TEST_IDS } from '@/lib/testIds';
import {
  useAnalyticsUnitPreference,
  DashboardView,
  type DashboardHeadingAnchor,
} from '@bitcobblers/wod-wiki-ui';
import { useAnalyticsRange } from '../../hooks/useAnalyticsRange';
import { journalNotes } from '../../services/journalNotes';
import { dashboardNotes } from '../../services/dashboardNotes';
import { notifyDashboardsChanged } from '../../services/dashboardEvents';
import { parseFrontmatter, serializeFrontmatter } from '@/lib/frontmatter';
import { storageService } from '@/services/storage';
import { notePath } from '@/lib/routes';
import { toast } from '@/hooks/use-toast';
import { setSurfaceBusy } from '@/agent/surfaceBridges';
import { onSampleDataChanged } from '@/services/analytics/sample';
import { onResultSaved } from '@/services/resultRecorder';
import { SEED_BROADCAST_CHANNEL } from '@/types/seed';
import { feedProgressLabel } from '@/services/feed/feedProgress';
import { useFeedImportEpoch, useFeedSyncProgress } from '@/services/feed/feedReadiness';
import {
  StickyPageHeader,
  useMobileQuerySlot,
  PAGE_SHELL_CONTAINER_CLASS,
  PAGE_SHELL_CONTENT_SURFACE_CLASS,
} from '@/panels/page-shells';
import { useIsMobile } from '../../hooks/useIsMobile';
import { StreamQueryBar } from '../stream/StreamQueryBar';
import { paletteExecute } from '../../services/wqlSearchSource';
import { cn } from '@/lib/utils';
import { toEntry, blockToEntry } from '../../lib/entryMapper';
import { entryOpenHref } from '../../lib/entryActions';
import {
  parseDashboardNote,
  type WidgetOpResult,
  buildDashboardDocument,
  defaultTokenValues,
  normalizeDashboardTitle,
  validateDashboardTitle,
  setDashboardTokenValue,
  extractNoteWqlOverride,
  type DashboardWidget as ModelWidget,
  appendWidget,
  duplicateWidget,
  moveWidget,
  removeWidget,
  resizeWidget,
  updateWidget,
} from '@bitcobblers/wod-wiki-wql';
import { useDashboardSource } from '../../hooks/useDashboards';
import { analyticsExplorerPath, dashboardsPath, dashboardViewPath, effortPath, sessionDetailPath } from '../../lib/routes';
import { clearContextualPageSources, setContextualPageSources } from '@/services/queryService';
import { useNav, useOptionalNav, type L3ActionItem } from '../../nav/NavContext';
import { entryToPeekTarget } from '../../nav/peekUrl';
import type { NavItemL3 } from '../../nav/navTypes';
import { PageActions } from '../../pages/shared/PageActions';
import type { GroupedL3ActionItem } from '../../pages/shared/useNotePageNav';

import { SampleDataPrompt } from '../analytics/SampleDataPrompt';
import { WidgetComposerDialog, type WidgetComposerApply } from './WidgetComposerDialog';

/** Sticky-page-title anchor — the surface for the note's `#` h1 / doc.title L3 entry. */
const TITLE_ANCHOR = 'dashboard-title';

type ComposerState =
  | { mode: 'add'; expectedRaw: string }
  | { mode: 'edit' | 'inspect'; widget: ModelWidget; expectedRaw: string };

export function DashboardViewPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const mobileSlot = useMobileQuerySlot();
  const [weeks] = useAnalyticsRange();
  const { unit: preferredUnit } = useAnalyticsUnitPreference();
  const { rangeStart, rangeEnd } = useMemo(() => {
    const now = Date.now();
    return { rangeStart: now - weeks * 7 * 86400000, rangeEnd: now };
  }, [weeks]);

  // refreshKey forces re-resolution after a clone or an edit write-back.
  const [refreshKey, setRefreshKey] = useState(0);
  // dataRefreshKey invalidates widget queries & empty-state probes on store writes
  // (saved workout runs, sample data load/purge, or finished feed imports) without
  // reloading the underlying dashboard note definition.
  const [dataRefreshKey, setDataRefreshKey] = useState(0);
  const feedImportEpoch = useFeedImportEpoch();
  const prevFeedImportEpoch = useRef(feedImportEpoch);
  useEffect(() => {
    if (feedImportEpoch !== prevFeedImportEpoch.current) {
      prevFeedImportEpoch.current = feedImportEpoch;
      setDataRefreshKey((k) => k + 1);
    }
  }, [feedImportEpoch]);

  useEffect(() => {
    const bump = () => setDataRefreshKey((k) => k + 1);
    const unsubResult = onResultSaved(bump);
    const unsubSample = onSampleDataChanged(bump);
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(SEED_BROADCAST_CHANNEL);
        channel.onmessage = (event) => {
          const kind = (event.data as { kind?: string } | null)?.kind;
          if (kind === 'seed-imported' || kind === 'seed-removed') bump();
        };
      } catch {
        // Cross-tab seed broadcast unavailable; in-tab subscriptions stay active.
      }
    }
    return () => {
      unsubResult();
      unsubSample();
      channel?.close();
    };
  }, []);

  // Board-emptiness probe: an O(1) event count gates the fresh-profile CTA
  // card — widgets render their own empty states once facts exist.
  const [hasFacts, setHasFacts] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    void storageService.countEvents().then((n) => {
      if (!cancelled) setHasFacts(n > 0);
    });
    return () => { cancelled = true; };
  }, [refreshKey, dataRefreshKey]);
  const { source, loading } = useDashboardSource(slug, refreshKey);

  const parsed = useMemo(() => {
    if (!source?.rawContent) return null;
    const { meta, sections } = parseDashboardNote(source.rawContent);
    return { doc: buildDashboardDocument(sections, meta), sections };
  }, [source]);
  const document = parsed?.doc ?? null;
  const initialScopeWql = useMemo(() => {
    if (!source?.rawContent) return '';
    const fromWql = extractNoteWqlOverride(source.rawContent);
    if (fromWql) return fromWql;
    const { meta } = parseFrontmatter(source.rawContent);
    const scopeVal = meta['dashboard.scope'];
    if (Array.isArray(scopeVal)) return scopeVal[0] ?? '';
    return typeof scopeVal === 'string' ? scopeVal : '';
  }, [source?.rawContent]);
  const [scopeQueryDraft, setScopeQueryDraft] = useState('');
  useEffect(() => {
    setScopeQueryDraft(initialScopeWql);
  }, [initialScopeWql]);
  // L3 outline: every entry targets a real surface — doc.title the sticky
  // page header, standalone note headings their own grid heading row, and
  // each query block its widget card. Titled headings (buildDashboardDocument
  // adjacency) surface as their widget entry's label.
  const { setL3Items, setL3Actions, setAnalyticsControls, registerScrollFn } = useNav();
  const optionalNav = useOptionalNav();
  const resolveDashboardItem = useCallback(
    (item: { id: string; title?: string; blockContentId?: string }) => {
      const record = item as Record<string, unknown>;
      if (typeof record.resultId === 'string' && record.resultId.trim()) {
        const sessionId = record.resultId.trim();
        return {
          href: sessionDetailPath(sessionId),
          peekTarget: { kind: 'session' as const, sessionId, title: item.title },
        };
      }
      if (typeof record.slug === 'string' && record.slug.trim() && 'baseAttributes' in record) {
        const slug = record.slug.trim();
        return {
          href: effortPath(slug),
          peekTarget: { kind: 'effort' as const, slug, label: item.title },
        };
      }
      const isBlock = 'blockContentId' in item || 'dataType' in item;
      const entry = isBlock
        ? blockToEntry(item as unknown as Parameters<typeof blockToEntry>[0])
        : toEntry(item as unknown as Parameters<typeof toEntry>[0]);
      return {
        href: entryOpenHref(entry),
        peekTarget: entryToPeekTarget(entry),
      };
    },
    [],
  );
  const outline = useMemo(() => {
    if (!parsed) return { headings: [], items: [] as NavItemL3[] };
    const { doc, sections } = parsed;
    const titled = new Set<number>();
    sections.forEach((s, i) => {
      if (s.type !== 'query') return;
      const above = sections[i - 1];
      if (above?.type === 'markdown' && above.subtype === 'paragraph') {
        const h = sections[i - 2];
        if (h?.type === 'markdown' && h.subtype === 'heading') titled.add(i - 2);
      } else if (above?.type === 'markdown' && above.subtype === 'heading') {
        titled.add(i - 1);
      }
    });
    const headings: DashboardHeadingAnchor[] = [];
    const items: NavItemL3[] = [];
    if (doc.title) {
      items.push({ id: TITLE_ANCHOR, label: doc.title, level: 3, action: { type: 'scroll', sectionId: TITLE_ANCHOR } });
    }
    let widgetIdx = 0;
    sections.forEach((s, i) => {
      if (s.type === 'markdown' && s.subtype === 'heading') {
        if (titled.has(i) || /^#\s/.test(s.content)) return; // level 1 = the page title surface above
        const id = `note-h${i}`;
        const text = s.content.replace(/^#+\s*/, '');
        headings.push({ id, level: /^#+/.exec(s.content)?.[0].length ?? 2, text, beforeWidget: widgetIdx });
        items.push({ id, label: text, level: 3, action: { type: 'scroll', sectionId: id } });
        return;
      }
      if (s.type !== 'query') return;
      const w = doc.widgets[widgetIdx];
      if (!w) return;
      widgetIdx++;
      const sectionId = `widget-${w.key}`;
      items.push({ id: sectionId, label: w.title || w.body, level: 3, action: { type: 'scroll', sectionId } });
    });
    return { headings, items };
  }, [parsed]);
  // Declared early so the L3 actions below can close over them.
  const [editMode, setEditMode] = useState(false);
  const [composer, setComposer] = useState<ComposerState | null>(null);
  // WW (late finding #7): user-created dashboards had no delete affordance.
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const handleDeleteDashboard = useCallback(async () => {
    if (!source?.editable || !source.noteId) return;
    await dashboardNotes.deleteDashboard(source.noteId);
    setConfirmDeleteOpen(false);
    void navigate(dashboardsPath());
  }, [source, navigate]);

  // WW-254: accessible rename dialog for user-created dashboards.
  const resolvedTitle = document?.title || source?.title || '';
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameDirty, setRenameDirty] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const activeRenameError = renameError ?? (renameDirty ? validateDashboardTitle(renameValue) : null);
  const openRenameDialog = useCallback(() => {
    if (!source?.editable) return;
    setRenameValue(resolvedTitle);
    setRenameDirty(false);
    setRenameError(null);
    setRenameOpen(true);
  }, [source?.editable, resolvedTitle]);

  const handleConfirmRename = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!source?.editable || !source.noteId || renaming) return;
      setRenameDirty(true);
      const validationError = validateDashboardTitle(renameValue);
      if (validationError) {
        setRenameError(validationError);
        return;
      }
      const normalized = normalizeDashboardTitle(renameValue);
      setRenaming(true);
      setRenameError(null);
      try {
        const renamed = await dashboardNotes.renameDashboard(source.noteId, normalized);
        setRenameOpen(false);
        setRenameDirty(false);
        if (renamed.slug !== source.slug) {
          void navigate(dashboardViewPath(renamed.slug), { replace: true });
        } else {
          setRefreshKey((k) => k + 1);
        }
      } catch (err) {
        setRenameError(err instanceof Error ? err.message : String(err));
      } finally {
        setRenaming(false);
      }
    },
    [source, renaming, renameValue, navigate],
  );

  // Keep browser tab title synced with the resolved dashboard title.
  useEffect(() => {
    if (!resolvedTitle) return;
    const prevTitle = globalThis.document.title;
    globalThis.document.title = `Wod.Wiki - ${resolvedTitle}`;
    return () => {
      globalThis.document.title = prevTitle;
    };
  }, [resolvedTitle]);

  const [cloning, setCloning] = useState(false);
  const cloningRef = useRef(false);
  const handleClone = useCallback(async () => {
    if (!source || source.editable || cloningRef.current) return;
    cloningRef.current = true;
    setCloning(true);
    try {
      const created = await dashboardNotes.cloneDashboard(source.slug, source.rawContent, source.title);
      setRefreshKey((k) => k + 1); // re-resolve → vault clone shadows the seed
      setEditMode(true);
      const targetPath = created?.id ? notePath(created.id) : null;
      toast({
        title: 'Cloned to vault',
        description: `"${source.title}" is now an editable dashboard in your vault.`,
        ...(targetPath
          ? {
              action: {
                label: 'Open note',
                href: targetPath,
                onAction: (event) => {
                  const mouseEvent = event as MouseEvent | undefined;
                  if (mouseEvent && (mouseEvent.metaKey || mouseEvent.ctrlKey || mouseEvent.shiftKey || mouseEvent.altKey)) {
                    return;
                  }
                  event?.preventDefault();
                  void navigate(targetPath);
                },
              },
            }
          : {}),
      });
    } catch (err) {
      toast({
        title: 'Could not clone dashboard',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
      throw err;
    } finally {
      cloningRef.current = false;
      setCloning(false);
    }
  }, [source, navigate]);
  const handleCopyLink = useCallback(() => {
    void navigator.clipboard?.writeText(window.location.href)
  }, [])

  // L3 Slot 1 (Modifiers): Range + Units via AnalyticsControlsNav.
  useEffect(() => {
    setAnalyticsControls?.({ showRange: true, showUnits: true });
    return () => setAnalyticsControls?.(null);
  }, [setAnalyticsControls]);

  // L3 Slot 2 (Goto / "On this page"): pure structural headings + widget anchors.
  useEffect(() => {
    setL3Items(outline.items);
    return () => setL3Items([]);
  }, [outline.items, setL3Items]);

  // L3 Slot 3 ("Actions"): grouped Edit/Done (editable vault boards ONLY — never
  // shown on read-only prebuilt boards), Add widget, Rename dashboard,
  // Clone to vault (prebuilt), Copy link, and separated red Danger Delete dashboard.
  useEffect(() => {
    const actions: GroupedL3ActionItem[] = [
      ...(source?.editable
        ? [
            {
              id: 'helpful-edit',
              label: editMode ? 'Done' : 'Edit',
              icon: Pencil,
              testId: TEST_IDS.DASHBOARD_EDIT_TOGGLE,
              group: 'primary' as const,
              onRun: () => setEditMode(v => !v),
            },
            {
              id: 'helpful-add-widget',
              label: 'Add widget',
              icon: Plus,
              group: 'author' as const,
              onRun: () => {
                setEditMode(true);
                setComposer({ mode: 'add', expectedRaw: source.rawContent });
              },
            },
            {
              id: 'helpful-rename-dashboard',
              label: 'Rename dashboard',
              icon: Pencil,
              testId: TEST_IDS.L3_DASHBOARD_RENAME,
              group: 'author' as const,
              onRun: openRenameDialog,
            },
            {
              id: 'helpful-copy-link',
              label: 'Copy link',
              group: 'share' as const,
              onRun: handleCopyLink,
            },
            {
              id: 'helpful-delete-dashboard',
              label: 'Delete dashboard',
              icon: Trash2,
              testId: TEST_IDS.L3_DASHBOARD_DELETE,
              group: 'danger' as const,
              onRun: () => setConfirmDeleteOpen(true),
            },
          ]
        : [
            ...(source
              ? [
                  {
                    id: 'helpful-clone',
                    label: cloning ? 'Cloning…' : 'Clone to vault',
                    testId: TEST_IDS.L3_DASHBOARD_CLONE,
                    group: 'primary' as const,
                    onRun: () => {
                      if (!cloning) void handleClone().catch(() => {});
                    },
                  },
                ]
              : []),
            {
              id: 'helpful-copy-link',
              label: 'Copy link',
              group: 'share' as const,
              onRun: handleCopyLink,
            },
          ]),
    ];
    setL3Actions?.(actions as L3ActionItem[]);
    return () => setL3Actions?.([]);
  }, [editMode, cloning, source, openRenameDialog, handleClone, handleCopyLink, setL3Actions]);

  // Outline clicks scroll and flash. The component `document` (parsed
  // DashboardDocument) shadows the DOM global here — hence globalThis.
  // The context scroll slot is a single ref: restore plain scroll on unmount.
  useEffect(() => {
    registerScrollFn((id) => {
      const el = globalThis.document.getElementById(id);
      if (!el) return;
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 80, behavior: 'smooth' });
      if (typeof el.animate === 'function') {
        el.animate(
          [{ boxShadow: '0 0 0 3px hsl(var(--primary))' }, { boxShadow: '0 0 0 3px transparent' }],
          { duration: 1500, easing: 'ease-out' },
        );
      }
    });
    return () =>
      registerScrollFn((id) => {
        const el = globalThis.document.getElementById(id);
        if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 80, behavior: 'smooth' });
      });
  }, [registerScrollFn]);

  // Visible refusal surface for toolbar widget ops that lost the revision
  // race (a concurrent edit landed between render and write).
  const [actionError, setActionError] = useState<string | null>(null);

  // Every widget mutation: fresh read → revision check → guarded op →
  // single write. `expectedRaw` is the note revision captured when the
  // action started (editor open / toolbar click). The key+body guard alone
  // cannot tell apart two identical-query widgets swapped by a reorder —
  // the raw revision can. A mismatch THROWS: the caller surfaces the refusal
  // and keeps the draft; the board refreshes to the latest content.
  const mutateNote = useCallback(
    async (expectedRaw: string, mutate: (raw: string) => string | Extract<WidgetOpResult, { ok: true }> | null) => {
      if (!source?.editable || !source.noteId) return;
      const note = await journalNotes.getById(source.noteId);
      if (note.rawContent !== expectedRaw) {
        setRefreshKey((k) => k + 1);
        throw new Error('The dashboard changed elsewhere — this edit was not saved.');
      }
      const next = mutate(note.rawContent);
      if (next == null) {
        setRefreshKey((k) => k + 1);
        throw new Error('The widget changed on disk — this edit was not saved.');
      }
      await journalNotes.update(note, typeof next === 'string' ? next : next.note, typeof next === 'string' ? undefined : next);
      notifyDashboardsChanged();
      setRefreshKey((k) => k + 1);
    },
    [source],
  );

  const handleTokenChange = useCallback(
    async (name: string, value: string) => {
      if (!source?.editable || !source.noteId) return;
      // Fresh read — never patch frontmatter onto a stale rawContent closure.
      const note = await journalNotes.getById(source.noteId);
      const { meta, body } = parseFrontmatter(note.rawContent);
      const newMeta = setDashboardTokenValue(meta, name, value);
      const raw = `---\n${serializeFrontmatter(newMeta)}\n---\n${body}`;
      await journalNotes.update(note, raw);
      notifyDashboardsChanged();
      setRefreshKey((k) => k + 1);
    },
    [source],
  );

  const handleScopeQueryChange = useCallback(
    (nextWql: string) => {
      setScopeQueryDraft(nextWql);
      if (!source?.editable || !source.noteId) return;
      void journalNotes.getById(source.noteId).then(async (note) => {
        const { meta, body } = parseFrontmatter(note.rawContent);
        let nextMeta = { ...meta };
        delete nextMeta.wql;
        const trimmed = nextWql.trim();
        if (trimmed) {
          nextMeta = setDashboardTokenValue(nextMeta, 'scope', trimmed);
        } else {
          delete nextMeta['dashboard.scope'];
        }
        const raw = `---\n${serializeFrontmatter(nextMeta)}\n---\n${body}`;
        await journalNotes.update(note, raw);
        setRefreshKey((k) => k + 1);
      });
    },
    [source],
  );
  // Toolbar actions (duplicate/remove/reorder/size) start from the revision
  // on screen; a refusal lands in the visible action-error banner.
  const runWidgetOp = useCallback(
    (expectedRaw: string, mutate: (raw: string) => WidgetOpResult) => {
      setActionError(null);
      void mutateNote(expectedRaw, (raw) => {
        const result = mutate(raw);
        if (!result.ok) {
          // Structured refusals (decision 22): not-found vs stale-body are
          // distinct failures — both refuse the write. (Discriminant access
          // is explicit: the app compiles without strictNullChecks, so union
          // narrowing by `ok` is unavailable.)
          const reason = (result as { reason?: 'not-found' | 'stale-body' }).reason;
          throw new Error(
            reason === 'stale-body'
              ? 'Widget changed since you opened this page — reload and retry.'
              : 'Widget no longer exists — reload the dashboard.',
          );
        }
        return result;
      }).catch((err: unknown) => {
        setActionError(err instanceof Error ? err.message : String(err));
      });
    },
    [mutateNote],
  );

  const handleComposerApply = useCallback(
    async (spec: WidgetComposerApply) => {
      if (!composer || composer.mode === 'inspect') return;
      // Throws on a stale revision — the composer catches, shows the refusal,
      // and keeps the draft open.
      if (composer.mode === 'add') {
        await mutateNote(composer.expectedRaw, (raw) => appendWidget(raw, spec));
      } else {
        const widget = composer.widget;
        await mutateNote(composer.expectedRaw, (raw) => {
          const result = updateWidget(raw, widget.key, widget.body, spec);
          if (!result.ok) {
            const reason = (result as { reason?: 'not-found' | 'stale-body' }).reason;
            throw new Error(
              reason === 'stale-body'
                ? 'Widget changed since you opened this page — reload and retry.'
                : 'Widget no longer exists — reload the dashboard.',
            );
          }
          return result;
        });
      }
    },
    [composer, mutateNote],
  );

  const effectiveTokenValues = useMemo(() => {
    const base = document ? defaultTokenValues(document.tokens) : {};
    const trimmed = scopeQueryDraft.trim();
    if (!trimmed) return base;
    const braceMatch = trimmed.match(/^:[a-zA-Z]+\{([^}]*)\}/);
    const scopeClause = braceMatch ? braceMatch[1] : trimmed;
    return { ...base, scope: scopeClause };
  }, [document, scopeQueryDraft]);

  const [contextualPageSources, setContextualPageSourcesState] = useState<
    Awaited<ReturnType<typeof setContextualPageSources>> | undefined
  >(undefined);

  useEffect(() => {
    const sessionToken =
      typeof effectiveTokenValues.session === 'string' ? effectiveTokenValues.session.trim() : '';
    const blockToken =
      typeof effectiveTokenValues.block === 'string' ? effectiveTokenValues.block.trim() : '';
    const notebookToken =
      typeof effectiveTokenValues.notebook === 'string' ? effectiveTokenValues.notebook.trim() : '';
    const hasContextual =
      (sessionToken !== '' && sessionToken !== 'all') ||
      (blockToken !== '' && blockToken !== 'all') ||
      (notebookToken !== '' && notebookToken !== 'all');

    if (!hasContextual) {
      clearContextualPageSources();
      setContextualPageSourcesState(undefined);
      return;
    }

    let cancelled = false;
    void setContextualPageSources({
      resultId: sessionToken && sessionToken !== 'all' ? sessionToken : undefined,
      blockContentId: blockToken && blockToken !== 'all' ? blockToken : undefined,
      notebookSlug: notebookToken && notebookToken !== 'all' ? notebookToken : undefined,
    })
      .then((sources) => {
        if (!cancelled) setContextualPageSourcesState(sources);
      })
      .catch(() => {
        if (!cancelled) setContextualPageSourcesState(undefined);
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveTokenValues]);

  useEffect(() => {
    return () => {
      clearContextualPageSources();
    };
  }, []);

  // A refresh (new refreshKey) flips the hook to loading=true but KEEPS the
  // previously resolved source — gate the early returns on source-readiness,
  // not on loading alone, or the whole page (composer draft included)
  // unmounts mid-refresh. A source from a different slug is never shown.
  const sourceReady = source != null && source.slug === slug;
  const isInitialLoading = loading && !sourceReady;
  const [widgetsLoading, setWidgetsLoading] = useState(false);
  const feedProgress = useFeedSyncProgress();
  const [slowLoad, setSlowLoad] = useState(false);

  useEffect(() => {
    if (!sourceReady || !document) setWidgetsLoading(false);
  }, [sourceReady, document, slug]);

  useEffect(() => {
    const hasWidgets = Boolean(sourceReady && document);
    return setSurfaceBusy(isInitialLoading || (hasWidgets && widgetsLoading));
  }, [isInitialLoading, sourceReady, document, widgetsLoading]);

  useEffect(() => {
    if (!isInitialLoading) {
      setSlowLoad(false);
      return;
    }
    const timer = setTimeout(() => setSlowLoad(true), 3_000);
    return () => clearTimeout(timer);
  }, [isInitialLoading]);

  if (isInitialLoading) {
    return (
      <div role="status" aria-live="polite" className="p-8 flex flex-col gap-1.5 text-sm text-muted-foreground">
        <span>Loading dashboard…</span>
        {slowLoad && (
          <span className="text-xs" data-testid="dashboard-slow-loading-hint">
            {feedProgress
              ? feedProgressLabel(feedProgress)
              : 'Resolving dashboard from local library — large vaults may take a few seconds…'}
          </span>
        )}
      </div>
    );
  }
  if (!sourceReady || !source) {
    return (
      <div className="p-8" data-testid="dashboard-not-found">
        <h1 className="text-lg font-bold text-foreground mb-2">Dashboard not found</h1>
        <p className="text-sm text-muted-foreground mb-4">
          No dashboard named <code>{slug}</code>. It may have been removed.
        </p>
        <button
          type="button"
          onClick={() => navigate(dashboardsPath())}
          className="px-4 py-2 text-sm font-medium bg-primary text-primary-foreground rounded-lg hover:opacity-90"
        >
          Back to explorer
        </button>
      </div>
    );
  }

  const editable = source.editable;
  return (
    <div className="relative flex w-full min-h-screen justify-start items-start bg-card">
      <div className={cn(PAGE_SHELL_CONTAINER_CLASS, PAGE_SHELL_CONTENT_SURFACE_CLASS)}>
        <StickyPageHeader
          id={TITLE_ANCHOR}
          parent={{ label: 'Dashboards', to: dashboardsPath() }}
          title={resolvedTitle}
          titleAccessory={
            editable ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={openRenameDialog}
                aria-label="Rename dashboard"
                title="Rename dashboard"
                data-testid={TEST_IDS.DASHBOARD_HEADER_RENAME_BTN}
                className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground shrink-0"
              >
                <Pencil className="size-3.5" aria-hidden="true" />
              </Button>
            ) : (
              <Badge variant="secondary">Prebuilt</Badge>
            )
          }
          queryBar={
            !isMobile ? (
              <div className="flex min-w-0 flex-1 items-center gap-2 text-xs" data-testid="dashboard-scope-query-bar">
                <StreamQueryBar
                  query={scopeQueryDraft}
                  onQueryChange={handleScopeQueryChange}
                  scopeOptions={[]}
                  execute={paletteExecute}
                  defaultQuery=""
                  className="min-w-0 flex-1"
                />
              </div>
            ) : undefined
          }
          actions={<PageActions mode="notebook-readonly" index={[]} />}
        />
        <div className="w-full p-4 md:p-6 lg:p-8 flex-1">
        {actionError && (
          <div
            role="alert"
            data-testid="dashboard-action-error"
            className="mb-4 flex items-center justify-between rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2 text-xs text-destructive"
          >
            <span>{actionError}</span>
            <button
              type="button"
              aria-label="Dismiss"
              onClick={() => setActionError(null)}
              className="font-medium hover:opacity-70 transition-opacity"
            >
              ×
            </button>
          </div>
        )}

        {!editable && (
          <div className="mb-4 flex items-center justify-between rounded-lg border border-primary/30 bg-primary/5 px-4 py-2 text-xs">
            <span className="text-foreground">
              This is a read-only prebuilt. Clone it to edit widgets and tokens.
            </span>
            <button
              type="button"
              data-testid="clone-dashboard"
              disabled={cloning}
              aria-busy={cloning}
              onClick={() => { void handleClone().catch(() => {}); }}
              className="font-medium text-primary hover:text-primary/80 transition-colors disabled:opacity-50"
            >
              {cloning ? 'Cloning…' : 'Clone to vault'}
            </button>
          </div>
        )}

        {editable && editMode && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="add-widget"
              onClick={() => setComposer({ mode: 'add', expectedRaw: source.rawContent })}
              className="flex items-center gap-1.5 rounded-lg border border-dashed border-primary/50 px-4 py-2 text-xs font-semibold text-primary hover:bg-primary/5 transition-colors"
            >
              <Plus size={13} /> Add widget
            </button>
            <button
              type="button"
              data-testid={TEST_IDS.RENAME_DASHBOARD_BUTTON}
              onClick={openRenameDialog}
              className="flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted transition-colors"
            >
              <Pencil size={13} /> Rename dashboard
            </button>
            <button
              type="button"
              data-testid="delete-dashboard-button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-destructive/40 px-4 py-2 text-xs font-semibold text-destructive hover:bg-destructive/10 transition-colors"
            >
              <Trash2 size={13} /> Delete dashboard
            </button>
          </div>
        )}

        {hasFacts === false ? (
          <SampleDataPrompt
            layout="card"
            refreshKey={refreshKey + dataRefreshKey}
            onChanged={() => setDataRefreshKey((k) => k + 1)}
          />
        ) : (
          <div className="mb-4">
            <SampleDataPrompt
              layout="banner"
              refreshKey={refreshKey + dataRefreshKey}
              onChanged={() => setDataRefreshKey((k) => k + 1)}
            />
          </div>
        )}

        {editable && document && document.widgets.length === 0 && (
          <div
            data-testid={TEST_IDS.DASHBOARD_EMPTY_STATE}
            className="mb-6 flex flex-col items-start gap-3 rounded-xl border border-dashed border-border bg-muted/20 p-6"
          >
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-foreground">This dashboard has no widgets yet</h2>
              <p className="text-xs text-muted-foreground">
                Add a query widget directly or explore metrics to build one from your workout history.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditMode(true);
                  setComposer({ mode: 'add', expectedRaw: source.rawContent });
                }}
              >
                <Plus className="size-3.5 mr-1.5" aria-hidden="true" />
                Add widget
              </Button>
              <Link
                to={analyticsExplorerPath()}
                className="inline-flex items-center rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors no-underline"
              >
                Explore metrics
              </Link>
            </div>
          </div>
        )}

        {document && (
          <div
            onClickCapture={(e) => {
              if (
                (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) &&
                (e.target as HTMLElement).closest('a[href]')
              ) {
                e.stopPropagation();
              }
            }}
          >
            <DashboardView
              document={document}
              headings={outline.headings}
              executor={queryService}
              tokenValues={effectiveTokenValues}
              pageSources={contextualPageSources}
              onTokenChange={editable ? handleTokenChange : undefined}
              editMode={editable && editMode}
              onEditWidget={editable ? (w) => setComposer({ mode: 'edit', widget: w, expectedRaw: source.rawContent }) : undefined}
              onDuplicateWidget={editable ? (w) => runWidgetOp(source.rawContent, (raw) => duplicateWidget(raw, w.key, w.body)) : undefined}
              onRemoveWidget={editable ? (w) => runWidgetOp(source.rawContent, (raw) => removeWidget(raw, w.key, w.body)) : undefined}
              onMoveWidget={editable ? (w, delta) => runWidgetOp(source.rawContent, (raw) => moveWidget(raw, w.key, w.body, delta)) : undefined}
              onResizeWidget={editable ? (w, span) => runWidgetOp(source.rawContent, (raw) => resizeWidget(raw, w.key, w.body, span)) : undefined}
              onInspectWidget={!editable ? (w) => setComposer({ mode: 'inspect', widget: w, expectedRaw: source.rawContent }) : undefined}
              onOpenInExplorer={(w, q) => navigate(analyticsExplorerPath({ q }))}
              onOpenResults={(ctx) => {
                if (optionalNav?.openPeek && ctx.resultId) {
                  optionalNav.openPeek({
                    kind: 'session',
                    sessionId: ctx.resultId,
                    title: ctx.noteTitle,
                  });
                } else {
                  void navigate(sessionDetailPath(ctx.resultId));
                }
              }}
              onOpenNote={(item) => {
                const resolved = resolveDashboardItem(item);
                if (optionalNav?.openPeek && resolved.peekTarget) {
                  optionalNav.openPeek(resolved.peekTarget);
                } else {
                  void navigate(resolved.href);
                }
              }}
              rangeStart={rangeStart}
              rangeEnd={rangeEnd}
              refreshKey={`${refreshKey}:${dataRefreshKey}`}
              preferredUnit={preferredUnit}
              onLoadingChange={setWidgetsLoading}
              noteHref={(item) => resolveDashboardItem(item).href}
            />
          </div>
        )}

        </div>
      </div>
      {editable && (
        <Dialog
          open={renameOpen}
          onOpenChange={(open) => {
            if (!renaming) {
              setRenameOpen(open);
              if (!open) {
                setRenameDirty(false);
                setRenameError(null);
              }
            }
          }}
        >
          <DialogBackdrop />
          <DialogContent
            data-testid={TEST_IDS.DASHBOARD_RENAME_DIALOG}
            className="max-w-md bg-popover text-popover-foreground border border-border"
          >
            <form onSubmit={(e) => void handleConfirmRename(e)} className="space-y-4">
              <DialogHeader>
                <DialogTitle>Rename dashboard</DialogTitle>
                <DialogDescription>
                  Update the display title for &ldquo;{resolvedTitle || 'Untitled dashboard'}&rdquo;.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5">
                <label htmlFor="dashboard-rename-title-input" className="block text-xs font-medium text-foreground">
                  Title
                </label>
                <Input
                  id="dashboard-rename-title-input"
                  type="text"
                  value={renameValue}
                  onValueChange={(val) => {
                    setRenameValue(val);
                    setRenameDirty(true);
                    setRenameError(null);
                  }}
                  disabled={renaming}
                  autoFocus
                  placeholder="Enter dashboard title…"
                  aria-label="Dashboard title"
                  aria-invalid={activeRenameError ? true : undefined}
                  aria-describedby={activeRenameError ? 'dashboard-rename-title-error' : undefined}
                  data-testid={TEST_IDS.DASHBOARD_RENAME_INPUT}
                />
              </div>
              {activeRenameError && (
                <p id="dashboard-rename-title-error" role="alert" className="text-sm text-destructive">
                  {activeRenameError}
                </p>
              )}
              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={renaming}
                  onClick={() => {
                    setRenameOpen(false);
                    setRenameDirty(false);
                    setRenameError(null);
                  }}
                  data-testid={TEST_IDS.DASHBOARD_RENAME_CANCEL}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={renaming || !normalizeDashboardTitle(renameValue)}
                  data-testid={TEST_IDS.DASHBOARD_RENAME_SUBMIT}
                >
                  {renaming ? 'Saving…' : 'Save title'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogBackdrop />
        <AlertDialogContent className="max-w-sm">
          <DialogHeader>
            <AlertDialogTitle>Delete dashboard</AlertDialogTitle>
            <AlertDialogDescription>
              Delete &quot;{document?.title || source.title}&quot; from your vault? Widgets and
              tokens are removed with the note — prebuilt dashboards and your workout notes are
              never touched.
            </AlertDialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <AlertDialogClose data-testid="cancel-delete-dashboard">
              Cancel
            </AlertDialogClose>
            <AlertDialogClose
              value="confirm"
              data-variant="destructive"
              data-testid={TEST_IDS.CONFIRM_DELETE_DASHBOARD}
              data-agent-confirm={`Deletes dashboard "${document?.title || source.title}" from your vault`}
              action={() => handleDeleteDashboard()}
            >
              Delete dashboard
            </AlertDialogClose>
          </DialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <WidgetComposerDialog
        open={composer !== null}
        onClose={() => setComposer(null)}
        mode={composer?.mode ?? 'add'}
        initialWql={
          composer && composer.mode !== 'add'
            ? composer.widget.body
            : 'sum:totalVolume{}'
        }
        initialObject={
          composer && composer.mode !== 'add'
            ? composer.widget.queryObject
            : undefined
        }
        initial={
          composer && composer.mode !== 'add'
            ? {
                title: composer.widget.title,
                question: composer.widget.question,
                type: composer.widget.type,
                spanCols: composer.widget.spanCols,
                spanFull: composer.widget.spanFull,
                attributes: composer.widget.attributes,
              }
            : undefined
        }
        executor={queryService}
        rangeStart={rangeStart}
        rangeEnd={rangeEnd}
        preferredUnit={preferredUnit}
        tokenValues={effectiveTokenValues}
        onApply={composer?.mode === 'inspect' ? undefined : handleComposerApply}
        footerExtra={
          composer?.mode === 'inspect' ? (
            <button
              type="button"
              data-testid="inspect-clone"
              disabled={cloning}
              aria-busy={cloning}
              onClick={() => {
                void handleClone()
                  .then(() => {
                    setComposer(null);
                    setEditMode(true);
                  })
                  .catch(() => {});
              }}
              className="px-3 py-1.5 text-xs font-medium text-primary hover:text-primary/80 rounded-lg border border-primary/40 hover:bg-primary/10 transition-colors disabled:opacity-50"
            >
              {cloning ? 'Cloning…' : 'Clone to vault to edit'}
            </button>
          ) : undefined
        }
      />
      {isMobile && mobileSlot &&
        createPortal(
          <StreamQueryBar
            compact
            query={scopeQueryDraft}
            onQueryChange={handleScopeQueryChange}
            scopeOptions={[]}
            execute={paletteExecute}
            defaultQuery=""
          />,
          mobileSlot,
        )}
    </div>
  );
}
