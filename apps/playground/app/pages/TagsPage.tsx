/**
 * TagsPage — the tag editor at /t/:type/:tag (one tag's direct route).
 *
 * A tag is a named bundle a script can reference with `#slug`. This page
 * is where those bundles are written: what the requested tag contributes
 * (metrics with typed values and units, other tags, and functions), and
 * which kind it is. Creating a new tag is offered here too.
 *
 * The catalogue of tags itself is a list surface like every other:
 * /tags renders the tag plane's query output (`:tag{}`), one row per tag,
 * each row linking here. This page is deliberately not a list.
 *
 * A tag's slug is its label — that is what a script writes. The catalogue
 * holds one namespace, so a user-defined tag layers over a seeded tag of
 * the same slug.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  BUILTIN_CALCS,
  GLOBAL_OVERRIDE_SCOPE,
  contributionsFromParsedTag,
  findTagContributionCycles,
  notebookSlugFromId,
  parseQuery,
  toNotebookId,
  type ParsedFindQuery,
} from '@bitcobblers/wod-wiki-engine';
import { documentToTag } from '@bitcobblers/wod-wiki-lang';
import type { Note, Tag, TagContribution, TagTypeRecord } from '@bitcobblers/wod-wiki-core';
import { Plus, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  DialogFooter,
  DialogHeader,
  Input,
} from '@bitcobblers/wod-wiki-ui/primitives';
import { storageService } from '@/services/storage';
import { queryService } from '@/services/queryService';
import { loadTagIndex, refreshTagIndex } from '@/services/tags/tagCatalogue';
import { useTagIndex } from '@/hooks/useTagIndex';
import { hydrateUserCalcs } from '@/stores/userCalcStore';
import { resolveEntityScope } from '@bitcobblers/wod-wiki-wql';
import { commitReferenceNote } from '@/repositories/referenceNotes';
import { NoteEditor } from '@/components/organisms/editor/NoteEditor';
import { PropertyLayerStrip } from '@/components/organisms/notebook/PropertyLayerStrip';
import { PropertyOverrideSheet } from '@/components/organisms/notebook/PropertyOverrideSheet';
import { CastButtonRpc } from '@/components/organisms/cast/CastButtonRpc';
import { L3DrawerTrigger } from '@/panels/page-shells';
import { toast } from '@/hooks/use-toast';
import { useColdRouteResolution } from '../hooks/useColdRouteResolution';
import {
  buildTagNoteDocument,
  ensureEditableBodyLine,
  usePropertyNote,
  useScopedPropertyLayers,
} from '../hooks/usePropertyNote';
import { tagPath, tagCategoryPath, effortPath, equipmentPath, ROUTE_PATTERNS } from '../lib/routes';
import { toEntry } from '../lib/entryMapper';
import { entryOpenHref } from '../lib/entryActions';
import { useNav } from '../nav/NavContext';
import type { NavItemL3 } from '../nav/navTypes';
import type { MenuSpec } from '../nav/menuModel';
import { NoteContextNav, EMPTY_NOTE_CONTEXT, noteLinkPath } from './shared/noteContextLinks';
import { TEST_IDS } from '@/lib/testIds';
/** A function a tag can carry, with the grain it runs at. */
interface FunctionOption {
  name: string;
  grain: string;
}

const GRAIN_BY_SCOPE: Record<string, string> = {
  segment: 'per record',
  workout: 'at workout end',
};

/**
 * The scopes a function can run at. Store scope has no evaluator yet, so a
 * function that spans workouts is not offered.
 */
const RUNNABLE_SCOPES = new Set(['segment', 'workout']);

export interface TagsPageProps {
  /** /t/:type — the Tag Category slug when opened on a category route. */
  initialType?: string;
  /** /t/:type/:tag deep link — the tag label to open on load. */
  initialTag?: string;
}

