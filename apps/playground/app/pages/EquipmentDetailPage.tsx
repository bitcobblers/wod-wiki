/**
 * EquipmentDetailPage — /equipment/:slug
 *
 * Equipment as a first-class note page, mirroring EffortDetailPage:
 *   - JournalPageShell with NoteEditor (same document/undo path for create
 *     and edit — no detached form, no textarea-only page)
 *   - YAML frontmatter edited inline by the editor's property widget
 *   - Bundled equipment is read-only until first edit, which auto-clones
 *   - Create ("/equipment/<slug>?mode=create", or slug "new") uses the same
 *     editor layout; save commits note + projection through the shared
 *     commitReferenceNote seam.
 */

import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import type { EditorView } from '@codemirror/view';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import {
  GLOBAL_OVERRIDE_SCOPE,
  deleteScopedPropertyOverride,
  listScopedPropertyOverrides,
  notebookSlugFromId,
  saveScopedPropertyOverride,
  toNotebookId,
} from '@bitcobblers/wod-wiki-engine';
import { DocumentDuplicateIcon } from '@heroicons/react/20/solid';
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
} from "@bitcobblers/wod-wiki-ui/primitives";
import { NoteEditor } from '@/components/organisms/editor/NoteEditor';
import { useTheme } from '@/contexts/ThemeProvider';
import { JournalPageShell } from '@/panels/page-shells';
import type { ScriptBlock } from '@/components/Editor/types';
import { useColdRouteResolution } from '../hooks/useColdRouteResolution';
import { useEquipmentContent, useEquipmentLinks, blankEquipmentDocument } from '../hooks/useEquipmentContent';
import {
  ensureEditableBodyLine,
  readCreateDraft,
  writeCreateDraft,
  clearCreateDraft,
  useScopedPropertyLayers,
} from '../hooks/usePropertyNote';
import { useEditorSave } from '../hooks/useEditorSave';
import { useNotePageNav } from './shared/useNotePageNav';
import {
  NoteContextNav,
  noteOwnership,
  notesFacetFilterPath,
  useNoteContextLinks,
  noteLinkPath,
  type ContextNoteLink,
} from './shared/noteContextLinks';
import { PageActions } from './shared/PageActions';
import { useEquipmentRegistry } from '../contexts/EquipmentRegistryContext';
import { equipmentPath, effortPath, ROUTE_PATTERNS } from '../lib/routes';
import { useNav } from '../nav/NavContext';
import type { MenuSpec } from '../nav/menuModel';
import { toast } from '@/hooks/use-toast';
import { TEST_IDS } from '@/lib/testIds';
import { documentToEquipment } from '@bitcobblers/wod-wiki-lang';
import { commitReferenceNote } from '@/repositories/referenceNotes';
import { ResponsiveActions } from '../nav/ResponsiveActions';
import { fileToDisplayName } from '@/repositories/groupings';
import { appendWidget, resolveEntityScope } from '@bitcobblers/wod-wiki-wql';
import { queryService } from '@/services/queryService';
import { WidgetComposerDialog } from '../views/dashboards/WidgetComposerDialog';
import { storageService } from '@/services/storage';
import { PropertyOverrideSheet } from '@/components/organisms/notebook/PropertyOverrideSheet';
import { PropertyLayerStrip } from '@/components/organisms/notebook/PropertyLayerStrip';
export function EquipmentDetailPage() {
  const { slug: slugParam, tag: tagParam } = useParams<{ slug?: string; tag?: string }>();
  const slug = slugParam ?? tagParam;
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { openPeek, closePeek } = useNav();
  const rawNotebookParam = searchParams.get('notebook')?.trim() ?? '';
  const scopedNotebookId = useMemo(() => {
    if (!rawNotebookParam) return null;
    const normalized = toNotebookId(rawNotebookParam);
    return normalized === 'notebook/custom' ? null : normalized;
  }, [rawNotebookParam]);
  const { theme } = useTheme();
  const actualTheme = theme === 'dark' ? 'dark' : 'vs';
  const { isReady, refresh } = useEquipmentRegistry();

  const isCreateMode = searchParams.get('mode') === 'create' || slug === 'new';
  const {
    document,
    setDocument,
    isLoading,
    equipment,
    isEditable,
    notFound,
    remove,
    cloneForEdit,
    error,
    onLineChange,
    onBlur,
    flush,
  } = useEquipmentContent(slug);
  const { isSettling } = useColdRouteResolution({
    loading: !isReady || isLoading,
    missing: !isCreateMode && !equipment && !error && notFound,
  });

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
      kind: 'equipment',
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
          setScopedOwnerNoteId(`override/${notebookSlugFromId(scopedNotebookId)}/equipment/${slug}`);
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
      if (!scopedNotebookId || !equipment || !value.trim()) return;
      const { equipment: parsed, errors } = documentToEquipment(value, equipment);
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
        kind: 'equipment',
        slug: equipment.slug,
        rawContent: value,
        title: parsed.label.trim() || equipment.label,
      });
      setScopedOwnerNoteId(saved.ownerNoteId);
    },
    [scopedNotebookId, equipment],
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
    kind: 'equipment',
    slug: equipment?.slug ?? slug,
    scopedNotebookId,
    fallbackRawContent: document,
    fallbackReadOnly: !isEditable,
    onMutated: refresh,
  });

  const previousSlugRef = useRef(equipment?.slug);
  useEffect(() => {
    const previous = previousSlugRef.current;
    if (equipment && previous && equipment.slug !== previous && equipment.registrySource === 'user') {
      void navigate(equipmentPath(equipment.slug));
    }
    previousSlugRef.current = equipment?.slug;
  }, [equipment, navigate]);

  const [scriptBlocks, setScriptBlocks] = useState<ScriptBlock[]>([]);
  const [widgetComposerOpen, setWidgetComposerOpen] = useState(false);
  const [overrideSheetOpen, setOverrideSheetOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingEquipment, setDeletingEquipment] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const isDeletingRef = useRef(false);
  const equipmentScope = useMemo(
    () => (slug ? resolveEntityScope({ kind: 'equipment', slug, label: equipment?.label ?? slug }) : null),
    [slug, equipment?.label],
  );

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

  // Prevent unmount autosave flush from racing with deletion (WW-183).
  const activeSetDocument = useCallback((next: string) => {
    if (isDeletingRef.current) return;
    if (scopedNotebookId) {
      setScopedDocument(next);
    } else if (inspectedCustomOverride) {
      scopedLayers.setRawContent(next);
      setDocument(next);
    } else if (!inspectedReadOnlyLayer) {
      setDocument(next);
    }
  }, [scopedNotebookId, setScopedDocument, inspectedCustomOverride, inspectedReadOnlyLayer, scopedLayers, setDocument]);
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
      (scopedLayers.inspectedScope === GLOBAL_OVERRIDE_SCOPE || equipment?.sourceId === GLOBAL_OVERRIDE_SCOPE),
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!equipment || deletingEquipment) return;
    setDeletingEquipment(true);
    setDeleteError(null);
    isDeletingRef.current = true;
    try {
      if (scopedNotebookId) {
        cancelScoped();
        await deleteScopedPropertyOverride(storageService.storage, {
          targetNotebookId: scopedNotebookId,
          kind: 'equipment',
          slug: equipment.slug,
        });
        await refresh();
        await scopedLayers.reload();
        setConfirmDeleteOpen(false);
        toast({
          title: 'Override removed',
          description: `Removed the ${notebookSlugFromId(scopedNotebookId)} override for "${equipment.label}".`,
        });
        void navigate(equipmentPath(equipment.slug), { replace: true });
        return;
      }

      if (isRevertingGlobalOverride) {
        await scopedLayers.removeOverride(GLOBAL_OVERRIDE_SCOPE);
        setConfirmDeleteOpen(false);
        isDeletingRef.current = false;
        toast({
          title: 'Global Override removed',
          description: `Reverted "${equipment.label}" back to its inherited definition.`,
        });
        return;
      }

      await remove();
      setConfirmDeleteOpen(false);
      toast({
        title: 'Equipment deleted',
        description: `Deleted custom equipment "${equipment.label}".`,
      });
      void navigate(ROUTE_PATTERNS.equipment, { replace: true });
    } catch (err) {
      isDeletingRef.current = false;
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete equipment.');
    } finally {
      setDeletingEquipment(false);
    }
  }, [equipment, deletingEquipment, scopedNotebookId, cancelScoped, refresh, scopedLayers, isRevertingGlobalOverride, remove, navigate]);

  // ── Create mode ("/equipment/new?mode=create" or "?mode=create" on any slug) ──
  const buildBlankCreateDoc = useCallback((targetSlug: string | undefined): string => {
    const doc = blankEquipmentDocument(
      targetSlug && targetSlug !== 'new' ? targetSlug.trim().toLowerCase().replace(/\s+/g, '-') : '',
    );
    return doc.endsWith('\n\n') ? doc : `${doc}\n\n`;
  }, []);
  const initialCreateDocRef = useRef(buildBlankCreateDoc(slug));
  const [createDocument, setCreateDocument] = useState(() => readCreateDraft('equipment', slug) ?? initialCreateDocRef.current);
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
      const restored = readCreateDraft('equipment', slug) ?? fresh;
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
    writeCreateDraft('equipment', slug, next);
  }, [slug]);

  const handleCreateSubmit = useCallback(async () => {
    dismissCreateErrorToast();
    const activeCreateDoc = createEditorViewRef.current?.state.doc.toString() ?? createDocumentRef.current;
    const { equipment: parsed, errors } = documentToEquipment(activeCreateDoc);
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
      await commitReferenceNote({
        kind: 'equipment',
        slug: slugValue,
        rawContent: activeCreateDoc,
        title: parsed.label.trim() || fileToDisplayName(slugValue),
        expectedSourceRevision: 0,
      });
      await refresh();
      dismissCreateErrorToast();
      clearCreateDraft('equipment', slug);
      clearCreateDraft('equipment', slugValue);
      void navigate(equipmentPath(slugValue), { replace: true });
    } catch (err) {
      // Draft state is untouched — the document stays editable in the editor.
      showCreateErrorToast(
        'Save failed',
        err instanceof Error ? err.message : 'Failed to save equipment.',
      );
    }
  }, [slug, refresh, navigate, dismissCreateErrorToast, showCreateErrorToast]);

  // ── L3 nav from document content (display-only links — equipment bodies
  // are reference material, not runnable workouts) ──────────────────────────
  // Whiteboard equipment L3: Clone (read-only) and Copy link after the
  // outline. `key` republishes when the equipment loads so Clone's closure
  // never stays null.
  const handleCopyLink = useCallback(() => {
    void navigator.clipboard?.writeText(window.location.href)
  }, [])
  useNotePageNav({
    content: isCreateMode ? createDocument : activeDocument,
    scriptBlocks,
    enableUnrecognizedActions: false,
    helpfulActions: [
      ...(equipment
        ? [
            {
              id: 'override',
              label: !activeIsEditable ? 'Override Equipment' : 'Override Scope',
              testId: TEST_IDS.L3_EQUIPMENT_OVERRIDE,
              group: 'primary' as const,
              onRun: () => setOverrideSheetOpen(true),
              key: `ov-${equipment.slug}`,
            },
          ]
        : []),
      ...(equipment
        ? [
            {
              id: 'add-widget',
              label: 'Add widget',
              group: 'author' as const,
              onRun: () => setWidgetComposerOpen(true),
            },
          ]
        : []),
      ...(equipment && !activeIsEditable
        ? [
            {
              id: 'clone',
              label: 'Duplicate as new…',
              icon: DocumentDuplicateIcon,
              testId: TEST_IDS.EQUIPMENT_DETAIL_CLONE_BTN,
              group: 'organize' as const,
              onRun: () => void handleClone(),
              key: equipment.slug,
            },
          ]
        : []),
      ...(equipment && scopedNotebookId
        ? [
            {
              id: 'global-definition',
              label: 'Global Definition',
              group: 'organize' as const,
              onRun: () => void navigate(equipmentPath(equipment.slug)),
            },
          ]
        : []),
      { id: 'copy-link', label: 'Copy link', group: 'share' as const, onRun: handleCopyLink },
      ...(equipment && activeIsEditable
        ? [
            {
              id: 'delete',
              label: isRevertingGlobalOverride ? 'Revert Global Override' : 'Delete equipment',
              icon: Trash2,
              testId: TEST_IDS.EQUIPMENT_DETAIL_DELETE_BTN,
              group: 'danger' as const,
              onRun: () => {
                setDeleteError(null);
                setConfirmDeleteOpen(true);
              },
              key: `${equipment.slug}:delete`,
            },
          ]
        : []),
    ],
  });

  // ── Contextual links + guaranteed `< Equipment` parent fallback even for
  // UUID-backed seed records.
  const ownerNoteId = scopedNotebookId
    ? (scopedOwnerNoteId ?? `override/${notebookSlugFromId(scopedNotebookId)}/equipment/${slug}`)
    : (equipment?.ownerNoteId ?? (slug ? `equipment/${slug}` : ''));
  const ownership = useMemo(
    () => (ownerNoteId ? noteOwnership({ id: ownerNoteId, type: 'collection' }) : null),
    [ownerNoteId],
  );
  const parentLink: ContextNoteLink = useMemo(
    () => ownership?.up ?? { id: 'equipment', title: 'Equipment', to: ROUTE_PATTERNS.equipment },
    [ownership?.up],
  );
  const stamps = useMemo(
    () => (ownership?.stamps.length ? ownership.stamps : slug ? [equipmentPath(slug)] : []),
    [ownership?.stamps, slug],
  );
  const baseContext = useNoteContextLinks({
    noteId: ownerNoteId,
    stamps,
  });
  const links = useEquipmentLinks(equipment?.slug);
  const contextData = useMemo(() => ({
    efforts: links.efforts.map(e => ({ id: e.slug, title: e.label, to: effortPath(e.slug) })),
    related: links.usedBy.map(u => ({ id: u.noteId, title: u.title, to: noteLinkPath(u.noteId) })),
    relatedTotal: links.usedBy.length,
    relatedViewAllTo: equipment?.slug ? notesFacetFilterPath('equipment', equipment.slug) : undefined,
    backlinks: baseContext.backlinks,
  }), [links, equipment?.slug, baseContext.backlinks]);
  // Whiteboard equipment L2: related efforts (section above), recent
  // equipment last.
  const trailingSections = useMemo<MenuSpec>(() => [
    {
      kind: 'wql',
      id: 'recent-equipment',
      label: 'Recent equipment',
      query: ':equipment{}',
      limit: 5,
      toEntry: (e) => equipmentPath(e.id),
      filterEntry: (e) => e.id !== equipment?.ownerNoteId && e.id !== `equipment/${equipment?.slug ?? ''}`,
    },
  ], [equipment]);

  // ── Page title ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (equipment) {
      window.document.title = `WOD Wiki - ${equipment.label}`;
    }
  }, [equipment]);

  // ── Handle clone for edit ────────────────────────────────────────────────
  const handleClone = useCallback(async () => {
    if (!equipment) return;
    try {
      // cloneForEdit awaits the persisted copy commit — navigate only after.
      const cloned = await cloneForEdit();
      if (cloned) {
        void navigate(equipmentPath(cloned.slug));
        toast({
          title: 'Cloned',
          description: `Created a custom copy of "${equipment.label}". You can now edit it.`,
        });
      }
    } catch (err) {
      toast({
        title: 'Clone failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    }
  }, [cloneForEdit, equipment, navigate]);

  // ── Loading / error states ───────────────────────────────────────────────
  if (!isReady || isLoading || isScopedPending || (!isCreateMode && (notFound || !equipment) && isSettling && !error)) {
    return (
      <div role="status" className="flex items-center justify-center py-20">
        <div className="animate-pulse h-4 w-32 bg-muted rounded" />
      </div>
    );
  }

  if (isCreateMode) {
    const pageActions = (
      <ResponsiveActions
        navbar={
          <Button
            onClick={handleCreateSubmit}
            data-testid={TEST_IDS.EQUIPMENT_CREATE_BTN}
            className="shrink-0 max-lg:min-h-11 max-lg:px-2.5 max-lg:text-xs whitespace-nowrap"
          >
            Create Equipment
          </Button>
        }
      >
        {isCreateDirty && (
          <Badge variant="outline" data-testid={TEST_IDS.CREATE_DRAFT_UNSAVED_BADGE}>
            Unsaved draft
          </Badge>
        )}
        <Button
          variant="outline"
          onClick={() => {
            dismissCreateErrorToast();
            clearCreateDraft('equipment', slug);
            void navigate(ROUTE_PATTERNS.equipment);
          }}
        >
          Cancel
        </Button>
      </ResponsiveActions>
    );
    return (
      <div data-testid={TEST_IDS.EQUIPMENT_DETAIL_ROOT} className="contents">
        <JournalPageShell
          parent={{ label: 'Equipment', to: ROUTE_PATTERNS.equipment }}
          title={slug && slug !== 'new' ? `New equipment: ${slug}` : 'New equipment'}
          actions={pageActions}
          editor={
            <div className="relative" data-testid="equipment-create-editor">
              <NoteEditor
                key={`equipment-create-${slug ?? 'new'}`}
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

  if (error) {
    // A storage/load failure is actionable on its own — it must not masquerade
    // as "not found" (which offers to create a colliding definition).
    return (
      <div data-testid={TEST_IDS.EQUIPMENT_LOAD_ERROR} className="flex flex-col items-center justify-center gap-6 py-16 px-4 text-center max-w-lg mx-auto">
        <div className="space-y-2">
          <h2 className="text-xl font-semibold tracking-tight">Equipment could not be loaded</h2>
          <p className="text-sm text-destructive">{error}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button variant="outline" onClick={() => navigate(ROUTE_PATTERNS.equipment)}>
            Back to Equipment
          </Button>
        </div>
      </div>
    );
  }

  if (notFound || !equipment) {
    return (
      <div data-testid={TEST_IDS.EQUIPMENT_NOT_FOUND} className="flex flex-col items-center justify-center gap-6 py-16 px-4 text-center max-w-lg mx-auto">
        <div className="space-y-2">
          <h2 className="text-xl font-semibold tracking-tight">Equipment &ldquo;{slug}&rdquo; not found</h2>
          <p className="text-sm text-muted-foreground">
            No equipment definition exists for this slug yet. You can create a new definition page for it.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button
            onClick={() => navigate(`${equipmentPath(slug ?? 'new')}?mode=create`)}
            data-testid={TEST_IDS.EQUIPMENT_NOT_FOUND_CREATE_BTN}
          >
            Create Equipment Page
          </Button>
          <Button variant="outline" onClick={() => navigate(ROUTE_PATTERNS.equipment)}>
            Back to Equipment
          </Button>
        </div>
      </div>
    );
  }

  // ── Actions bar (rendered by JournalPageShell actions prop) ──────────────
  // Clean detail StickyPageHeader: < Parent + Title + Cast + passive Sync +
  // <2xl L3DrawerTrigger ONLY. Override and Clone live in grouped L3 Actions.
  const pageActions = <PageActions mode="notebook-readonly" index={[]} />;

  const sourceLabel = scopedNotebookId
    ? `Scoped · ${notebookSlugFromId(scopedNotebookId)}`
    : equipment.registrySource === 'bundled'
      ? 'Bundled'
      : 'Custom';

  return (
    <div data-testid={TEST_IDS.EQUIPMENT_DETAIL_ROOT} className="contents">
      <JournalPageShell
        parent={{ label: parentLink.title, to: parentLink.to ?? ROUTE_PATTERNS.equipment }}
        title={equipment.label}
        titleTestId={TEST_IDS.EQUIPMENT_DETAIL_LABEL}
        actions={pageActions}
        editor={
          <div className="relative" data-testid={TEST_IDS.EQUIPMENT_DETAIL_NOTEBOOK_EDITOR}>
            <div className="px-6 lg:px-10 pt-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  data-testid={TEST_IDS.EQUIPMENT_DETAIL_SOURCE}
                  variant={!activeIsEditable ? 'secondary' : 'default'}
                >
                  {sourceLabel}
                </Badge>
              </div>
              <PropertyLayerStrip
                kind="equipment"
                slug={equipment.slug}
                layers={scopedLayers.layers}
                winningScope={scopedLayers.winningScope}
                shadowedScopes={scopedLayers.shadowedScopes}
                inspectedScope={scopedLayers.inspectedScope}
                scopedNotebookId={scopedNotebookId}
                rulePrecedence={scopedLayers.rulePrecedence}
                busy={scopedLayers.saving}
                onSelectScope={(scope) => {
                  if (scope !== 'notebook/defaults' && scope !== GLOBAL_OVERRIDE_SCOPE && !scope.startsWith('feed:')) {
                    void navigate(`${equipmentPath(equipment.slug)}?notebook=${encodeURIComponent(scope)}`);
                  } else if (scopedNotebookId) {
                    scopedLayers.selectScope(scope);
                    void navigate(equipmentPath(equipment.slug));
                  } else {
                    scopedLayers.selectScope(scope);
                  }
                }}
                onOverrideGlobally={() => {
                  void scopedLayers.saveOverride(GLOBAL_OVERRIDE_SCOPE, activeDocument, equipment.label).then(() => {
                    toast({
                      title: 'Global Override created',
                      description: `"${equipment.label}" now uses your personal rules across all notebooks.`,
                    });
                    if (scopedNotebookId) {
                      void navigate(equipmentPath(equipment.slug));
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
                      toast({ title: 'Override removed', description: `Reverted "${equipment.label}".` });
                      if (scopedNotebookId === scope) {
                        void navigate(equipmentPath(equipment.slug), { replace: true });
                      }
                    });
                  }
                }}
              />
            </div>
            <NoteEditor
              key={`equipment-detail-${ownerNoteId}-${scopedNotebookId ?? (inspectedReadOnlyLayer ? scopedLayers.inspectedScope ?? 'readonly' : 'editable')}`}
              noteId={ownerNoteId}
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
              onBlocksChange={setScriptBlocks}
              onPeekEntity={openPeek}
              onClosePeek={closePeek}
            />
            {(contextData.efforts.length > 0 || contextData.related.length > 0 || contextData.backlinks.length > 0) && (
              <section
                aria-label="Backlinks and usage"
                data-testid={TEST_IDS.EQUIPMENT_INLINE_BACKLINKS}
                className="mt-6 border-t border-border pt-4 space-y-3"
              >
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Backlinks &amp; Used in
                </h2>
                {contextData.efforts.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-muted-foreground">Related efforts</div>
                    <ul className="flex flex-wrap gap-2">
                      {contextData.efforts.map((item) => (
                        <li key={item.id}>
                          <Link
                            to={item.to}
                            className="inline-flex items-center rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                          >
                            {item.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {contextData.related.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-muted-foreground">Used in notes</div>
                    <ul className="flex flex-wrap gap-2">
                      {contextData.related.map((item) => (
                        <li key={item.id}>
                          <Link
                            to={item.to}
                            className="inline-flex items-center rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                          >
                            {item.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {contextData.backlinks.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-muted-foreground">Backlinks</div>
                    <ul className="flex flex-wrap gap-2">
                      {contextData.backlinks.map((item) => (
                        <li key={item.id}>
                          <Link
                            to={item.to}
                            className="inline-flex items-center rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                          >
                            {item.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}
            <NoteContextNav
              data={contextData}
              up={parentLink}
              relatedLabel="Used in"
              relatedViewAllTo={equipment.slug ? notesFacetFilterPath('equipment', equipment.slug) : undefined}
              currentPath={equipmentPath(equipment.slug)}
              trailingSections={trailingSections}
              peekMode
              onPeekEntity={openPeek}
            />
          </div>
        }
      />
      <WidgetComposerDialog
        open={widgetComposerOpen}
        onClose={() => setWidgetComposerOpen(false)}
        mode="add"
        initialWql={equipmentScope ? `sum:totalVolume{${equipmentScope.scopeFilter}} by {week}` : 'sum:totalVolume{} by {week}'}
        subsetQuery={equipmentScope?.notesWql ?? null}
        executor={queryService}
        tokenValues={equipmentScope?.tokens}
        onApply={(spec) => {
          activeSetDocument(appendWidget(activeDocument, spec));
        }}
      />
      <PropertyOverrideSheet
        open={overrideSheetOpen}
        onOpenChange={setOverrideSheetOpen}
        kind="equipment"
        slug={equipment.slug}
        label={equipment.label}
        rawContent={activeDocument}
        storageOverride={storageService.storage}
        onInspectScope={(scope) => scopedLayers.selectScope(scope)}
        onSaved={(targetNotebookId) => {
          void refresh();
          void scopedLayers.reload();
          if (targetNotebookId === GLOBAL_OVERRIDE_SCOPE) {
            if (scopedNotebookId) {
              void navigate(equipmentPath(equipment.slug));
            }
          } else {
            void navigate(`${equipmentPath(equipment.slug)}?notebook=${encodeURIComponent(targetNotebookId)}`);
          }
        }}
        onRemoved={(targetNotebookId) => {
          void refresh();
          void scopedLayers.reload();
          if (scopedNotebookId && scopedNotebookId === targetNotebookId) {
            void navigate(equipmentPath(equipment.slug), { replace: true });
          }
        }}
      />
      <AlertDialog
        open={confirmDeleteOpen}
        onOpenChange={(open) => {
          if (!deletingEquipment) {
            setConfirmDeleteOpen(open);
            if (!open) setDeleteError(null);
          }
        }}
      >
        <AlertDialogBackdrop />
        <AlertDialogContent data-testid={TEST_IDS.EQUIPMENT_DELETE_DIALOG}>
          <DialogHeader>
            <AlertDialogTitle>
              {scopedNotebookId
                ? 'Delete scoped override?'
                : isRevertingGlobalOverride
                  ? 'Revert Global Override?'
                  : 'Delete custom equipment?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {scopedNotebookId
                ? `Remove the ${notebookSlugFromId(scopedNotebookId)} override for "${equipment.label}"? The inherited definition remains untouched.`
                : isRevertingGlobalOverride
                  ? `Remove your Global Override for "${equipment.label}" and revert to the inherited definition? Your workout sessions remain untouched.`
                  : `Permanently delete custom equipment "${equipment.label}"? Bundled equipment and your workout sessions remain untouched.`}
            </AlertDialogDescription>
          </DialogHeader>
          {deleteError && (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          )}
          <DialogFooter>
            <AlertDialogClose
              disabled={deletingEquipment}
              onClick={() => setDeleteError(null)}
              data-testid={TEST_IDS.EQUIPMENT_DELETE_CANCEL}
            >
              Cancel
            </AlertDialogClose>
            <AlertDialogClose
              value="confirm"
              data-variant="destructive"
              disabled={deletingEquipment}
              data-agent-confirm={`Deletes equipment "${equipment.label}"`}
              action={() => handleConfirmDelete()}
              data-testid={TEST_IDS.EQUIPMENT_DELETE_CONFIRM}
            >
              {deletingEquipment
                ? 'Deleting…'
                : scopedNotebookId
                  ? 'Delete override'
                  : isRevertingGlobalOverride
                    ? 'Revert override'
                    : 'Delete equipment'}
            </AlertDialogClose>
          </DialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
