/**
 * EffortDetailPage — /effort/:slug
 *
 * Effort as a first-class note page. Uses the standard note format:
 *   - JournalPageShell with L1/L2/L3 navigation
 *   - NoteEditor for live markdown + wodwiki editing
 *   - YAML frontmatter rendered as a table view (via frontmatterPreview extension)
 *   - Real-time persistence: debounced save to IndexedDB + registry
 *   - IDB-first load with markdown file fallback
 *
 * Bundled efforts are read-only until first edit, which auto-clones them.
 */

import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import type { EditorView } from '@codemirror/view';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { v7 as uuidv7 } from 'uuid';
import { Copy, Eye, Trash2 } from 'lucide-react';
import {
  GLOBAL_OVERRIDE_SCOPE,
  deleteScopedPropertyOverride,
  listScopedPropertyOverrides,
  notebookSlugFromId,
  saveScopedPropertyOverride,
  toNotebookId,
} from '@bitcobblers/wod-wiki-engine';
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  DialogFooter,
  DialogHeader,
  Field,
  FieldLabel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@bitcobblers/wod-wiki-ui/primitives';
import { NoteEditor } from '@/components/organisms/editor/NoteEditor';
import { useTheme } from '@/contexts/ThemeProvider';
import { JournalPageShell } from '@/panels/page-shells';
import type { ScriptBlock } from '@/components/Editor/types';
import type { Session } from '@/types/storage';
import { storageService } from '@/services/storage';
import { useColdRouteResolution } from '../hooks/useColdRouteResolution';
import {
  ensureEditableBodyLine,
  readCreateDraft,
  writeCreateDraft,
  clearCreateDraft,
  useScopedPropertyLayers,
} from '../hooks/usePropertyNote';
import { useEffortContent } from '../hooks/useEffortContent';
import { useEditorSave } from '../hooks/useEditorSave';
import { useNotePageNav } from './shared/useNotePageNav';
import {
  NoteContextNav,
  noteOwnership,
  notesFacetFilterPath,
  useNoteContextLinks,
  type ContextNoteLink,
} from './shared/noteContextLinks';
import { PageActions } from './shared/PageActions';
import { useScriptBlockCommands } from '../hooks/useScriptBlockCommands';
import { useEffortRegistry } from '../contexts/EffortRegistryContext';
import { EffortResolver, addAliasToEffort, type IEffort, type ResolvedEffort } from '@bitcobblers/wod-wiki-lang';
import {
  effortsPath,
  parseEffortRouteModifiers,
  parseEffortRouteOptions,
  resolveEffortDetailTab,
  effortPath,
  dayPath,
  type EffortDetailTab,
} from '../lib/routes';
import { useNav } from '../nav/NavContext';
import type { MenuSpec } from '../nav/menuModel';
import { toast } from '@/hooks/use-toast';
import { TEST_IDS } from '@/lib/testIds';
import { shareBlock } from '../services/openInPlayground';
import { createJournalNoteFromWorkout } from '../services/journalWorkout';
import { CalendarCard } from '@/components/atoms/CalendarCard';
import { EditorDialog } from '@bitcobblers/wod-wiki-ui';
import { effortToDocument, documentToEffort } from '@bitcobblers/wod-wiki-lang';
import { commitReferenceNote } from '@/repositories/referenceNotes';
import { ResponsiveActions } from '../nav/ResponsiveActions';
import { fileToDisplayName } from '@/repositories/groupings';
import { appendWidget, resolveEntityScope } from '@bitcobblers/wod-wiki-wql';
import { queryService } from '@/services/queryService';
import { WidgetComposerDialog } from '../views/dashboards/WidgetComposerDialog';
import { pendingRuntimes } from '../runtimeStore';
import { PropertyOverrideSheet } from '@/components/organisms/notebook/PropertyOverrideSheet';
import { PropertyLayerStrip } from '@/components/organisms/notebook/PropertyLayerStrip';
/* ── Resolved view (inline widget) ─────────────────────────────────────────── */

function EffortResolvedInline({ resolved, effort }: { resolved: ResolvedEffort; effort: IEffort }) {
  return (
    <div
      data-testid={TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL}
      className="my-6 p-4 border rounded-lg bg-muted/30 space-y-4"
    >
      <h3 className="text-sm font-semibold flex items-center gap-2">
        <Eye className="size-4" />
        Effective Resolution
      </h3>
      <div className="grid grid-cols-2 gap-4 text-sm">
        <div>
          <p className="text-xs text-muted-foreground uppercase">Effective MET</p>
          <p className="text-xl font-bold tabular-nums">{resolved.met.toFixed(1)}</p>
          {Math.abs(resolved.met - (effort.baseAttributes.met || 0)) > 0.01 && (
            <span className="text-xs text-warning tabular-nums">
              (base: {effort.baseAttributes.met.toFixed(1)})
            </span>
          )}
        </div>
        <div>
          <p className="text-xs text-muted-foreground uppercase">Discipline Factor</p>
          <p className="text-xl font-bold tabular-nums">{resolved.disciplineFactor.toFixed(2)}×</p>
        </div>
      </div>
      {Object.keys(resolved.modifiers).length > 0 && (
        <div className="border-t pt-3">
          <p className="text-xs text-muted-foreground uppercase mb-2">Applied Modifiers</p>
          <div className="flex flex-wrap gap-2">
            {Object.entries(resolved.modifiers).map(([key, value]) => (
              <Badge key={key} variant="outline">{key}: {value}</Badge>
            ))}
          </div>
        </div>
      )}
      {resolved.definition.derivation?.parentSlug && (
        <div className="border-t pt-3 text-sm">
          <p className="text-xs text-muted-foreground uppercase mb-1">Parent</p>
          <span className="font-mono text-primary">{resolved.definition.derivation.parentSlug}</span>
        </div>
      )}
    </div>
  );
}