export function TagsPage({ initialType, initialTag }: TagsPageProps = {}) {
  const params = useParams<{ type?: string; tag?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const activeCategory = (initialType ?? params.type ?? '').trim();
  const requestedTag = searchParams.get('tag') ?? initialTag ?? params.tag;
  const rawNotebookParam = searchParams.get('notebook')?.trim() ?? '';
  const scopedNotebookId = useMemo(() => {
    if (!rawNotebookParam) return null;
    const normalized = toNotebookId(rawNotebookParam);
    return normalized === GLOBAL_OVERRIDE_SCOPE ? null : normalized;
  }, [rawNotebookParam]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [tagTypes, setTagTypes] = useState<TagTypeRecord[]>([]);
  const [effortSlugs, setEffortSlugs] = useState<Array<{ id: string; label: string; type: string }>>([]);
  const [equipmentSlugs, setEquipmentSlugs] = useState<Array<{ id: string; label: string; type: string }>>([]);
  const [functions, setFunctions] = useState<FunctionOption[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState('');
  const [contributions, setContributions] = useState<TagContribution[]>([]);
  const [newLabel, setNewLabel] = useState('');
  const [newKind, setNewKind] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [creating, setCreating] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [taggedNotes, setTaggedNotes] = useState<Note[]>([]);
  const [loadingTaggedNotes, setLoadingTaggedNotes] = useState(false);
  const [overrideSheetOpen, setOverrideSheetOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingTag, setDeletingTag] = useState(false);
  const newLabelInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try {
      const [storedTags, storedTypes, storedEfforts, storedEquipment] = await Promise.all([
        storageService.getAllTags(),
        storageService.getAllTagTypes(),
        storageService.getAllEfforts().catch(() => []),
        storageService.getAllEquipment().catch(() => []),
      ]);
      // A calc that does not compile must not keep the page from listing tags.
      const hydration = await hydrateUserCalcs().catch(() => ({ defs: [], errors: [] }));
      const index = await loadTagIndex();
      const resolvedBySlug = new Map(index.list().map((definition) => [definition.slug, definition]));
      const resolvedStoredTags = storedTags.map((tag): Tag => {
        const resolved = resolvedBySlug.get(tag.label);
        return resolved && (tag.contributions?.length ?? 0) === 0 && resolved.contributions.length > 0
          ? { ...tag, contributions: [...resolved.contributions] }
          : tag;
      });
      const storedSlugs = new Set(resolvedStoredTags.map(tag => tag.label));
      const bundledTags: Tag[] = index.list()
        .filter(definition => !definition.isCategory && !storedSlugs.has(definition.slug))
        .map(definition => ({
          id: `builtin-${definition.slug}`,
          label: definition.slug,
          contributions: [...definition.contributions],
          createdAt: 0,
        }));
      setTags([...resolvedStoredTags, ...bundledTags]);
      setTagTypes(storedTypes);
      setEffortSlugs(storedEfforts.map(e => ({ id: e.id || `effort-${e.slug}`, label: e.slug, type: 'effort' })));
      setEquipmentSlugs(storedEquipment.map(eq => ({ id: eq.id || `equipment-${eq.slug}`, label: eq.slug, type: 'equipment' })));
      const options: FunctionOption[] = BUILTIN_CALCS.filter(calc =>
        RUNNABLE_SCOPES.has(calc.scope),
      ).map(calc => ({
        name: calc.id,
        grain: GRAIN_BY_SCOPE[calc.scope] ?? calc.scope,
      }));
      for (const calc of hydration.defs) {
        if (!RUNNABLE_SCOPES.has(calc.scope)) continue;
        options.push({ name: calc.id, grain: GRAIN_BY_SCOPE[calc.scope] ?? calc.scope });
      }
      setFunctions(options);
    } finally {
      setHasLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A link from the editor or /tags catalogue points at a tag: resolve category-aware & case-insensitively (WW-148).
  const matchedRequestedTag = useMemo(() => {
    if (!requestedTag || tags.length === 0) return null;
    const reqLower = requestedTag.toLowerCase();
    const catLower = activeCategory.toLowerCase();
    return (
      (catLower && catLower !== 'general' && catLower !== 'tag'
        ? tags.find((tag) => (tag.type ?? '').toLowerCase() === catLower && tag.label.toLowerCase() === reqLower)
        : undefined) ??
      tags.find((tag) => tag.label.toLowerCase() === reqLower) ??
      null
    );
  }, [requestedTag, activeCategory, tags]);

  useEffect(() => {
    setSelectedId(matchedRequestedTag ? matchedRequestedTag.id : null);
  }, [matchedRequestedTag]);

  const selected = tags.find(tag => tag.id === selectedId) ?? matchedRequestedTag;
  const detailTagLabel = selected?.label ?? requestedTag ?? '';
  const detailCategory = (selected?.type || activeCategory || 'general').trim();

  // Drill-down query: load all notes/workouts/dashboards/guides carrying this tag (WW-148).
  useEffect(() => {
    if (!requestedTag) {
      setTaggedNotes([]);
      setLoadingTaggedNotes(false);
      return;
    }
    let cancelled = false;
    setLoadingTaggedNotes(true);
    const reqLower = requestedTag.toLowerCase();
    const catLower = detailCategory.toLowerCase();
    const scope = resolveEntityScope({
      kind: 'tag',
      category: detailCategory || 'general',
      slug: detailTagLabel || requestedTag,
      label: detailTagLabel || requestedTag,
    });
    const parsedWql = parseQuery(scope.notesWql);
    void (async () => {
      try {
        const matchedById = new Map<string, Note>();
        // 1. Direct tag-junction lookup (catches dashboards, guides, efforts, and user notes alike).
        const allTags = await storageService.getAllTags().catch(() => [] as Tag[]);
        const exactKindTagIds = allTags
          .filter(
            (t) =>
              t.label.toLowerCase() === reqLower &&
              (!catLower || catLower === 'general' || catLower === 'tag' || (t.type ?? '').toLowerCase() === catLower),
          )
          .map((t) => t.id);
        const fallbackTagIds =
          exactKindTagIds.length > 0
            ? exactKindTagIds
            : allTags.filter((t) => t.label.toLowerCase() === reqLower).map((t) => t.id);
        if (fallbackTagIds.length > 0) {
          const linkGroups = await storageService.storage
            .readonly('note_tags')
            .getAllFromIndexMany('by-tag', fallbackTagIds)
            .catch(() => [] as Array<Array<{ noteId: string }>>);
          const noteIds = [...new Set(linkGroups.flatMap((g) => g.map((l) => l.noteId)))];
          if (noteIds.length > 0) {
            const notes = await storageService.getNotesByIds(noteIds).catch(() => [] as Note[]);
            for (const note of notes) {
              if (note && note.type !== 'notebook') matchedById.set(note.id, note);
            }
          }
        }
        // 2. WQL entity-scope query (catches inline/unindexed note tags and respects WQL filters).
        if (!parsedWql.error && parsedWql.family === 'find') {
          const res = await queryService.runFind(parsedWql as ParsedFindQuery).catch(() => null);
          if (res?.notes) {
            for (const note of res.notes) {
              if (note && note.type !== 'notebook') matchedById.set(note.id, note);
            }
          }
        }
        if (!cancelled) {
          const sorted = [...matchedById.values()].sort(
            (a, b) => (b.date ?? b.createdAt ?? 0) - (a.date ?? a.createdAt ?? 0),
          );
          setTaggedNotes(sorted);
        }
      } finally {
        if (!cancelled) setLoadingTaggedNotes(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [requestedTag, detailTagLabel, detailCategory, tags.length]);

  const { isSettling, settlementTick } = useColdRouteResolution({
    loading: !hasLoaded || loadingTaggedNotes,
    missing: Boolean(requestedTag && !selected && taggedNotes.length === 0),
  });

  useEffect(() => {
    if (!settlementTick || !requestedTag || selected) return;
    void load();
  }, [settlementTick, requestedTag, selected, load]);

  const prevSelectedIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selected) {
      prevSelectedIdRef.current = null;
      return;
    }
    const idChanged = prevSelectedIdRef.current !== selected.id;
    prevSelectedIdRef.current = selected.id;
    setLabel(selected.label);
    setKind(selected.type ?? '');
    setContributions(selected.contributions ?? []);
    if (idChanged) {
      setSaved(false);
    }
  }, [selected]);

  const tagIndex = useTagIndex();
  const cycles = useMemo(() => findTagContributionCycles(tagIndex), [tagIndex]);

  const activeTagType = useMemo(
    () => tagTypes.find(t => t.name.toLowerCase() === activeCategory.toLowerCase()) ?? null,
    [tagTypes, activeCategory],
  );
  const categoryChildren = useMemo(() => {
    if (!activeCategory) return [];
    const norm = activeCategory.toLowerCase();
    if (norm === 'effort') {
      return [...effortSlugs, ...tags.filter(t => t.type?.toLowerCase() === 'effort')];
    }
    if (norm === 'equipment') {
      return [...equipmentSlugs, ...tags.filter(t => t.type?.toLowerCase() === 'equipment')];
    }
    if (norm === 'tag' || norm === 'general') {
      return tags.filter(t => !t.type || t.type.toLowerCase() === 'tag' || t.type.toLowerCase() === 'general');
    }
    return tags.filter(t => t.type?.toLowerCase() === norm);
  }, [tags, effortSlugs, equipmentSlugs, activeCategory]);

  const propertyNote = usePropertyNote(
    selected ? (kind || activeCategory || 'tag') : (activeCategory || undefined),
    selected ? selected.label : requestedTag || undefined,
    selected,
    activeTagType,
  );

  const layerKind = selected ? ('tag' as const) : ('tag-type' as const);
  const layerSlug = selected ? selected.label : (!requestedTag && activeCategory ? activeCategory : undefined);
  const refreshTagSurface = useCallback(async () => {
    await refreshTagIndex();
    await load();
  }, [load]);

  const scopedLayers = useScopedPropertyLayers({
    kind: layerKind,
    slug: layerSlug,
    scopedNotebookId,
    fallbackRawContent: propertyNote.document,
    onMutated: refreshTagSurface,
  });

  // Sync Tag editor form state only when switching into/out of a scoped override or feed layer.
  const lastSyncedLayerKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selected) {
      lastSyncedLayerKeyRef.current = null;
      return;
    }
    const layer = scopedLayers.activeLayer;
    if (!layer) return;
    const isScopedOrFeed =
      Boolean(scopedNotebookId) ||
      layer.scope === GLOBAL_OVERRIDE_SCOPE ||
      layer.scope.startsWith('feed:');
    const layerKey = `${selected.id}:${layer.scope}:${isScopedOrFeed ? 'scoped' : 'base'}`;
    if (lastSyncedLayerKeyRef.current === null && !isScopedOrFeed) {
      // Initial mount on the user/default base tag: avoid clobbering in-progress edits.
      lastSyncedLayerKeyRef.current = layerKey;
      return;
    }
    if (lastSyncedLayerKeyRef.current === layerKey) return;
    lastSyncedLayerKeyRef.current = layerKey;
    if (!isScopedOrFeed) {
      setLabel(selected.label);
      setKind(selected.type ?? '');
      setContributions(selected.contributions ?? []);
      return;
    }
    const parsed = documentToTag(layer.rawContent, selected.type || activeCategory || 'tag');
    if (parsed.tag) {
      setLabel(parsed.tag.label || selected.label);
      setKind(parsed.tag.category ?? selected.type ?? '');
      setContributions(contributionsFromParsedTag(parsed.tag));
    }
  }, [selected, scopedLayers.activeLayer, scopedNotebookId, activeCategory]);

  const isBuiltinSelected = Boolean(selected?.id.startsWith('builtin-'));
  const inspectingFeedLayer = Boolean(scopedLayers.inspectedScope?.startsWith('feed:'));
  const inspectingScopedLayer = Boolean(scopedNotebookId && scopedLayers.inspectedScope === scopedNotebookId);
  const inspectingGlobalLayer = scopedLayers.inspectedScope === GLOBAL_OVERRIDE_SCOPE;
  const inspectingLayerOverride = inspectingScopedLayer || inspectingGlobalLayer || inspectingFeedLayer;

  const activeIsEditable = useMemo(() => {
    if (inspectingFeedLayer) return false;
    if (scopedNotebookId) return !(scopedLayers.activeLayer?.readOnly);
    if (selected) {
      if (isBuiltinSelected) return inspectingGlobalLayer;
      return true;
    }
    if (activeCategory) {
      if (scopedLayers.layers.some((l) => l.scope.startsWith('feed:')) && scopedLayers.isReadOnly) {
        return false;
      }
      return !inspectingFeedLayer;
    }
    return false;
  }, [inspectingFeedLayer, scopedNotebookId, scopedLayers.activeLayer?.readOnly, scopedLayers.layers, scopedLayers.isReadOnly, selected, isBuiltinSelected, inspectingGlobalLayer, activeCategory]);

  const activePropertyDoc = useMemo(() => {
    if (inspectingLayerOverride) {
      return ensureEditableBodyLine(scopedLayers.rawContent || propertyNote.document);
    }
    return ensureEditableBodyLine(propertyNote.document);
  }, [inspectingLayerOverride, scopedLayers.rawContent, propertyNote.document]);

  const handlePropertyDocChange = useCallback((next: string) => {
    setSaved(false);
    if (inspectingLayerOverride) {
      scopedLayers.setRawContent(next);
    } else {
      propertyNote.setDocument(next);
    }
  }, [inspectingLayerOverride, scopedLayers, propertyNote]);

  const isRevertingTagOverride = Boolean(
    selected &&
      (Boolean(scopedNotebookId) || (isBuiltinSelected && inspectingGlobalLayer)),
  );

  const save = async (): Promise<boolean> => {
    if (!selected || !activeIsEditable) return false;
    const trimmed = label.trim();
    if (trimmed.length === 0) {
      setError('A tag needs a name — that name is what `#slug` refers to.');
      return false;
    }
    const clash = tags.find(tag => tag.id !== selected.id && tag.label.trim() === trimmed);
    if (clash) {
      setError(`Another tag is already called "${trimmed}".`);
      return false;
    }
    const updatedTag: Tag = {
      ...selected,
      label: trimmed,
      type: kind || undefined,
      contributions,
    };
    const noteCat = kind || activeCategory || 'tag';
    const noteId = `t/${noteCat}/${trimmed}`;
    const bodyPart = activePropertyDoc.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();
    const baseDoc = buildTagNoteDocument(updatedTag, noteCat);
    const syncedDoc = bodyPart
      ? `${baseDoc.match(/^---\r?\n[\s\S]*?\r?\n---/)?.[0] ?? ''}\n\n${bodyPart}`
      : baseDoc;

    if (scopedNotebookId || inspectingGlobalLayer || isBuiltinSelected) {
      const targetScope = scopedNotebookId ?? GLOBAL_OVERRIDE_SCOPE;
      await scopedLayers.saveOverride(targetScope, syncedDoc, trimmed);
      setError(null);
      setSaved(true);
      return true;
    }

    await commitReferenceNote({
      kind: 'tag',
      slug: trimmed,
      title: trimmed,
      rawContent: syncedDoc,
      expectedSourceRevision: propertyNote.sourceRevision,
      noteId,
    });
    await refreshTagIndex();
    await load();
    setError(null);
    setSaved(true);
    return true;
  };

  const create = async (overrideLabel?: string, overrideKind?: string): Promise<void> => {
    if (creating) return;
    const trimmed = (overrideLabel ?? newLabel).trim();
    const targetKind = overrideKind !== undefined ? overrideKind : newKind;
    if (trimmed.length === 0) {
      setError('A tag needs a name.');
      return;
    }
    const existingTags = hasLoaded ? tags : await storageService.getAllTags();
    if (existingTags.some(tag => tag.label.trim() === trimmed)) {
      setError(`A tag called "${trimmed}" already exists.`);
      return;
    }
    setCreating(true);
    try {
      const tag: Tag = {
        id: `tag-${trimmed}-${Date.now().toString(36)}`,
        label: trimmed,
        type: targetKind || undefined,
        contributions: [],
        createdAt: Date.now(),
      };
      await storageService.putTag(tag);
      await refreshTagIndex();
      await load();
      setSelectedId(tag.id);
      setNewLabel('');
      setError(null);
    } finally {
      setCreating(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (!selected) return;
    if (scopedNotebookId) {
      await scopedLayers.removeOverride(scopedNotebookId);
      toast({
        title: 'Override removed',
        description: `Removed the ${notebookSlugFromId(scopedNotebookId)} override for "#${selected.label}".`,
      });
      void navigate(tagPath(kind || activeCategory || 'tag', selected.label), { replace: true });
      return;
    }
    if (isBuiltinSelected && inspectingGlobalLayer) {
      await scopedLayers.removeOverride(GLOBAL_OVERRIDE_SCOPE);
      toast({
        title: 'Global Override removed',
        description: `Reverted "#${selected.label}" back to its inherited definition.`,
      });
      return;
    }
    await storageService.deleteTag(selected.id);
    await refreshTagIndex();
    await load();
    setSelectedId(null);
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!selected || deletingTag) return;
    setDeletingTag(true);
    try {
      await remove();
      setConfirmDeleteOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete tag.');
    } finally {
      setDeletingTag(false);
    }
  };

  const updateContribution = (index: number, contribution: TagContribution): void => {
    setSaved(false);
    setContributions(current => current.map((entry, i) => (i === index ? contribution : entry)));
  };

  const removeContribution = (index: number): void => {
    setSaved(false);
    setContributions(current => current.filter((_, i) => i !== index));
  };

  // The kinds a tag can have: the registered types, plus the kinds the tags
  // actually use (a kind can be written without being registered).
  const kindOptions = useMemo(() => {
    const names = new Set(tagTypes.map(type => type.name));
    for (const tag of tags) {
      if (tag.type) names.add(tag.type);
    }
    if (kind && !names.has(kind)) names.add(kind);
    return [...names].sort();
  }, [tagTypes, tags, kind]);

  // ── Whiteboard tag L2/L3 ────────────────────────────────────────────────────
  // save/remove close over the live edit state; the L3 rows read them through
  // refs so a click always runs the current draft, never a stale publish.
  const saveRef = useRef(save);
  saveRef.current = save;
  const handleCopyLink = useCallback(() => {
    void navigator.clipboard?.writeText(window.location.href);
  }, []);

  const { setL3Items, setL3Actions, openPeek, closePeek } = useNav();

  const saveCategory = useCallback(async () => {
    if (!activeCategory) return;
    if (scopedNotebookId || inspectingGlobalLayer) {
      await scopedLayers.saveOverride(
        scopedNotebookId ?? GLOBAL_OVERRIDE_SCOPE,
        activePropertyDoc,
        activeTagType?.label ?? activeCategory,
      );
      toast({
        title: 'Category Override saved',
        description: `Saved #${activeCategory} category rule.`,
      });
      return;
    }
    await propertyNote.save();
  }, [activeCategory, scopedNotebookId, inspectingGlobalLayer, scopedLayers, activePropertyDoc, activeTagType?.label, propertyNote]);

  const saveCategoryRef = useRef(saveCategory);
  saveCategoryRef.current = saveCategory;
  const hasCategoryDoc = Boolean(activePropertyDoc);

  useEffect(() => {
    const actions = [
      ...(selected
        ? [
            { id: 'helpful-override', label: !activeIsEditable ? 'Override Tag' : 'Override Scope', onRun: () => setOverrideSheetOpen(true) },
            ...(activeIsEditable
              ? [
                  { id: 'helpful-save', label: 'Save', onRun: () => void saveRef.current() },
                  {
                    id: 'helpful-delete',
                    label: isRevertingTagOverride ? 'Revert Global Override' : 'Delete',
                    onRun: () => setConfirmDeleteOpen(true),
                  },
                ]
              : []),
          ]
        : hasCategoryDoc
          ? [
              { id: 'helpful-override-category', label: 'Override Scope', onRun: () => setOverrideSheetOpen(true) },
              ...(activeIsEditable
                ? [{ id: 'helpful-save-category', label: 'Save Category Note', onRun: () => void saveCategoryRef.current() }]
                : []),
            ]
          : []),
      { id: 'helpful-copy-link', label: 'Copy link', onRun: handleCopyLink },
    ];
    setL3Actions?.(actions);
    return () => setL3Actions?.([]);
  }, [selected, activeIsEditable, isRevertingTagOverride, hasCategoryDoc, handleCopyLink, setL3Actions]);

  useEffect(() => {
    const outline: NavItemL3[] = [
      { id: 'tags-new', label: 'New tag', level: 3, action: { type: 'scroll', sectionId: 'tags-new' } },
    ];
    if (selected) {
      outline.push({ id: 'tags-editor', label: `Edit ${selected.label}`, level: 3, action: { type: 'scroll', sectionId: 'tags-editor' } });
    } else if (activeCategory) {
      outline.push({ id: 'tags-category', label: `Category: ${activeCategory}`, level: 3, action: { type: 'scroll', sectionId: 'tags-category' } });
    }
    setL3Items(outline);
    return () => setL3Items([]);
  }, [selected, activeCategory, setL3Items]);

  const up = useMemo(
    () => (activeCategory && selected
      ? { id: activeCategory, title: activeCategory, to: tagCategoryPath(activeCategory) }
      : { id: 'tags', title: 'Tags', to: ROUTE_PATTERNS.tags }),
    [activeCategory, selected],
  );
  // Whiteboard tag L2: important tagged notes, linked efforts/equipment,
  // recent tags last.
  const tagL2 = useMemo<MenuSpec>(() => {
    const spec: MenuSpec = [];
    if (selected) {
      const tagScope = resolveEntityScope({
        kind: 'tag',
        category: selected.type || activeCategory || 'tag',
        slug: selected.label,
        label: selected.label,
      });
      spec.push({
        kind: 'wql',
        id: 'tagged-notes',
        label: 'Tagged notes',
        query: tagScope.notesWql,
        limit: 5,
        toEntry: (e) => noteLinkPath(e.id),
      });
    }
    if (activeCategory === 'effort' && categoryChildren.length > 0) {
      spec.push({
        kind: 'section',
        id: 'tag-efforts',
        label: 'Efforts',
        entries: categoryChildren.map(child => ({
          kind: 'link' as const,
          id: child.id,
          label: child.label,
          to: effortPath(child.label),
        })),
      });
    }
    if (activeCategory === 'equipment' && categoryChildren.length > 0) {
      spec.push({
        kind: 'section',
        id: 'tag-equipment',
        label: 'Equipment',
        entries: categoryChildren.map(child => ({
          kind: 'link' as const,
          id: child.id,
          label: child.label,
          to: equipmentPath(child.label),
        })),
      });
    }
    if (tags.length > 0) {
      spec.push({
        kind: 'section',
        id: 'all-tags',
        label: 'Tags',
        entries: tags.slice(0, 20).map(tag => ({
          kind: 'link' as const,
          id: tag.id,
          label: `#${tag.label}`,
          to: tagPath(tag.type || activeCategory || 'tag', tag.label),
        })),
      });
    }
    return spec;
  }, [selected, activeCategory, categoryChildren, tags]);

  const tagContextNav = (
    <NoteContextNav
      data={EMPTY_NOTE_CONTEXT}
      up={up}
      sections={tagL2}
      peekMode
      onPeekEntity={openPeek}
    />
  );

  const tagMissing = Boolean(
    requestedTag && hasLoaded && !loadingTaggedNotes && !isSettling && !selected && taggedNotes.length === 0,
  );
  const isTagDetailRoute = Boolean(requestedTag && !tagMissing);
  const detailScopeNotesWql = useMemo(() => {
    if (!requestedTag) return null;
    return resolveEntityScope({
      kind: 'tag',
      category: detailCategory || 'general',
      slug: detailTagLabel || requestedTag,
      label: detailTagLabel || requestedTag,
    }).notesWql;
  }, [requestedTag, detailCategory, detailTagLabel]);

  const newTagFormSection = (
    <section id="tags-new" className="space-y-3">
      <h2 className="text-base font-semibold text-foreground">New tag</h2>
      <div className="p-4 sm:p-5 rounded-xl border border-border bg-card space-y-3">
        <form
          onSubmit={event => {
            event.preventDefault();
            void create();
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="w-full sm:flex-1 min-w-0">
            <label htmlFor="tag-new-name" className="block text-xs font-medium text-muted-foreground mb-1">Name</label>
            <Input
              id="tag-new-name"
              ref={newLabelInputRef}
              className="w-full min-h-11 lg:min-h-9 h-11 lg:h-9 rounded-md border border-input bg-background px-3 text-base lg:text-xs"
              placeholder="heavy"
              value={newLabel}
              onValueChange={next => setNewLabel(next)}
            />
          </div>
          <div className="w-full sm:w-44 min-w-0">
            <label htmlFor="tag-new-kind" className="block text-xs font-medium text-muted-foreground mb-1">Tag Category</label>
            <select
              id="tag-new-kind"
              className="w-full min-h-11 lg:min-h-9 h-11 lg:h-9 rounded-md border border-input bg-background px-2 text-base lg:text-xs outline-none focus:border-primary"
              value={newKind}
              onChange={event => setNewKind(event.target.value)}
            >
              <option value="">—</option>
              {kindOptions.map(name => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" size="sm" className="min-h-11 lg:min-h-9 h-11 lg:h-9 px-3.5 text-xs">
            <Plus className="size-3.5 mr-1" /> Add Tag
          </Button>
        </form>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </div>
    </section>
  );

  return (
    <div className="w-full max-w-4xl min-w-0 mx-auto px-4 py-6 sm:p-6 space-y-8 overflow-x-hidden">
      {tagContextNav}
      <section className="space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div>
            {isTagDetailRoute ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground mb-1">
                  <Link to={ROUTE_PATTERNS.tags} className="hover:text-foreground transition-colors">
                    Tags
                  </Link>
                  {activeCategory && (
                    <>
                      <span aria-hidden="true">/</span>
                      <Link to={tagCategoryPath(activeCategory)} className="hover:text-foreground transition-colors">
                        {activeCategory}
                      </Link>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-semibold text-foreground">#{detailTagLabel}</h1>
                  {detailCategory && (
                    <span className="rounded-full border border-border bg-muted/50 px-2 py-0.5 font-mono text-xs uppercase tracking-wider text-muted-foreground">
                      {detailCategory}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {loadingTaggedNotes
                    ? 'Searching tagged entries…'
                    : `${taggedNotes.length} tagged ${taggedNotes.length === 1 ? 'entry' : 'entries'}`}
                </p>
              </>
            ) : (
              <>
                <h1 className="text-lg font-semibold text-foreground">Tags</h1>
                <p className="text-sm text-muted-foreground">
                  A tag is a named bundle a script can point at:{' '}
                  <code className="font-mono">5 reps @ 100 kg {'#heavy'}</code>. What the tag brings
                  applies to the line it sits on. A tag can contribute a metric (a typed value with a unit),
                  another tag, or a function — a named calculation that runs where the tag applies.
                </p>
              </>
            )}
          </div>
          {/* Cast + lg–2xl Page options: shared navbar on mobile, desktop header here. */}
          <div className="max-lg:hidden flex items-center gap-1.5">
            <CastButtonRpc />
            <L3DrawerTrigger />
          </div>
        </div>
        {cycles.length > 0 && (
          <p role="alert" className="text-xs text-destructive">
            These tags apply each other in a loop: {cycles.map(cycle => cycle.join(' → ')).join('; ')}.
            A loop contributes nothing.
          </p>
        )}
      </section>

      {!isTagDetailRoute && newTagFormSection}

      {isTagDetailRoute && (taggedNotes.length > 0 || selected) && (
        <section id="tags-drilldown" data-testid={TEST_IDS.TAG_DETAIL_NOTES_LIST} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">Tagged entries</h2>
            {detailScopeNotesWql && (
              <Link
                to={`${ROUTE_PATTERNS.notes}?q=${encodeURIComponent(detailScopeNotesWql)}`}
                className="text-xs font-medium text-primary hover:underline"
              >
                Open in Notes →
              </Link>
            )}
          </div>
          {taggedNotes.length > 0 ? (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {taggedNotes.map((note) => {
                const entry = toEntry(note);
                const href = entryOpenHref(entry) || noteLinkPath(note.id);
                const badge =
                  entry.kind === 'dashboard'
                    ? 'Dashboard'
                    : entry.sourceNotebook === 'guides'
                      ? 'Guide'
                      : entry.kind === 'effort'
                        ? 'Effort'
                        : entry.kind === 'equipment'
                          ? 'Equipment'
                          : 'Note';
                return (
                  <li key={note.id}>
                    <Link
                      to={href}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-muted/40 transition-colors"
                    >
                      <span className="font-medium text-foreground truncate">{note.title || note.id}</span>
                      <span className="shrink-0 rounded-full border border-border bg-muted/40 px-2 py-0.5 font-mono text-xs uppercase tracking-wider text-muted-foreground">
                        {badge}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground rounded-xl border border-border bg-card px-4 py-3">
              No notes carry #{detailTagLabel} yet.
            </p>
          )}
        </section>
      )}

      {!hasLoaded || (requestedTag && !selected && taggedNotes.length === 0 && isSettling) ? (
        <p role="status" data-testid={TEST_IDS.TAG_LOADING_SETTLING} className="text-xs text-muted-foreground">
          Loading tag details…
        </p>
      ) : null}
      {hasLoaded && requestedTag && !selected && taggedNotes.length === 0 && !isSettling && (
        <section
          data-testid={TEST_IDS.TAG_NOT_FOUND}
          className="rounded-xl border border-border bg-card p-5 space-y-3"
        >
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">Tag &ldquo;#{requestedTag}&rdquo; not found</h2>
            <p className="text-xs text-muted-foreground">
              This tag is not defined in the catalogue yet. Create it to define its contributions and property note.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={creating}
              data-testid={TEST_IDS.TAG_NOT_FOUND_CREATE_BTN}
              onClick={() => {
                const inferredKind =
                  activeCategory && activeCategory !== 'general' && activeCategory !== 'tag'
                    ? activeCategory
                    : '';
                void create(requestedTag, inferredKind);
              }}
            >
              <Plus className="size-3.5 mr-1" /> Create #{requestedTag}
            </Button>
            <Link className="text-xs text-primary hover:underline px-2 py-1" to={ROUTE_PATTERNS.tags}>
              Back to tag catalogue
            </Link>
          </div>
        </section>
      )}
      {hasLoaded && !requestedTag && !selected && !activeCategory && tags.length > 0 && (
        <p className="text-xs text-muted-foreground italic">
          No tag is selected — open one from the <Link className="text-primary hover:underline" to={ROUTE_PATTERNS.tags}>tag catalogue</Link>.
        </p>
      )}
      {!selected && !requestedTag && activeCategory && (
        <section id="tags-category" className="space-y-4" data-testid="tag-category-property-note">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">
              Category: {activeTagType?.label ?? activeCategory}
            </h2>
            {activeIsEditable && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-11 lg:min-h-8 h-11 lg:h-8 text-xs"
                onClick={() => void saveCategory()}
              >
                Save Category Note
              </Button>
            )}
          </div>
          {scopedLayers.layers.length > 0 && (
            <PropertyLayerStrip
              kind="tag-type"
              slug={activeCategory}
              layers={scopedLayers.layers}
              winningScope={scopedLayers.winningScope}
              shadowedScopes={scopedLayers.shadowedScopes}
              inspectedScope={scopedLayers.inspectedScope}
              scopedNotebookId={scopedNotebookId}
              rulePrecedence={scopedLayers.rulePrecedence}
              busy={scopedLayers.saving}
              onSelectScope={(scope) => {
                if (scope !== 'notebook/defaults' && scope !== GLOBAL_OVERRIDE_SCOPE && !scope.startsWith('feed:')) {
                  void navigate(`${tagCategoryPath(activeCategory)}?notebook=${encodeURIComponent(scope)}`);
                } else if (scopedNotebookId) {
                  scopedLayers.selectScope(scope);
                  void navigate(tagCategoryPath(activeCategory));
                } else {
                  scopedLayers.selectScope(scope);
                }
              }}
              onOverrideGlobally={() => {
                void scopedLayers.saveOverride(
                  GLOBAL_OVERRIDE_SCOPE,
                  activePropertyDoc,
                  activeTagType?.label ?? activeCategory,
                ).then(() => {
                  toast({
                    title: 'Global Override created',
                    description: `Category "${activeCategory}" now uses your personal rules across all notebooks.`,
                  });
                  if (scopedNotebookId) {
                    void navigate(tagCategoryPath(activeCategory));
                  }
                });
              }}
              onOpenOverrideSheet={() => setOverrideSheetOpen(true)}
              onToggleRulePrecedence={(nextMode) => void scopedLayers.toggleRulePrecedence(nextMode)}
              onRevertOverride={(scope) => {
                void scopedLayers.removeOverride(scope).then(() => {
                  toast({ title: 'Override removed', description: `Reverted category "${activeCategory}".` });
                  if (scopedNotebookId === scope) {
                    void navigate(tagCategoryPath(activeCategory), { replace: true });
                  }
                });
              }}
            />
          )}
          {categoryChildren.length > 0 && (
            <div className="p-4 rounded-xl border border-border bg-card space-y-2" data-testid="tag-category-children">
              <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Tags in {activeCategory} ({categoryChildren.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {categoryChildren.map(child => (
                  <Link
                    key={child.id}
                    to={tagPath(child.type || activeCategory, child.label)}
                    className="inline-flex min-h-11 lg:min-h-8 items-center rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs font-mono text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    #{child.label}
                  </Link>
                ))}
              </div>
            </div>
          )}
          {activePropertyDoc && (
            <div className="rounded-xl border border-border bg-card p-4">
              <NoteEditor
                noteId={`t/${activeCategory}`}
                value={activePropertyDoc}
                onChange={handlePropertyDocChange}
                readonly={!activeIsEditable}
                mode={activeIsEditable ? 'edit' : 'data'}
                onPeekEntity={openPeek}
                onClosePeek={closePeek}
              />
            </div>
          )}
        </section>
      )}

      {selected && (
        <section id="tags-editor" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">Edit {selected.label}</h2>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setOverrideSheetOpen(true)}
              className="min-h-11 lg:min-h-8 h-11 lg:h-8 text-xs"
            >
              Override Scope…
            </Button>
          </div>
          {scopedLayers.layers.length > 0 && (
            <PropertyLayerStrip
              kind="tag"
              slug={selected.label}
              layers={scopedLayers.layers}
              winningScope={scopedLayers.winningScope}
              shadowedScopes={scopedLayers.shadowedScopes}
              inspectedScope={scopedLayers.inspectedScope}
              scopedNotebookId={scopedNotebookId}
              rulePrecedence={scopedLayers.rulePrecedence}
              busy={scopedLayers.saving}
              onSelectScope={(scope) => {
                const cat = kind || activeCategory || selected.type || 'tag';
                if (scope !== 'notebook/defaults' && scope !== GLOBAL_OVERRIDE_SCOPE && !scope.startsWith('feed:')) {
                  void navigate(`${tagPath(cat, selected.label)}?notebook=${encodeURIComponent(scope)}`);
                } else if (scopedNotebookId) {
                  scopedLayers.selectScope(scope);
                  void navigate(tagPath(cat, selected.label));
                } else {
                  scopedLayers.selectScope(scope);
                }
              }}
              onOverrideGlobally={() => {
                void scopedLayers.saveOverride(GLOBAL_OVERRIDE_SCOPE, activePropertyDoc, selected.label).then(() => {
                  toast({
                    title: 'Global Override created',
                    description: `#${selected.label} now uses your personal rules across all notebooks.`,
                  });
                  if (scopedNotebookId) {
                    const cat = kind || activeCategory || selected.type || 'tag';
                    void navigate(tagPath(cat, selected.label));
                  }
                });
              }}
              onOpenOverrideSheet={() => setOverrideSheetOpen(true)}
              onToggleRulePrecedence={(nextMode) => void scopedLayers.toggleRulePrecedence(nextMode)}
              onRevertOverride={(scope) => {
                if (scope === GLOBAL_OVERRIDE_SCOPE && isBuiltinSelected) {
                  setConfirmDeleteOpen(true);
                } else {
                  void scopedLayers.removeOverride(scope).then(() => {
                    toast({ title: 'Override removed', description: `Reverted "#${selected.label}".` });
                    if (scopedNotebookId === scope) {
                      const cat = kind || activeCategory || selected.type || 'tag';
                      void navigate(tagPath(cat, selected.label), { replace: true });
                    }
                  });
                }
              }}
            />
          )}
          <div className="p-4 sm:p-5 rounded-xl border border-border bg-card space-y-4">
            <p className="text-xs text-muted-foreground">
              {scopedNotebookId
                ? `Notebook override (${notebookSlugFromId(scopedNotebookId)})`
                : inspectingGlobalLayer && isBuiltinSelected
                  ? 'Global Override (personal rules across all notebooks)'
                  : inspectingFeedLayer
                    ? 'Subscribed Feed rule (read-only)'
                    : selected.createdAt > 0
                      ? `Created ${new Date(selected.createdAt).toLocaleDateString()}`
                      : 'Built-in'}
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-full sm:flex-1 min-w-0">
                <label htmlFor="tag-edit-name" className="block text-xs font-medium text-muted-foreground mb-1">Name</label>
                <Input
                  id="tag-edit-name"
                  disabled={!activeIsEditable}
                  className="w-full min-h-11 lg:min-h-9 h-11 lg:h-9 rounded-md border border-input bg-background px-3 font-mono text-base lg:text-xs"
                  value={label}
                  onValueChange={(next) => {
                    setSaved(false);
                    setLabel(next);
                  }}
                />
              </div>
              <div className="w-full sm:w-44 min-w-0">
                <label htmlFor="tag-edit-kind" className="block text-xs font-medium text-muted-foreground mb-1">Tag Category</label>
                <select
                  id="tag-edit-kind"
                  disabled={!activeIsEditable}
                  className="w-full min-h-11 lg:min-h-9 h-11 lg:h-9 rounded-md border border-input bg-background px-2 text-base lg:text-xs outline-none focus:border-primary disabled:opacity-60"
                  value={kind}
                  onChange={(event) => {
                    setSaved(false);
                    setKind(event.target.value);
                  }}
                >
                  <option value="">—</option>
                  {kindOptions.map(name => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-medium text-muted-foreground">Contributions</h3>
                {activeIsEditable && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-11 lg:min-h-8 h-11 lg:h-8 text-xs"
                      onClick={() => {
                        setSaved(false);
                        setContributions(current => [
                          ...current,
                          { kind: 'metric', type: '', value: '' },
                        ]);
                      }}
                    >
                      <Plus className="size-3.5 mr-1" /> Metric
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-11 lg:min-h-8 h-11 lg:h-8 text-xs"
                      onClick={() => {
                        setSaved(false);
                        setContributions(current => [...current, { kind: 'tag', slug: '' }]);
                      }}
                    >
                      <Plus className="size-3.5 mr-1" /> Tag
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-11 lg:min-h-8 h-11 lg:h-8 text-xs"
                      onClick={() => {
                        setSaved(false);
                        setContributions(current => [...current, { kind: 'function', name: '' }]);
                      }}
                    >
                      <Plus className="size-3.5 mr-1" /> Function
                    </Button>
                  </div>
                )}
              </div>

              {contributions.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">
                  This tag contributes nothing yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {contributions.map((contribution, index) => (
                    <ContributionRow
                      key={index}
                      contribution={contribution}
                      disabled={!activeIsEditable}
                      tagOptions={tags
                        .filter(tag => tag.id !== selected.id)
                        .map(tag => tag.label.trim())}
                      functionOptions={functions}
                      onChange={next => updateContribution(index, next)}
                      onRemove={() => removeContribution(index)}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeIsEditable ? (
                <>
                  <Button type="button" size="sm" className="min-h-11 lg:min-h-9 h-11 lg:h-9 px-3.5 text-xs" onClick={() => void save()}>
                    Save
                  </Button>
                  {(!isBuiltinSelected || isRevertingTagOverride) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid={TEST_IDS.TAG_DELETE_BTN}
                      className="min-h-11 lg:min-h-9 h-11 lg:h-9 px-3.5 text-xs text-destructive hover:text-destructive"
                      onClick={() => setConfirmDeleteOpen(true)}
                    >
                      <Trash2 className="size-3.5 mr-1" /> {isRevertingTagOverride ? 'Revert Global Override' : 'Delete'}
                    </Button>
                  )}
                  {saved && (
                    <span className="text-xs text-muted-foreground self-center">Saved</span>
                  )}
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    size="sm"
                    className="min-h-11 lg:min-h-9 h-11 lg:h-9 px-3.5 text-xs"
                    disabled={scopedLayers.saving}
                    onClick={() => {
                      void scopedLayers.saveOverride(GLOBAL_OVERRIDE_SCOPE, activePropertyDoc, selected.label).then(() => {
                        toast({
                          title: 'Global Override created',
                          description: `#${selected.label} is now editable as a Global Override.`,
                        });
                      });
                    }}
                  >
                    Override globally
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-11 lg:min-h-9 h-11 lg:h-9 px-3.5 text-xs"
                    onClick={() => setOverrideSheetOpen(true)}
                  >
                    Override in notebook…
                  </Button>
                </>
              )}
            </div>
          </div>
          {activePropertyDoc && (
            <div className="rounded-xl border border-border bg-card p-4 space-y-2" data-testid="tag-property-note">
              <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Property Note &amp; Dashboard Widgets
              </h3>
              <NoteEditor
                noteId={`t/${kind || activeCategory || 'tag'}/${selected.label}`}
                value={activePropertyDoc}
                onChange={handlePropertyDocChange}
                readonly={!activeIsEditable}
                mode={activeIsEditable ? 'edit' : 'data'}
                showFrontmatter={false}
                onPeekEntity={openPeek}
                onClosePeek={closePeek}
              />
            </div>
          )}
        </section>
      )}
      {isTagDetailRoute && newTagFormSection}

      {layerSlug && (
        <PropertyOverrideSheet
          open={overrideSheetOpen}
          onOpenChange={setOverrideSheetOpen}
          kind={layerKind}
          slug={layerSlug}
          label={selected ? `#${selected.label}` : activeCategory}
          rawContent={activePropertyDoc}
          storageOverride={storageService.storage}
          onInspectScope={(scope) => scopedLayers.selectScope(scope)}
          onSaved={(targetNotebookId) => {
            void refreshTagSurface();
            void scopedLayers.reload();
            const targetPath = selected
              ? tagPath(kind || activeCategory || selected.type || 'tag', selected.label)
              : tagCategoryPath(activeCategory);
            if (targetNotebookId === GLOBAL_OVERRIDE_SCOPE) {
              if (scopedNotebookId) void navigate(targetPath);
            } else {
              void navigate(`${targetPath}?notebook=${encodeURIComponent(targetNotebookId)}`);
            }
          }}
          onRemoved={(targetNotebookId) => {
            void refreshTagSurface();
            void scopedLayers.reload();
            if (scopedNotebookId && scopedNotebookId === targetNotebookId) {
              const targetPath = selected
                ? tagPath(kind || activeCategory || selected.type || 'tag', selected.label)
                : tagCategoryPath(activeCategory);
              void navigate(targetPath, { replace: true });
            }
          }}
        />
      )}

      {selected && (
        <AlertDialog
          open={confirmDeleteOpen}
          onOpenChange={(open) => {
            if (!deletingTag) setConfirmDeleteOpen(open);
          }}
        >
          <AlertDialogBackdrop />
          <AlertDialogContent data-testid={TEST_IDS.TAG_DELETE_DIALOG}>
            <DialogHeader>
              <AlertDialogTitle>
                {scopedNotebookId
                  ? 'Delete scoped tag override?'
                  : isRevertingTagOverride
                    ? 'Revert Global Override?'
                    : `Delete #${selected.label}?`}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {scopedNotebookId
                  ? `Remove the ${notebookSlugFromId(scopedNotebookId)} override for "#${selected.label}"?`
                  : isRevertingTagOverride
                    ? `Remove your Global Override for "#${selected.label}" and revert to its inherited definition?`
                    : `Permanently delete tag "#${selected.label}"? Existing workout notes remain untouched.`}
              </AlertDialogDescription>
            </DialogHeader>
            <DialogFooter>
              <AlertDialogClose disabled={deletingTag} data-testid={TEST_IDS.TAG_DELETE_CANCEL}>
                Cancel
              </AlertDialogClose>
              <AlertDialogClose
                value="confirm"
                data-variant="destructive"
                disabled={deletingTag}
                action={() => handleConfirmDelete()}
                data-testid={TEST_IDS.TAG_DELETE_CONFIRM}
              >
                {deletingTag
                  ? 'Deleting…'
                  : isRevertingTagOverride
                    ? 'Revert override'
                    : 'Delete tag'}
              </AlertDialogClose>
            </DialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

/** The props a contribution row is edited with. */
interface ContributionRowProps {
  /** The contribution being edited. */
  contribution: TagContribution;
  /** Whether fields are read-only on an un-overridden built-in or feed layer. */
  disabled?: boolean;
  /** The tags this one may apply. */
  tagOptions: string[];
  /** The functions that may be carried. */
  functionOptions: FunctionOption[];
  /** Called with the edited contribution. */
  onChange: (contribution: TagContribution) => void;
  /** Called when the contribution is removed. */
  onRemove: () => void;
}

/** One contribution, edited in place. */
function ContributionRow({
  contribution,
  disabled = false,
  tagOptions,
  functionOptions,
  onChange,
  onRemove,
}: ContributionRowProps) {
  const inputClass =
    'min-h-11 lg:min-h-8 h-11 lg:h-8 max-w-full rounded-md border border-input bg-background px-2 text-base lg:text-xs outline-none focus:border-primary disabled:opacity-60';

  return (
    <div className="flex flex-wrap items-center gap-2">
      {contribution.kind === 'metric' && (
        <>
          <Input
            aria-label="Metric type"
            disabled={disabled}
            className={`${inputClass} w-28 sm:w-36 font-mono`}
            placeholder="type"
            value={contribution.type}
            onValueChange={next => onChange({ ...contribution, type: next })}
          />
          <Input
            aria-label="Metric value"
            disabled={disabled}
            className={`${inputClass} w-24 sm:w-36`}
            placeholder="value"
            value={String(contribution.value)}
            onValueChange={next => onChange({ ...contribution, value: next })}
          />
          <Input
            aria-label="Metric unit"
            disabled={disabled}
            className={`${inputClass} w-20 sm:w-24`}
            placeholder="unit"
            value={contribution.unit ?? ''}
            onValueChange={next =>
              onChange({
                ...contribution,
                ...(next ? { unit: next } : { unit: undefined }),
              })
            }
          />
        </>
      )}

      {contribution.kind === 'tag' && (
        <>
          <select
            aria-label="Applied tag"
            disabled={disabled}
            className={`${inputClass} w-full sm:w-48 font-mono`}
            value={contribution.slug}
            onChange={event => onChange({ ...contribution, slug: event.target.value })}
          >
            <option value="">choose a tag…</option>
            {tagOptions.map(name => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </>
      )}

      {contribution.kind === 'function' && (
        <>
          <select
            aria-label="Function"
            disabled={disabled}
            className={`${inputClass} w-full sm:w-56 font-mono`}
            value={contribution.name}
            onChange={event => onChange({ ...contribution, name: event.target.value })}
          >
            <option value="">choose a function…</option>
            {functionOptions.map(option => (
              <option key={option.name} value={option.name}>
                {option.name} — {option.grain}
              </option>
            ))}
          </select>
        </>
      )}

      {!disabled && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="Remove contribution"
          className="min-h-11 min-w-11 lg:min-h-8 lg:min-w-8 p-0 text-muted-foreground hover:text-destructive"
          onClick={onRemove}
        >
          <Trash2 className="size-3.5" />
        </Button>
      )}
    </div>
  );
}