/* ── Main page component ──────────────────────────────────────────────────── */

export function EffortDetailPage() {
  const { slug: slugParam, tag: tagParam } = useParams<{ slug?: string; tag?: string }>();
  const slug = slugParam ?? tagParam;
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { openPeek, closePeek } = useNav();
  const { theme } = useTheme();
  const actualTheme = theme === 'dark' ? 'dark' : 'vs';
  const { registry, isReady, revision, refresh } = useEffortRegistry();

  const {
    document,
    setDocument,
    isLoading,
    effort,
    isEditable,
    notFound,
    remove,
    cloneForEdit,
    error,
    onLineChange,
    onBlur,
    flush,
  } = useEffortContent(slug);

  const rawNotebookParam = searchParams.get('notebook')?.trim() ?? '';
  const scopedNotebookId = useMemo(() => {
    if (!rawNotebookParam) return null;
    const normalized = toNotebookId(rawNotebookParam);
    return normalized === 'notebook/custom' ? null : normalized;
  }, [rawNotebookParam]);

  const [scopedDocument, setScopedDocumentState] = useState<string>('');
  const [scopedLoadedKey, setScopedLoadedKey] = useState<string | null>(null);
  const [scopedOwnerNoteId, setScopedOwnerNoteId] = useState<string | null>(null);
  const expectedScopedKey = scopedNotebookId && slug ? `${scopedNotebookId}::${slug}` : null;
  const isScopedPending = Boolean(expectedScopedKey && scopedLoadedKey !== expectedScopedKey);

  useEffect(() => {
    if (!scopedNotebookId || !slug || !expectedScopedKey) {
      setScopedLoadedKey(null);
      setScopedOwnerNoteId(null);
      return;
    }
    let cancelled = false;
    listScopedPropertyOverrides(storageService.storage, {
      notebookId: scopedNotebookId,
      kind: 'effort',
      slug,
    })
      .then((rows) => {
        if (cancelled) return;
        const row = rows[0];
        if (row) {
          setScopedDocumentState(ensureEditableBodyLine(row.rawContent));
          setScopedOwnerNoteId(row.ownerNoteId);
          setScopedLoadedKey(expectedScopedKey);
        } else if (document) {
          setScopedDocumentState(ensureEditableBodyLine(document));
          setScopedOwnerNoteId(`override/${notebookSlugFromId(scopedNotebookId)}/effort/${slug}`);
          setScopedLoadedKey(expectedScopedKey);
        }
      })
      .catch(() => {
        if (!cancelled) setScopedLoadedKey(expectedScopedKey);
      });
    return () => {
      cancelled = true;
    };
  }, [scopedNotebookId, slug, expectedScopedKey, document]);

  const handleSaveScopedOverride = useCallback(
    async (value: string) => {
      if (!scopedNotebookId || !effort || !value.trim()) return;
      const { effort: parsed, errors } = documentToEffort(value, effort);
      if (errors.length > 0) {
        toast({
          title: 'Invalid YAML',
          description: errors.join('\n'),
          variant: 'destructive',
        });
        return;
      }
      const saved = await saveScopedPropertyOverride(storageService.storage, {
        targetNotebookId: scopedNotebookId,
        kind: 'effort',
        slug: effort.slug,
        rawContent: value,
        title: parsed.label.trim() || effort.label,
      });
      setScopedOwnerNoteId(saved.ownerNoteId);
    },
    [scopedNotebookId, effort],
  );

  const {
    onChange: onScopedChange,
    onLineChange: onScopedLineChange,
    onBlur: onScopedBlur,
    flush: flushScoped,
    cancel: cancelScoped,
  } = useEditorSave({
    onSave: handleSaveScopedOverride,
  });

  const setScopedDocument = useCallback(
    (value: string) => {
      setScopedDocumentState(value);
      onScopedChange(value);
    },
    [onScopedChange],
  );

  const scopedLayers = useScopedPropertyLayers({
    kind: 'effort',
    slug: effort?.slug ?? slug,
    scopedNotebookId,
    fallbackRawContent: document,
    fallbackReadOnly: !isEditable,
    onMutated: refresh,
  });

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingEffort, setDeletingEffort] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const isDeletingRef = useRef(false);

  const inspectedCustomOverride = Boolean(
    !scopedNotebookId && scopedLayers.inspectedScope === GLOBAL_OVERRIDE_SCOPE && scopedLayers.activeLayer,
  );
  const inspectedReadOnlyLayer = Boolean(
    !scopedNotebookId && scopedLayers.layers.length > 0 && scopedLayers.isReadOnly,
  );

  const activeDocument = scopedNotebookId
    ? scopedDocument
    : inspectedCustomOverride || inspectedReadOnlyLayer
      ? ensureEditableBodyLine(scopedLayers.rawContent || document)
      : document;
  const activeSetDocument = useCallback(
    (value: string) => {
      if (isDeletingRef.current) return;
      if (scopedNotebookId) {
        setScopedDocument(value);
      } else if (inspectedCustomOverride) {
        scopedLayers.setRawContent(value);
        setDocument(value);
      } else if (!inspectedReadOnlyLayer) {
        setDocument(value);
      }
    },
    [scopedNotebookId, setScopedDocument, inspectedCustomOverride, inspectedReadOnlyLayer, scopedLayers, setDocument],
  );
  const activeOnLineChange = scopedNotebookId ? onScopedLineChange : onLineChange;
  const activeOnBlur = useCallback(() => {
    if (isDeletingRef.current) return;
    if (scopedNotebookId) {
      onScopedBlur();
    } else if (!inspectedReadOnlyLayer) {
      onBlur();
    }
  }, [scopedNotebookId, onScopedBlur, inspectedReadOnlyLayer, onBlur]);
  const activeFlush = useCallback(() => {
    if (isDeletingRef.current) return Promise.resolve();
    if (scopedNotebookId) return flushScoped();
    if (inspectedReadOnlyLayer) return Promise.resolve();
    return flush();
  }, [scopedNotebookId, flushScoped, inspectedReadOnlyLayer, flush]);
  const activeIsEditable = scopedNotebookId
    ? !(scopedLayers.activeLayer?.readOnly)
    : scopedLayers.layers.length > 0
      ? !scopedLayers.isReadOnly
      : isEditable;

  const hasDefaultLayer = scopedLayers.layers.some((l) => l.scope === 'notebook/defaults');
  const isRevertingGlobalOverride = Boolean(
    !scopedNotebookId &&
      hasDefaultLayer &&
      (scopedLayers.inspectedScope === GLOBAL_OVERRIDE_SCOPE || effort?.sourceId === GLOBAL_OVERRIDE_SCOPE),
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!effort || deletingEffort) return;
    setDeletingEffort(true);
    setDeleteError(null);
    isDeletingRef.current = true;
    try {
      if (scopedNotebookId) {
        cancelScoped();
        await deleteScopedPropertyOverride(storageService.storage, {
          targetNotebookId: scopedNotebookId,
          kind: 'effort',
          slug: effort.slug,
        });
        await refresh();
        await scopedLayers.reload();
        setConfirmDeleteOpen(false);
        toast({
          title: 'Override removed',
          description: `Removed the ${notebookSlugFromId(scopedNotebookId)} override for "${effort.label}".`,
        });
        void navigate(effortPath(effort.slug), { replace: true });
        return;
      }

      if (isRevertingGlobalOverride) {
        await scopedLayers.removeOverride(GLOBAL_OVERRIDE_SCOPE);
        setConfirmDeleteOpen(false);
        isDeletingRef.current = false;
        toast({
          title: 'Global Override removed',
          description: `Reverted "${effort.label}" back to its inherited definition.`,
        });
        return;
      }

      await remove();
      setConfirmDeleteOpen(false);
      toast({
        title: 'Effort deleted',
        description: `Deleted custom effort "${effort.label}".`,
      });
      void navigate(effortsPath(), { replace: true });
    } catch (err) {
      isDeletingRef.current = false;
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete effort.');
    } finally {
      setDeletingEffort(false);
    }
  }, [effort, deletingEffort, scopedNotebookId, cancelScoped, refresh, scopedLayers, isRevertingGlobalOverride, remove, navigate]);

  const previousSlugRef = useRef(effort?.slug);
  useEffect(() => {
    const previous = previousSlugRef.current;
    if (effort && previous && effort.slug !== previous && effort.registrySource === 'user') {
      void navigate(effortPath(effort.slug));
    }
    previousSlugRef.current = effort?.slug;
  }, [effort, navigate]);

  const [scriptBlocks, setScriptBlocks] = useState<ScriptBlock[]>([]);
  const [results] = useState<Session[]>([]);
  const [pendingScheduleBlock, setPendingScheduleBlock] = useState<ScriptBlock | null>(null);
  const [widgetComposerOpen, setWidgetComposerOpen] = useState(false);
  const [overrideSheetOpen, setOverrideSheetOpen] = useState(false);
  const effortScope = useMemo(
    () => (slug ? resolveEntityScope({ kind: 'effort', slug, label: effort?.label ?? slug }) : null),
    [slug, effort?.label],
  );
  // ── Create-custom mode ("/effort/new?mode=create" or "/effort/new") ───────
  const opts = parseEffortRouteOptions(searchParams);
  const routeModifiers = useMemo(() => parseEffortRouteModifiers(searchParams), [searchParams]);
  const { activeTab, unsupportedTab } = useMemo(
    () => resolveEffortDetailTab(opts.tab),
    [opts.tab],
  );
  const showResolved = activeTab === 'resolved';
  const handleSetTab = useCallback(
    (nextTab: EffortDetailTab) => {
      const next = new URLSearchParams(searchParams);
      if (nextTab === 'resolved') {
        next.set('tab', 'resolved');
      } else {
        next.delete('tab');
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );
  const isCreateMode = opts.mode === 'create' || slug === 'new';
  const buildBlankCreateDoc = useCallback((targetSlug: string | undefined): string => {
    const initialSlug = targetSlug && targetSlug !== 'new' ? targetSlug.trim().toLowerCase().replace(/\s+/g, '-') : '';
    const initialLabel = initialSlug ? fileToDisplayName(initialSlug) : '';
    const blank: IEffort = {
      id: `effort-user-${crypto.randomUUID()}`,
      slug: initialSlug,
      label: initialLabel,
      aliases: initialSlug ? [initialSlug.replace(/[-_]+/g, ' ')] : [],
      baseAttributes: { met: 5.0 },
      registrySource: 'user',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return `${effortToDocument(blank)}\n\n`;
  }, []);
  const initialCreateDocRef = useRef(buildBlankCreateDoc(slug));
  const [createDocument, setCreateDocument] = useState(() => readCreateDraft('effort', slug) ?? initialCreateDocRef.current);
  const createDocumentRef = useRef(createDocument);
  const createEditorViewRef = useRef<EditorView | null>(null);
  const createErrorToastRef = useRef<(() => void) | null>(null);
  const dismissCreateErrorToast = useCallback(() => {
    createErrorToastRef.current?.();
    createErrorToastRef.current = null;
  }, []);
  const showCreateErrorToast = useCallback(
    (title: string, description: string) => {
      dismissCreateErrorToast();
      createErrorToastRef.current = toast({
        title,
        description,
        variant: 'destructive',
      }).dismiss;
    },
    [dismissCreateErrorToast],
  );
  useEffect(() => () => dismissCreateErrorToast(), [dismissCreateErrorToast]);

  const createSeedSlugRef = useRef<string | null>(isCreateMode ? (slug ?? 'new') : null);
  useEffect(() => {
    if (!isCreateMode) {
      createEditorViewRef.current = null;
      createSeedSlugRef.current = null;
      dismissCreateErrorToast();
      return;
    }
    const nextSeedSlug = slug ?? 'new';
    if (createSeedSlugRef.current !== nextSeedSlug) {
      dismissCreateErrorToast();
      createSeedSlugRef.current = nextSeedSlug;
      const fresh = buildBlankCreateDoc(slug);
      initialCreateDocRef.current = fresh;
      const restored = readCreateDraft('effort', slug) ?? fresh;
      createDocumentRef.current = restored;
      setCreateDocument(restored);
    }
  }, [isCreateMode, slug, buildBlankCreateDoc, dismissCreateErrorToast]);
  const isCreateDirty = isCreateMode && createDocument !== initialCreateDocRef.current;
  useEffect(() => {
    if (!isCreateDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isCreateDirty]);
  const handleCreateDocumentChange = useCallback((next: string) => {
    createDocumentRef.current = next;
    setCreateDocument(next);
    writeCreateDraft('effort', slug, next);
  }, [slug]);
  const [showAliasLinking, setShowAliasLinking] = useState(false);
  const [selectedTargetSlug, setSelectedTargetSlug] = useState<string>('');
  const { isSettling } = useColdRouteResolution({
    loading: isLoading || isScopedPending,
    missing: !effort && !error && notFound,
  });

  const existingEfforts = useMemo(() => {
    if (!registry) return [];
    return [...registry.list()].sort((a, b) => a.label.localeCompare(b.label));
  }, [registry, revision]);

  const handleLinkAlias = useCallback(async () => {
    if (!slug || !selectedTargetSlug || !registry) return;
    try {
      await addAliasToEffort(registry, selectedTargetSlug, slug);
      await refresh();
      toast({
        title: 'Alias Linked',
        description: `Linked "${slug}" as an alias to ${selectedTargetSlug}.`,
      });
      void navigate(effortPath(selectedTargetSlug));
    } catch (err) {
      toast({
        title: 'Failed to link alias',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    }
  }, [slug, selectedTargetSlug, registry, refresh, navigate]);

  const handleCreateSubmit = useCallback(async () => {
    dismissCreateErrorToast();
    const activeCreateDoc = createEditorViewRef.current?.state.doc.toString() ?? createDocumentRef.current;
    const { effort: parsed, errors } = documentToEffort(activeCreateDoc);
    if (errors.length > 0) {
      showCreateErrorToast('Invalid YAML', errors.join('\n'));
      return;
    }

    // The slug in the document IS the projection identity — validate it, never
    // silently commit a normalized rewrite that diverges from the source.
    const slugValue = parsed.slug.trim();
    if (!slugValue) {
      showCreateErrorToast('Missing slug', 'A unique slug is required.');
      return;
    }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slugValue)) {
      showCreateErrorToast(
        'Invalid slug',
        `Slug must be lowercase and hyphenated — fix "slug: ${slugValue}" in the document.`,
      );
      return;
    }

    try {
      // One atomic commit: source note + definition projection + links.
      await commitReferenceNote({
        kind: 'effort',
        slug: slugValue,
        rawContent: activeCreateDoc,
        title: parsed.label.trim() || fileToDisplayName(slugValue),
        expectedSourceRevision: 0,
      });
      await refresh();
      dismissCreateErrorToast();
      clearCreateDraft('effort', slug);
      clearCreateDraft('effort', slugValue);
      void navigate(effortPath(slugValue), { replace: true });
    } catch (err) {
      // Draft stays intact and editable on failure.
      showCreateErrorToast(
        'Save failed',
        err instanceof Error ? err.message : 'Failed to save effort.',
      );
    }
  }, [slug, refresh, navigate, dismissCreateErrorToast, showCreateErrorToast]);

  // Resolve effort for the inline "resolved" widget (respecting active/inspected layer)
  const resolved = useMemo((): ResolvedEffort | null => {
    if (!effort || !isReady) return null;
    let activeEffort = effort;
    if (activeDocument) {
      const parsed = documentToEffort(activeDocument, effort);
      if (parsed.errors.length === 0) {
        activeEffort = { ...parsed.effort, slug: effort.slug };
      }
    }
    const overlayRegistry = {
      resolve: (s: string) => (s === effort.slug ? activeEffort : registry.resolve(s)),
      resolveByAlias: (s: string) => registry.resolveByAlias(s),
      list: () => registry.list().map((item) => (item.slug === effort.slug ? activeEffort : item)),
    };
    return new EffortResolver(overlayRegistry as never).resolveEffort(
      effort.slug,
      Object.keys(routeModifiers).length > 0 ? { modifiers: routeModifiers } : undefined,
    );
  }, [effort, isReady, registry, activeDocument, routeModifiers]);

  // ── WOD block handlers ───────────────────────────────────────────────────
  const handleStartWorkout = useCallback(async (block: ScriptBlock) => {
    try {
      const note = await createJournalNoteFromWorkout({ workoutName: effort?.label ?? slug ?? 'Effort', category: 'effort', sourceNotePath: effortPath(slug ?? ''), wodContent: block.content });
      const occurrence = Object.values(note.blocks ?? {}).find(candidate => candidate.kind === 'wod');
      if (!occurrence) throw new Error('The saved journal workout is unavailable.');
      const runtimeId = uuidv7();
      pendingRuntimes.set(runtimeId, { block: { ...block, id: occurrence.id }, noteId: note.id });
      void navigate(`/run/${runtimeId}`);
    } catch (error) {
      toast({ title: 'Workout not started', description: error instanceof Error ? error.message : String(error), variant: 'destructive' });
    }
  }, [slug, effort?.label, navigate]);

  const handleScheduleBlock = useCallback(async (block: ScriptBlock, date: Date) => {
    if (!effort) return;
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const dateKey = `${y}-${m}-${d}`;
    try {
      await createJournalNoteFromWorkout({
        workoutName: effort.label,
        category: 'effort',
        sourceNoteLabel: effort.label,
        sourceNotePath: effortPath(effort.slug),
        wodContent: block.content,
        date,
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
  }, [effort, navigate]);

  // ── L3 nav from document content ─────────────────────────────────────────
  // Grouped L3 Actions: Primary Override, Author Show Resolved / Add widget,
  // Organize Clone / Global Definition, Share Copy link, Danger Delete.
  const handleCopyLink = useCallback(() => {
    void navigator.clipboard?.writeText(window.location.href)
  }, [])
  useNotePageNav({
    content: activeDocument,
    scriptBlocks,
    onStartWorkout: (block) => {
      void handleStartWorkout(block);
    },
    results,
    enableUnrecognizedActions: false,
    helpfulActions: [
      ...(effort
        ? [
            {
              id: 'override',
              label: !activeIsEditable ? 'Override Effort' : 'Override Scope',
              testId: TEST_IDS.L3_EFFORT_OVERRIDE,
              group: 'primary' as const,
              onRun: () => setOverrideSheetOpen(true),
              key: `ov-${effort.slug}`,
            },
          ]
        : []),
      ...(resolved
        ? [
            {
              id: 'show-resolved',
              label: showResolved ? 'Hide Resolved' : 'Show Resolved',
              icon: Eye,
              testId: TEST_IDS.L3_EFFORT_SHOW_RESOLVED,
              group: 'author' as const,
              onRun: () => handleSetTab(showResolved ? 'definition' : 'resolved'),
            },
          ]
        : []),
      ...(effort
        ? [
            {
              id: 'add-widget',
              label: 'Add widget',
              group: 'author' as const,
              onRun: () => setWidgetComposerOpen(true),
            },
          ]
        : []),
      ...(effort && !activeIsEditable
        ? [
            {
              id: 'clone',
              label: 'Duplicate as new…',
              icon: Copy,
              testId: TEST_IDS.EFFORT_DETAIL_CLONE_BTN,
              group: 'organize' as const,
              onRun: () => void handleClone(),
              key: effort.slug,
            },
          ]
        : []),
      ...(effort && scopedNotebookId
        ? [
            {
              id: 'global-definition',
              label: 'Global Definition',
              group: 'organize' as const,
              onRun: () => void navigate(effortPath(effort.slug)),
            },
          ]
        : []),
      { id: 'copy-link', label: 'Copy link', group: 'share' as const, onRun: handleCopyLink },
      ...(effort && activeIsEditable
        ? [
            {
              id: 'delete',
              label: isRevertingGlobalOverride ? 'Revert Global Override' : 'Delete effort',
              icon: Trash2,
              testId: TEST_IDS.EFFORT_DETAIL_DELETE_BTN,
              group: 'danger' as const,
              onRun: () => {
                setDeleteError(null);
                setConfirmDeleteOpen(true);
              },
              key: `${effort.slug}:delete`,
            },
          ]
        : []),
    ],
  });

  // ── Contextual links: guaranteed `< Efforts` parent fallback even for
  // UUID-backed seed records, plus journal copies & capped Used in rows.
  const ownerNoteId = scopedNotebookId
    ? (scopedOwnerNoteId ?? `override/${notebookSlugFromId(scopedNotebookId)}/effort/${slug}`)
    : (effort?.ownerNoteId ?? `effort/${slug}`);
  const ownership = useMemo(
    () => slug ? noteOwnership({ id: ownerNoteId, type: 'note' }) : null,
    [slug, ownerNoteId],
  );
  const parentLink: ContextNoteLink = useMemo(
    () => ownership?.up ?? { id: 'efforts', title: 'Efforts', to: effortsPath() },
    [ownership?.up],
  );
  const stamps = useMemo(
    () => (ownership?.stamps.length ? ownership.stamps : slug ? [effortPath(slug)] : []),
    [ownership?.stamps, slug],
  );
  const contextData = useNoteContextLinks({
    noteId: ownerNoteId,
    stamps,
    effortSlug: slug,
  });
  // Whiteboard effort L2: recent efforts last.
  const trailingSections = useMemo<MenuSpec>(() => [
    {
      kind: 'wql',
      id: 'recent-efforts',
      label: 'Recent efforts',
      query: ':effort{}',
      limit: 5,
      toEntry: (e) => effortPath(e.effort?.slug ?? e.id),
      filterEntry: (e) => (e.effort?.slug ?? e.id) !== slug,
    },
  ], [slug]);

  // ── WOD block commands ───────────────────────────────────────────────────
  const commands = useScriptBlockCommands('notebook-readonly', {
    onPlay: (block) => {
      void handleStartWorkout(block);
    },
    onShare: shareBlock,
    onSchedule: setPendingScheduleBlock,
  });

  // ── Page title ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (effort) {
      window.document.title = `WOD Wiki - ${effort.label}`;
    }
  }, [effort]);

  // ── Handle clone for edit ────────────────────────────────────────────────
  const handleClone = useCallback(async () => {
    if (!effort) return;
    try {
      // cloneForEdit awaits the persisted copy commit — navigate only after.
      const cloned = await cloneForEdit();
      if (cloned) {
        void navigate(effortPath(cloned.slug));
        toast({
          title: 'Cloned',
          description: `Created a custom copy of "${effort.label}". You can now edit it.`,
        });
      }
    } catch (err) {
      toast({
        title: 'Clone failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    }
  }, [cloneForEdit, effort, navigate]);

  // ── Loading / error states ───────────────────────────────────────────────
  if (!isReady) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="animate-pulse h-4 w-32 bg-muted rounded" />
      </div>
    );
  }

  if (isCreateMode) {
    // Reserved slug collision: a real effort literally named "new" collides with
    // this create-form route. The form mints a fresh id/slug on save, so the
    // only collision is the URL path itself (unavoidable for any hard-coded
    // create alias).
    const createActions = (
      <ResponsiveActions navbar={(
        <Button onClick={handleCreateSubmit} data-testid="effort-create-btn" className="shrink-0 max-lg:min-h-11 max-lg:px-2.5 max-lg:text-xs whitespace-nowrap">
          Create Effort
        </Button>
      )}>
        {isCreateDirty && (
          <Badge variant="outline" data-testid={TEST_IDS.CREATE_DRAFT_UNSAVED_BADGE}>
            Unsaved draft
          </Badge>
        )}
        <Button
          variant="outline"
          onClick={() => {
            dismissCreateErrorToast();
            clearCreateDraft('effort', slug);
            void navigate(effortsPath());
          }}
        >
          Cancel
        </Button>
      </ResponsiveActions>
    );
    return (
      <div data-testid={TEST_IDS.EFFORT_DETAIL_ROOT} className="contents">
        <JournalPageShell
          parent={{ label: 'Efforts', to: effortsPath() }}
          title={slug && slug !== 'new' ? `New effort: ${slug}` : 'Create Custom Effort'}
          actions={createActions}
          editor={
            <div className="relative" data-testid="effort-create-editor">
              <NoteEditor
                key={`effort-create-${slug ?? 'new'}`}
                value={createDocument}
                onChange={handleCreateDocumentChange}
                onViewCreated={(view) => {
                  createEditorViewRef.current = view;
                }}
                theme={actualTheme}
                readonly={false}
                showLineNumbers={true}
                enablePreview={true}
                enableLinting={true}
                enableOverlay={true}
                mode="edit"
                commands={commands}
                onBlocksChange={setScriptBlocks}
                onPeekEntity={openPeek}
                onClosePeek={closePeek}
              />
            </div>
          }
        />
      </div>
    );
  }

  if (isLoading || isScopedPending || ((notFound || !effort) && isSettling && !error)) {
    return (
      <div role="status" className="flex items-center justify-center py-20">
        <div className="animate-pulse h-4 w-32 bg-muted rounded" />
      </div>
    );
  }

  if (error) {
    // A storage/load failure must not masquerade as "not found" (which offers
    // to create a colliding definition).
    return (
      <div data-testid="effort-load-error" className="flex flex-col items-center justify-center gap-6 py-16 px-4 text-center max-w-lg mx-auto">
        <div className="space-y-2">
          <h2 className="text-xl font-semibold tracking-tight">Effort could not be loaded</h2>
          <p className="text-sm text-destructive">{error}</p>
        </div>
        <Button variant="outline" onClick={() => navigate(effortsPath())}>
          Back to library
        </Button>
      </div>
    );
  }

  if (notFound || !effort) {
    return (
      <div data-testid={TEST_IDS.EFFORT_NOT_FOUND} className="flex flex-col items-center justify-center gap-6 py-16 px-4 text-center max-w-lg mx-auto">
        <div className="space-y-2">
          <h2 className="text-xl font-semibold tracking-tight">Effort &ldquo;{slug}&rdquo; not found</h2>
          <p className="text-sm text-muted-foreground">
            This movement has not been populated in the effort catalog yet. You can create a new definition page for it or link it as an alias to an existing effort.
          </p>
        </div>

        {!showAliasLinking ? (
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button
              onClick={() => navigate(effortPath(slug!, undefined, { mode: 'create' }))}
              data-testid={TEST_IDS.EFFORT_NOT_FOUND_CREATE_BTN}
            >
              Create Effort Page
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setShowAliasLinking(true);
                if (existingEfforts.length > 0 && !selectedTargetSlug) {
                  setSelectedTargetSlug(existingEfforts[0].slug);
                }
              }}
              data-testid={TEST_IDS.EFFORT_NOT_FOUND_ALIAS_BTN}
            >
              Link as Alias
            </Button>
            <Button variant="outline" onClick={() => navigate(effortsPath())}>
              Back to library
            </Button>
          </div>
        ) : (
          <div className="w-full space-y-4 p-4 border rounded-lg bg-card text-left">
            <Field className="space-y-1">
              <FieldLabel className="text-xs font-medium text-foreground">
                Select target effort for &ldquo;{slug}&rdquo;:
              </FieldLabel>
              <Select
                value={selectedTargetSlug || null}
                onValueChange={(next) => setSelectedTargetSlug(next ?? '')}
                items={existingEfforts.map((e) => ({
                  value: e.slug,
                  label: `${e.label} (${e.slug})`,
                }))}
              >
                <SelectTrigger data-testid={TEST_IDS.EFFORT_NOT_FOUND_ALIAS_SELECT}>
                  <SelectValue placeholder="Choose an effort" />
                </SelectTrigger>
                <SelectContent>
                  {existingEfforts.map((e) => (
                    <SelectItem key={e.slug} value={e.slug}>
                      {e.label} ({e.slug})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowAliasLinking(false)}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleLinkAlias}
                disabled={!selectedTargetSlug}
                data-testid={TEST_IDS.EFFORT_NOT_FOUND_ALIAS_CONFIRM}
              >
                Confirm Link
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const sourceLabel = scopedNotebookId
    ? `Scoped · ${notebookSlugFromId(scopedNotebookId)}`
    : effort.registrySource === 'bundled'
      ? 'Bundled'
      : 'Custom';

  // ── Actions bar (rendered by JournalPageShell actions prop) ──────────────
  // Clean detail StickyPageHeader: < Parent + Title + Cast + passive Sync +
  // <2xl L3DrawerTrigger ONLY. Override, Clone, Show Resolved, and Delete live
  // exclusively in grouped L3 Actions.
  const pageActions = <PageActions mode="notebook-readonly" index={[]} />;

  const noteId = ownerNoteId;


  return (
    <div data-testid={TEST_IDS.EFFORT_DETAIL_ROOT} className="contents">
      <JournalPageShell
        parent={{ label: parentLink.title, to: parentLink.to ?? effortsPath() }}
        title={effort.label}
        titleTestId={TEST_IDS.EFFORT_DETAIL_LABEL}
        actions={pageActions}
        editor={
          <div className="relative" data-testid={TEST_IDS.EFFORT_DETAIL_NOTEBOOK_EDITOR}>
            <div className="px-6 lg:px-10 pt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  data-testid={TEST_IDS.EFFORT_DETAIL_SOURCE}
                  variant={!activeIsEditable ? 'secondary' : 'default'}
                >
                  {sourceLabel}
                </Badge>
              </div>
              <PropertyLayerStrip
                kind="effort"
                slug={effort.slug}
                layers={scopedLayers.layers}
                winningScope={scopedLayers.winningScope}
                shadowedScopes={scopedLayers.shadowedScopes}
                inspectedScope={scopedLayers.inspectedScope}
                scopedNotebookId={scopedNotebookId}
                rulePrecedence={scopedLayers.rulePrecedence}
                busy={scopedLayers.saving}
                onSelectScope={(scope) => {
                  if (scope !== 'notebook/defaults' && scope !== GLOBAL_OVERRIDE_SCOPE && !scope.startsWith('feed:')) {
                    void navigate(`${effortPath(effort.slug)}?notebook=${encodeURIComponent(scope)}`);
                  } else if (scopedNotebookId) {
                    scopedLayers.selectScope(scope);
                    void navigate(effortPath(effort.slug));
                  } else {
                    scopedLayers.selectScope(scope);
                  }
                }}
                onOverrideGlobally={() => {
                  void scopedLayers.saveOverride(GLOBAL_OVERRIDE_SCOPE, activeDocument, effort.label).then(() => {
                    toast({
                      title: 'Global Override created',
                      description: `"${effort.label}" now uses your personal rules across all notebooks.`,
                    });
                    if (scopedNotebookId) {
                      void navigate(effortPath(effort.slug));
                    }
                  });
                }}
                onOpenOverrideSheet={() => setOverrideSheetOpen(true)}
                onToggleRulePrecedence={(nextMode) => void scopedLayers.toggleRulePrecedence(nextMode)}
                onRevertOverride={(scope) => {
                  if (scope === GLOBAL_OVERRIDE_SCOPE && (hasDefaultLayer || scopedLayers.layers.length <= 1)) {
                    setDeleteError(null);
                    setConfirmDeleteOpen(true);
                  } else {
                    void scopedLayers.removeOverride(scope).then(() => {
                      toast({ title: 'Override removed', description: `Reverted "${effort.label}".` });
                      if (scopedNotebookId === scope) {
                        void navigate(effortPath(effort.slug), { replace: true });
                      }
                    });
                  }
                }}
              />
            </div>
            {unsupportedTab && (
              <div className="px-6 lg:px-10 pt-3">
                <div
                  role="alert"
                  data-testid={TEST_IDS.EFFORT_DETAIL_UNSUPPORTED_TAB_NOTICE}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground"
                >
                  <span>
                    Unsupported view <code className="font-mono">?tab={unsupportedTab}</code>. Supported views:{' '}
                    <code className="font-mono">definition</code>, <code className="font-mono">resolved</code>. Showing definition view.
                  </span>
                  <div className="flex items-center gap-2">
                    {resolved && (
                      <button
                        type="button"
                        onClick={() => handleSetTab('resolved')}
                        className="min-h-11 lg:min-h-0 rounded border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                      >
                        Show Resolved
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSetTab('definition')}
                      className="min-h-11 lg:min-h-0 rounded border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            )}
            {/* Resolved view inline widget */}
            {showResolved && resolved && (
              <div className="px-6 lg:px-10 pt-4">
                <EffortResolvedInline resolved={resolved} effort={effort} />
              </div>
            )}
            <NoteEditor
              key={`effort-detail-${noteId}-${scopedNotebookId ?? (inspectedReadOnlyLayer ? scopedLayers.inspectedScope ?? 'readonly' : 'editable')}`}
              noteId={noteId}
              value={activeDocument}
              onChange={activeSetDocument}
              onCursorPositionChange={activeOnLineChange}
              onBlur={activeOnBlur}
              onSaveRequest={activeFlush}
              onCommitChange={activeFlush}
              theme={actualTheme}
              readonly={!activeIsEditable}
              showLineNumbers={true}
              enablePreview={true}
              enableLinting={true}
              enableOverlay={true}
              mode={activeIsEditable ? 'edit' : 'data'}
              commands={commands}
              onBlocksChange={setScriptBlocks}
              onPeekEntity={openPeek}
              onClosePeek={closePeek}
            />
            <NoteContextNav
              data={contextData}
              up={parentLink}
              relatedLabel="Used in"
              relatedViewAllTo={slug ? notesFacetFilterPath('effort', slug) : undefined}
              currentPath={slug ? effortPath(slug) : undefined}
              trailingSections={trailingSections}
              peekMode
              onPeekEntity={openPeek}
            />
          </div>
        }
      />

      {/* Schedule modal */}
      {pendingScheduleBlock && (
        <EditorDialog
          open
          onClose={() => setPendingScheduleBlock(null)}
          title="Schedule workout"
        >
            <CalendarCard
              selectedDate={null}
              onDateSelect={(date) => {
                void handleScheduleBlock(pendingScheduleBlock, date);
                setPendingScheduleBlock(null);
              }}
            />
        </EditorDialog>
      )}
      <WidgetComposerDialog
        open={widgetComposerOpen}
        onClose={() => setWidgetComposerOpen(false)}
        mode="add"
        initialWql={effortScope ? `sum:totalVolume{${effortScope.scopeFilter}} by {week}` : 'sum:totalVolume{} by {week}'}
        subsetQuery={effortScope?.notesWql ?? null}
        executor={queryService}
        tokenValues={effortScope?.tokens}
        onApply={(spec) => {
          activeSetDocument(appendWidget(activeDocument, spec));
        }}
      />
      <PropertyOverrideSheet
        open={overrideSheetOpen}
        onOpenChange={setOverrideSheetOpen}
        kind="effort"
        slug={effort.slug}
        label={effort.label}
        rawContent={activeDocument}
        storageOverride={storageService.storage}
        onInspectScope={(scope) => scopedLayers.selectScope(scope)}
        onSaved={(targetNotebookId) => {
          void refresh();
          void scopedLayers.reload();
          if (targetNotebookId === GLOBAL_OVERRIDE_SCOPE) {
            if (scopedNotebookId) {
              void navigate(effortPath(effort.slug));
            }
          } else {
            void navigate(`${effortPath(effort.slug)}?notebook=${encodeURIComponent(targetNotebookId)}`);
          }
        }}
        onRemoved={(targetNotebookId) => {
          void refresh();
          void scopedLayers.reload();
          if (scopedNotebookId && scopedNotebookId === targetNotebookId) {
            void navigate(effortPath(effort.slug), { replace: true });
          }
        }}
      />
      <AlertDialog
        open={confirmDeleteOpen}
        onOpenChange={(open) => {
          if (!deletingEffort) {
            setConfirmDeleteOpen(open);
            if (!open) setDeleteError(null);
          }
        }}
      >
        <AlertDialogBackdrop />
        <AlertDialogContent data-testid="effort-delete-dialog">
          <DialogHeader>
            <AlertDialogTitle>
              {scopedNotebookId
                ? 'Delete scoped override?'
                : isRevertingGlobalOverride
                  ? 'Revert Global Override?'
                  : 'Delete custom effort?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {scopedNotebookId
                ? `Remove the ${notebookSlugFromId(scopedNotebookId)} override for "${effort.label}"? The inherited definition remains untouched.`
                : isRevertingGlobalOverride
                  ? `Remove your Global Override for "${effort.label}" and revert to the inherited definition? Your workout sessions remain untouched.`
                  : `Permanently delete custom effort "${effort.label}"? Bundled efforts and your workout sessions remain untouched.`}
            </AlertDialogDescription>
          </DialogHeader>
          {deleteError && (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          )}
          <DialogFooter>
            <AlertDialogClose
              disabled={deletingEffort}
              onClick={() => setDeleteError(null)}
              data-testid="effort-delete-cancel"
            >
              Cancel
            </AlertDialogClose>
            <AlertDialogClose
              value="confirm"
              data-variant="destructive"
              disabled={deletingEffort}
              data-agent-confirm={`Deletes effort "${effort.label}"`}
              action={() => handleConfirmDelete()}
              data-testid="effort-delete-confirm"
            >
              {deletingEffort
                ? 'Deleting…'
                : scopedNotebookId
                  ? 'Delete override'
                  : isRevertingGlobalOverride
                    ? 'Revert override'
                    : 'Delete effort'}
            </AlertDialogClose>
          </DialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
