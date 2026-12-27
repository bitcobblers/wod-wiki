/**
 * usePropertyNote — Deep Property Note lifecycle module across
 * Effort (`/effort/:slug`), Equipment (`/equipment/:slug`),
 * Tag (`/t/:category/:slug`), and Tag Category (`/t/:category`).
 *
 * Owns starter-document synthesis, source-preserving clone-on-edit for
 * bundled records, atomic `commitReferenceNote` writes, and registry refresh.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import type { EditorView } from '@codemirror/view';
import {
  extractFrontmatterBlock,
  parseFrontmatterBody,
  patchFrontmatterProperty,
  toNotebookId,
  type OverridePropertyKind,
  type Tag,
  type TagTypeRecord,
} from '@bitcobblers/wod-wiki-core';
import {
  tagCategoryRecordToDocument,
  tagRecordToDocument,
} from '@bitcobblers/wod-wiki-lang';
import {
  GLOBAL_OVERRIDE_SCOPE,
  deleteScopedPropertyOverride,
  getNotebookRulePrecedence,
  resolveScopedPropertyCatalog,
  saveScopedPropertyOverride,
  setNotebookRulePrecedence,
  type CanonicalPropertyInheritanceMode,
  type PropertyLayerEntry,
} from '@bitcobblers/wod-wiki-engine';
import type { IStorage } from '@bitcobblers/wod-wiki-storage';
import { fileToDisplayName } from '@/repositories/groupings';
import { commitReferenceNote, deleteReferenceNote, type ReferenceKind } from '@/repositories/referenceNotes';
import { storageService } from '@/services/storage';
import { refreshTagIndex } from '@/services/tags/tagCatalogue';
import { toast } from '@/hooks/use-toast';
import { useColdRouteResolution } from './useColdRouteResolution';
import { useEditorSave } from './useEditorSave';

function patchPropertyCloneSource(
  kind: ReferenceKind,
  raw: string,
  sourceSlug: string,
  sourceLabel: string,
  existingId?: string,
): { raw: string; id: string; slug: string; label: string } {
  const id = existingId ?? `${kind}-user-${crypto.randomUUID()}`;
  const slug = `${sourceSlug}-custom`;
  const label = `${sourceLabel} (Custom)`;
  let next = patchFrontmatterProperty(raw, ['id'], id);
  next = patchFrontmatterProperty(next, ['slug'], slug);
  next = patchFrontmatterProperty(next, ['label'], label);
  next = patchFrontmatterProperty(next, ['registrySource'], 'user');
  if (kind === 'effort') {
    next = patchFrontmatterProperty(next, ['derivation', 'parentSlug'], sourceSlug);
  }
  return { raw: next, id, slug, label };
}

export const buildTagNoteDocument = tagRecordToDocument;
export const buildTagCategoryNoteDocument = tagCategoryRecordToDocument;

/**
 * Guarantee at least one editable Markdown line after closing YAML frontmatter
 * so CodeMirror's `frontmatterPreview` widget never traps clicks with zero `.cm-line` body rows (WW-186).
 */
export function ensureEditableBodyLine(raw: string): string {
  const block = extractFrontmatterBlock(raw);
  if (block && block.body.trim() === '') {
    return `${raw.trimEnd()}\n\n`;
  }
  return raw;
}

const createDraftKey = (kind: 'effort' | 'equipment', slug?: string) =>
  `wodwiki:create-draft:${kind}:${slug && slug.trim() ? slug.trim() : 'new'}`;

export function readCreateDraft(kind: 'effort' | 'equipment', slug?: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(createDraftKey(kind, slug)) : null;
  } catch {
    return null;
  }
}

export function writeCreateDraft(kind: 'effort' | 'equipment', slug: string | undefined, raw: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(createDraftKey(kind, slug), raw);
    }
  } catch {
    // Ignore storage quota/restriction errors
  }
}

export function clearCreateDraft(kind: 'effort' | 'equipment', slug?: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(createDraftKey(kind, slug));
    }
  } catch {
    // Ignore storage restriction errors
  }
}

interface RegistryEntityBase {
  id: string;
  slug: string;
  label: string;
  registrySource: 'bundled' | 'user' | 'synthetic-unresolved';
  ownerNoteId?: string;
  sourceId?: string;
  sourcePath?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface UseRegistryPropertyNoteAdapter<T extends RegistryEntityBase> {
  kind: 'effort' | 'equipment';
  slug: string | undefined;
  isReady: boolean;
  revision?: number;
  resolveDirect: (slug: string) => T | undefined;
  resolveByAlias: (slug: string) => T | undefined;
  toDocument: (item: T) => string;
  fromDocument: (raw: string, base?: T) => { item: T; errors: string[] };
  applyCloneFields?: (cloned: T, source: T, patched: { id: string; slug: string; label: string }) => T;
  refresh: () => Promise<void>;
}

export interface UseRegistryPropertyNoteResult<T extends RegistryEntityBase> {
  document: string;
  setDocument: (value: string) => void;
  isLoading: boolean;
  item: T | null;
  isEditable: boolean;
  notFound: boolean;
  flush: () => Promise<void>;
  onLineChange: (line: number, column: number) => void;
  onBlur: () => void;
  save: (value?: string) => Promise<T | null>;
  remove: () => Promise<void>;
  cloneForEdit: () => Promise<T | null>;
  duplicateAsNew: (newSlug: string, newLabel?: string) => Promise<T | null>;
  overrideInNotebook: (targetNotebookId: string, rawOverride?: string) => Promise<void>;
  error: string | null;
  isAliasMatch: boolean;
}

export function useRegistryPropertyNote<T extends RegistryEntityBase>(
  adapter: UseRegistryPropertyNoteAdapter<T>,
): UseRegistryPropertyNoteResult<T> {
  const {
    kind,
    slug,
    isReady,
    revision = 0,
    resolveDirect,
    resolveByAlias,
    toDocument,
    fromDocument,
    applyCloneFields,
    refresh,
  } = adapter;

  const [document, setDocumentState] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [item, setItem] = useState<T | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [isAliasMatch, setIsAliasMatch] = useState(false);
  const isEditable = item?.registrySource === 'user';
  const committedNote = useRef<{ id: string; revision: number } | null>(null);
  const loadedSlug = useRef<string | undefined>(undefined);
  // Guards against reloading the bundled source slug when `refresh()` bumps
  // `revision` after an inline auto-clone before route navigation updates `slug`.
  const autoClonedFromSlug = useRef<string | null>(null);
  // WW-035: slugs we already re-hydrated the registry for — one storage-backed
  // refresh per slug miss, never a refresh loop.
  const refreshedForSlug = useRef<string | null>(null);
  const activeErrorToastRef = useRef<(() => void) | null>(null);
  const dismissActiveErrorToast = useCallback(() => {
    activeErrorToastRef.current?.();
    activeErrorToastRef.current = null;
  }, []);
  const cancelSaveRef = useRef<() => void>(() => {});

  useEffect(() => () => {
    dismissActiveErrorToast();
  }, [dismissActiveErrorToast]);

  const { isSettling, settlementTick } = useColdRouteResolution();
  const isSettlingRef = useRef(isSettling);
  isSettlingRef.current = isSettling;

  // When cold-boot seed/feed import settles or updates arrive, re-hydrate the
  // registry once for a missing slug so deep links auto-recover without reload.
  useEffect(() => {
    if (!settlementTick || !isReady || !slug || item) return;
    void refresh().catch(() => {});
  }, [settlementTick, isReady, slug, item, refresh]);

  useEffect(() => {
    if (!isReady) {
      setIsLoading(false);
      return;
    }
    if (!slug) {
      cancelSaveRef.current();
      dismissActiveErrorToast();
      loadedSlug.current = undefined;
      autoClonedFromSlug.current = null;
      setItem(null);
      setNotFound(false);
      setIsAliasMatch(false);
      committedNote.current = null;
      setError(null);
      setIsLoading(false);
      return;
    }

    const slugChanged = loadedSlug.current !== slug;
    loadedSlug.current = slug;
    if (slugChanged) {
      cancelSaveRef.current();
      dismissActiveErrorToast();
      autoClonedFromSlug.current = null;
    } else if (autoClonedFromSlug.current === slug) {
      // Auto-clone committed `<slug>-custom`; wait for the route effect to
      // navigate to the custom slug instead of re-hydrating the bundled source.
      return;
    }
    let cancelled = false;

    if (slugChanged) {
      committedNote.current = null;
      setIsLoading(true);
      setError(null);
      setNotFound(false);
      setItem(null);
      setDocumentState('');
    }

    async function load() {
      try {
        let direct = resolveDirect(slug!);
        let resolved = direct ?? resolveByAlias(slug!);
        if (!resolved && slugChanged && refreshedForSlug.current !== slug) {
          // WW-035: the registry hydrated before an out-of-band write (create
          // dialog, agent action) landed in storage — re-hydrate once from
          // storage before declaring the slug missing.
          refreshedForSlug.current = slug;
          await refresh();
          if (cancelled) return;
          direct = resolveDirect(slug!);
          resolved = direct ?? resolveByAlias(slug!);
        }
        if (!resolved) {
          if (!cancelled) {
            if (isSettlingRef.current) {
              setNotFound(false);
              setIsLoading(true);
            } else if (slugChanged || settlementTick > 0 || committedNote.current !== null) {
              committedNote.current = null;
              setItem(null);
              setDocumentState('');
              setNotFound(true);
              setIsLoading(false);
            }
          }
          return;
        }
        const noteId = resolved.ownerNoteId ?? `${kind}/${resolved.slug}`;
        if (!slugChanged && committedNote.current?.id === noteId) {
          if (!cancelled) {
            setItem(resolved);
            setIsAliasMatch(!direct);
            setNotFound(false);
            setIsLoading(false);
          }
          return;
        }
        const note = await storageService.getNote(noteId);
        if (cancelled) return;
        setItem(resolved);
        setIsAliasMatch(!direct);
        committedNote.current = { id: noteId, revision: note?.sourceRevision ?? 0 };
        setDocumentState(ensureEditableBodyLine(note?.rawContent ?? toDocument(resolved)));
        setNotFound(false);
        setIsLoading(false);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : `Failed to load ${kind}.`);
          setIsLoading(false);
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [kind, slug, isReady, revision, settlementTick, isSettling, resolveDirect, resolveByAlias, toDocument, refresh, dismissActiveErrorToast]);

  const handleSave = useCallback(
    async (value: string): Promise<T | null> => {
      if (kind === 'effort' && !slug && !item) return null;
      dismissActiveErrorToast();

      const { item: parsed, errors } = fromDocument(value, item ?? undefined);
      if (errors.length > 0) {
        activeErrorToastRef.current = toast({
          title: 'Invalid YAML',
          description: errors.join('\n'),
          variant: 'destructive',
        }).dismiss;
        throw new Error(errors.join('\n'));
      }

      let source = value;
      const normalizedSlug = parsed.slug.trim().toLowerCase().replace(/\s+/g, '-');
      if (normalizedSlug !== parsed.slug) {
        parsed.slug = normalizedSlug;
        source = patchFrontmatterProperty(source, ['slug'], normalizedSlug);
      }
      if (parsed.label.trim() !== parsed.label) {
        parsed.label = parsed.label.trim();
        source = patchFrontmatterProperty(source, ['label'], parsed.label);
      }
      parsed.updatedAt = new Date().toISOString();

      try {
        const isOverrideOwned =
          item?.sourceId === 'notebook/custom' ||
          Boolean(item?.sourceId?.startsWith('notebook/')) ||
          Boolean(item?.ownerNoteId?.startsWith('override/'));
        if (parsed.registrySource === 'bundled' && !isOverrideOwned) {
          // Built-in Default and Subscribed Feed entries are read-only until the
          // user explicitly creates a Global Override, Notebook Override, or
          // duplicates to a new slug (no silent `-custom` auto-cloning).
          return null;
        }
        if (isOverrideOwned) {
          const targetNotebookId =
            item?.sourceId && item.sourceId.startsWith('notebook/') ? item.sourceId : GLOBAL_OVERRIDE_SCOPE;
          const savedOverride = await saveScopedPropertyOverride(storageService.storage, {
            targetNotebookId,
            kind,
            slug: parsed.slug,
            rawContent: source,
            title: parsed.label,
          });
          const savedNote = await storageService.getNote(savedOverride.ownerNoteId);
          committedNote.current = {
            id: savedOverride.ownerNoteId,
            revision: savedNote?.sourceRevision ?? 1,
          };
          parsed.ownerNoteId = savedOverride.ownerNoteId;
          parsed.sourceId = targetNotebookId;
          setItem(parsed);
          dismissActiveErrorToast();
          await refresh();
          return parsed;
        }

        const noteId = parsed.ownerNoteId ?? committedNote.current?.id ?? `${kind}/${parsed.slug}`;
        const expectedSourceRevision = committedNote.current?.id === noteId ? committedNote.current.revision : 0;
        const saved = await commitReferenceNote({
          kind,
          slug: parsed.slug,
          rawContent: source,
          title: parsed.label,
          expectedSourceRevision,
          noteId,
        });
        committedNote.current = { id: saved.id, revision: saved.sourceRevision };
        setItem(parsed);
        dismissActiveErrorToast();
        await refresh();
        return parsed;
      } catch (err) {
        activeErrorToastRef.current = toast({
          title: 'Save failed',
          description: err instanceof Error ? err.message : `Failed to save ${kind}.`,
          variant: 'destructive',
        }).dismiss;
        throw err;
      }
    },
    [kind, slug, item, fromDocument, refresh, dismissActiveErrorToast],
  );

  const { onChange, onLineChange, onBlur, flush, cancel } = useEditorSave({
    onSave: async (value) => {
      await handleSave(value);
    },
  });
  cancelSaveRef.current = cancel;
  const setDocument = useCallback(
    (value: string) => {
      setDocumentState(value);
      onChange(value);
    },
    [onChange],
  );

  const save = useCallback((value?: string) => handleSave(value ?? document), [handleSave, document]);

  const remove = useCallback(async () => {
    const target = kind === 'effort' ? (item?.slug ?? slug) : item?.slug;
    if (!target) return;
    cancel();
    dismissActiveErrorToast();
    try {
      const stored =
        kind === 'effort'
          ? await storageService.getEffort(target)
          : await storageService.getEquipment(target);
      if (stored?.registrySource === 'bundled') {
        await deleteScopedPropertyOverride(storageService.storage, {
          targetNotebookId: 'notebook/custom',
          kind,
          slug: target,
        });
      } else {
        await deleteReferenceNote(kind, target);
      }
      committedNote.current = null;
      setItem(null);
      await refresh();
    } catch (err) {
      activeErrorToastRef.current = toast({
        title: 'Delete failed',
        description: err instanceof Error ? err.message : `Failed to delete ${kind}.`,
        variant: 'destructive',
      }).dismiss;
      throw err;
    }
  }, [kind, item, slug, cancel, dismissActiveErrorToast, refresh]);

  const cloneForEdit = useCallback(async (): Promise<T | null> => {
    if (!item || item.registrySource !== 'bundled') return null;
    const source = document || toDocument(item);
    const patched = patchPropertyCloneSource(kind, source, item.slug, item.label);
    const now = new Date().toISOString();
    let cloned: T = {
      ...item,
      id: patched.id,
      slug: patched.slug,
      label: patched.label,
      registrySource: 'user',
      ownerNoteId: `${kind}/${patched.slug}`,
      sourceId: kind === 'effort' ? 'efforts' : 'equipment',
      sourcePath: `${kind}/${patched.slug}`,
      createdAt: now,
      updatedAt: now,
    };
    if (applyCloneFields) {
      cloned = applyCloneFields(cloned, item, patched);
    }
    try {
      await commitReferenceNote({
        kind,
        slug: patched.slug,
        rawContent: patched.raw,
        title: patched.label,
        expectedSourceRevision: 0,
      });
      await refresh();
    } catch (err) {
      toast({
        title: 'Clone not saved',
        description: err instanceof Error ? err.message : 'Failed to save the cloned copy.',
        variant: 'destructive',
      });
      throw err;
    }
    return cloned;
  }, [kind, item, document, toDocument, applyCloneFields, refresh]);

  const overrideInNotebook = useCallback(
    async (targetNotebookId: string, rawOverride?: string): Promise<void> => {
      if (!item) return;
      const source = rawOverride ?? (document || toDocument(item));
      try {
        const saved = await saveScopedPropertyOverride(storageService.storage, {
          targetNotebookId,
          kind,
          slug: item.slug,
          rawContent: source,
          title: item.label,
        });
        committedNote.current = { id: saved.ownerNoteId, revision: 1 };
        await refresh();
      } catch (err) {
        toast({
          title: 'Override failed',
          description: err instanceof Error ? err.message : `Failed to override ${kind}.`,
          variant: 'destructive',
        });
        throw err;
      }
    },
    [kind, item, document, toDocument, refresh],
  );

  const duplicateAsNew = useCallback(
    async (newSlug: string, newLabel?: string): Promise<T | null> => {
      if (!item) return null;
      const cleanSlug = newSlug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '');
      if (!cleanSlug) {
        throw new Error('Enter a valid slug for the duplicated definition.');
      }
      const cleanLabel = newLabel?.trim() || `${item.label} (Copy)`;
      const source = document || toDocument(item);
      const id = `${kind}-user-${crypto.randomUUID()}`;
      let raw = patchFrontmatterProperty(source, ['id'], id);
      raw = patchFrontmatterProperty(raw, ['slug'], cleanSlug);
      raw = patchFrontmatterProperty(raw, ['label'], cleanLabel);
      raw = patchFrontmatterProperty(raw, ['registrySource'], 'user');
      if (kind === 'effort') {
        raw = patchFrontmatterProperty(raw, ['derivation', 'parentSlug'], item.slug);
      }
      const now = new Date().toISOString();
      let duplicated: T = {
        ...item,
        id,
        slug: cleanSlug,
        label: cleanLabel,
        registrySource: 'user',
        ownerNoteId: `${kind}/${cleanSlug}`,
        sourceId: kind === 'effort' ? 'efforts' : 'equipment',
        sourcePath: `${kind}/${cleanSlug}`,
        createdAt: now,
        updatedAt: now,
      };
      if (applyCloneFields) {
        duplicated = applyCloneFields(duplicated, item, { id, slug: cleanSlug, label: cleanLabel });
      }
      await commitReferenceNote({
        kind,
        slug: cleanSlug,
        rawContent: raw,
        title: cleanLabel,
        expectedSourceRevision: 0,
      });
      await refresh();
      return duplicated;
    },
    [kind, item, document, toDocument, applyCloneFields, refresh],
  );

  return {
    document,
    setDocument,
    isLoading,
    item,
    isEditable,
    notFound,
    flush,
    onLineChange,
    onBlur,
    save,
    remove,
    cloneForEdit,
    duplicateAsNew,
    overrideInNotebook,
    error,
    isAliasMatch,
  };
}

interface UseScopedPropertyLayersInput {
  kind: OverridePropertyKind;
  slug: string | undefined;
  scopedNotebookId?: string | null;
  fallbackRawContent?: string;
  /** When false, a synthesized fallback layer stays editable (user-owned notes). Defaults to true. */
  fallbackReadOnly?: boolean;
  storageOverride?: IStorage;
  onMutated?: () => Promise<void> | void;
}

interface UseScopedPropertyLayersResult {
  layers: PropertyLayerEntry[];
  winningScope: string | undefined;
  shadowedScopes: string[];
  inspectedScope: string | undefined;
  activeLayer: PropertyLayerEntry | undefined;
  rawContent: string;
  setRawContent: (next: string) => void;
  isReadOnly: boolean;
  rulePrecedence: CanonicalPropertyInheritanceMode;
  isLoading: boolean;
  saving: boolean;
  error: string | null;
  selectScope: (scope: string) => void;
  saveOverride: (targetScope: string, nextRaw?: string, title?: string) => Promise<void>;
  removeOverride: (targetScope: string) => Promise<void>;
  toggleRulePrecedence: (mode: CanonicalPropertyInheritanceMode) => Promise<void>;
  reload: () => Promise<void>;
}

export function useScopedPropertyLayers({
  kind,
  slug,
  scopedNotebookId,
  fallbackRawContent = '',
  fallbackReadOnly = true,
  storageOverride,
  onMutated,
}: UseScopedPropertyLayersInput): UseScopedPropertyLayersResult {
  const activeStorage = storageOverride ?? storageService.storage;
  const [layers, setLayers] = useState<PropertyLayerEntry[]>([]);
  const [winningScope, setWinningScope] = useState<string | undefined>(undefined);
  const [shadowedScopes, setShadowedScopes] = useState<string[]>([]);
  const [rulePrecedence, setRulePrecedence] = useState<CanonicalPropertyInheritanceMode>('global-first');
  const [inspectedScope, setInspectedScope] = useState<string | undefined>(undefined);
  const [rawContent, setRawContent] = useState<string>(fallbackRawContent);
  const [isLoading, setIsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preferredScopeRef = useRef<string | undefined>(undefined);

  const normalizedNbId = scopedNotebookId ? toNotebookId(scopedNotebookId) : undefined;
  const cleanSlug = slug?.trim().toLowerCase();

  const load = useCallback(async () => {
    if (!cleanSlug) {
      setLayers([]);
      setWinningScope(undefined);
      setShadowedScopes([]);
      setInspectedScope(undefined);
      setRawContent(fallbackRawContent);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const mode = await getNotebookRulePrecedence(activeStorage, normalizedNbId);
      const resolved = await resolveScopedPropertyCatalog(activeStorage, {
        ...(normalizedNbId ? { notebookId: normalizedNbId } : {}),
        mode,
      });
      const key = `${kind}:${cleanSlug}`;
      let foundLayers = resolved.layersByKey.get(key) ?? [];
      let win = resolved.originByKey.get(key);
      const shadowed = resolved.shadowedByKey.get(key) ?? [];

      if (foundLayers.length === 0 && fallbackRawContent) {
        const fallbackScope = fallbackReadOnly ? 'notebook/defaults' : GLOBAL_OVERRIDE_SCOPE;
        foundLayers = [
          {
            tier: fallbackReadOnly ? 'default' : 'global',
            scope: fallbackScope,
            kind,
            slug: cleanSlug,
            label: cleanSlug,
            ownerNoteId: '',
            rawContent: fallbackRawContent,
            readOnly: fallbackReadOnly,
            active: true,
          },
        ];
        win = fallbackScope;
      }

      setRulePrecedence(mode);
      setLayers(foundLayers);
      setWinningScope(win);
      setShadowedScopes(shadowed);

      const candidateScope =
        preferredScopeRef.current && foundLayers.some((l) => l.scope === preferredScopeRef.current)
          ? preferredScopeRef.current
          : normalizedNbId && foundLayers.some((l) => l.scope === normalizedNbId)
            ? normalizedNbId
            : win ?? foundLayers[foundLayers.length - 1]?.scope;

      setInspectedScope(candidateScope);
      const chosen = foundLayers.find((l) => l.scope === candidateScope);
      setRawContent(chosen?.rawContent ?? fallbackRawContent);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load property layers.');
    } finally {
      setIsLoading(false);
    }
  }, [activeStorage, cleanSlug, fallbackRawContent, fallbackReadOnly, kind, normalizedNbId]);

  useEffect(() => {
    preferredScopeRef.current = normalizedNbId;
  }, [normalizedNbId, cleanSlug]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectScope = useCallback(
    (scope: string) => {
      preferredScopeRef.current = scope;
      setInspectedScope(scope);
      const found = layers.find((l) => l.scope === scope);
      if (found) {
        setRawContent(found.rawContent);
      }
    },
    [layers],
  );

  const saveOverride = useCallback(
    async (targetScope: string, nextRaw?: string, title?: string) => {
      if (!cleanSlug || saving) return;
      setSaving(true);
      setError(null);
      try {
        const contentToSave = nextRaw ?? rawContent;
        const saved = await saveScopedPropertyOverride(activeStorage, {
          targetNotebookId: targetScope,
          kind,
          slug: cleanSlug,
          rawContent: contentToSave,
          ...(title ? { title } : {}),
        });
        preferredScopeRef.current = saved.notebookId;
        await onMutated?.();
        await load();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save override.';
        setError(msg);
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [activeStorage, cleanSlug, kind, load, onMutated, rawContent, saving],
  );

  const removeOverride = useCallback(
    async (targetScope: string) => {
      if (!cleanSlug || saving) return;
      setSaving(true);
      setError(null);
      try {
        await deleteScopedPropertyOverride(activeStorage, {
          targetNotebookId: targetScope,
          kind,
          slug: cleanSlug,
        });
        if (preferredScopeRef.current === targetScope) {
          preferredScopeRef.current = undefined;
        }
        await onMutated?.();
        await load();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to remove override.';
        setError(msg);
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [activeStorage, cleanSlug, kind, load, onMutated, saving],
  );

  const toggleRulePrecedence = useCallback(
    async (mode: CanonicalPropertyInheritanceMode) => {
      if (!normalizedNbId) return;
      setSaving(true);
      setError(null);
      try {
        await setNotebookRulePrecedence(activeStorage, normalizedNbId, mode);
        await onMutated?.();
        await load();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to update rule precedence.');
      } finally {
        setSaving(false);
      }
    },
    [activeStorage, load, normalizedNbId, onMutated],
  );

  const activeLayer = layers.find((l) => l.scope === inspectedScope);
  const isReadOnly = activeLayer ? activeLayer.readOnly : inspectedScope === 'notebook/defaults';

  return useMemo(
    () => ({
      layers,
      winningScope,
      shadowedScopes,
      inspectedScope,
      activeLayer,
      rawContent,
      setRawContent,
      isReadOnly,
      rulePrecedence,
      isLoading,
      saving,
      error,
      selectScope,
      saveOverride,
      removeOverride,
      toggleRulePrecedence,
      reload: load,
    }),
    [
      layers,
      winningScope,
      shadowedScopes,
      inspectedScope,
      activeLayer,
      rawContent,
      isReadOnly,
      rulePrecedence,
      isLoading,
      saving,
      error,
      selectScope,
      saveOverride,
      removeOverride,
      toggleRulePrecedence,
      load,
    ],
  );
}

export interface UsePropertyNoteResult {
  document: string;
  setDocument: (value: string) => void;
  sourceRevision: number;
  isLoading: boolean;
  save: (nextDoc?: string) => Promise<{ id: string; sourceRevision: number }>;
}

export function usePropertyNote(
  category: string | undefined,
  tagSlug?: string,
  activeTag?: Tag | null,
  activeTagType?: TagTypeRecord | null,
): UsePropertyNoteResult {
  const [document, setDocument] = useState('');
  const [sourceRevision, setSourceRevision] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  const normalizedCategory = (category ?? 'tag').trim() || 'tag';
  const noteId = tagSlug
    ? `t/${normalizedCategory}/${tagSlug}`
    : `t/${normalizedCategory}`;

  useEffect(() => {
    let cancelled = false;
    async function loadNote() {
      if (!category && !tagSlug) {
        setDocument('');
        setSourceRevision(0);
        return;
      }
      setIsLoading(true);
      try {
        const stored = await storageService.getNote(noteId);
        if (cancelled) return;
        if (stored) {
          setDocument(stored.rawContent);
          setSourceRevision(stored.sourceRevision);
        } else if (tagSlug && activeTag) {
          setDocument(buildTagNoteDocument(activeTag, normalizedCategory));
          setSourceRevision(0);
        } else if (!tagSlug && category) {
          setDocument(buildTagCategoryNoteDocument(normalizedCategory, activeTagType ?? undefined));
          setSourceRevision(0);
        } else {
          setDocument('');
          setSourceRevision(0);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void loadNote();
    return () => {
      cancelled = true;
    };
  }, [noteId, category, tagSlug, activeTag, activeTagType, normalizedCategory]);

  const save = useCallback(
    async (nextDoc?: string) => {
      const content = nextDoc ?? document;
      if (tagSlug) {
        const res = await commitReferenceNote({
          kind: 'tag',
          slug: tagSlug,
          category: normalizedCategory,
          title: activeTag?.label ?? tagSlug,
          rawContent: content,
          expectedSourceRevision: sourceRevision,
          noteId,
        });
        await refreshTagIndex();
        setSourceRevision(res.sourceRevision);
        return res;
      }
      const res = await commitReferenceNote({
        kind: 'tag-type',
        slug: normalizedCategory,
        title: activeTagType?.label ?? normalizedCategory,
        rawContent: content,
        expectedSourceRevision: sourceRevision,
        noteId,
      });
      await refreshTagIndex();
      setSourceRevision(res.sourceRevision);
      return res;
    },
    [document, tagSlug, normalizedCategory, activeTag, activeTagType, sourceRevision, noteId],
  );

  return {
    document,
    setDocument,
    sourceRevision,
    isLoading,
    save,
  };
}

// ── Shared Create-Draft & Layer-Action Controllers ───────────────────────────

const FRONTMATTER_OPEN_RE = /^\uFEFF?\s*---[ \t]*(?:\r?\n|$)/;
const UNDELIMITED_YAML_KEY_RE = /^(?:id|slug|label|aliases|discipline|category|baseAttributes|registrySource|sourceId|metrics\.[a-z0-9_]+)\s*:/i;
const VALID_SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export interface PropertyCreateTitleSeed {
  slug: string;
  label: string;
  body: string;
}

function toPropertySlug(rawTitle: string): string {
  return rawTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractFirstHeadingOrLine(text: string): string {
  const firstLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  return firstLine ? firstLine.replace(/^#+\s*/, '').trim() : '';
}

/**
 * Normalize a create-mode draft before YAML parsing (WW-323, WW-336).
 *
 * - Explicit canonical property frontmatter (starts with `---` and declares
 *   `slug` or `label`), unclosed `---` blocks, and undelimited YAML key lines
 *   (`slug: ...`, `id: ...`, `label: ...`) are returned verbatim so explicit
 *   schema validation stays authoritative.
 * - Informal/partial YAML frontmatter (e.g. `title:` without canonical
 *   `slug`/`label`) and plain-text / title-only drafts synthesize canonical
 *   frontmatter in a single pass so creation succeeds on the first attempt.
 */
export function preparePropertyCreateDocument(
  rawContent: string,
  buildDocumentFromTitle: (seed: PropertyCreateTitleSeed) => string,
): string {
  const cleaned = rawContent.replace(/^\uFEFF/, '');

  if (FRONTMATTER_OPEN_RE.test(cleaned)) {
    const block = extractFrontmatterBlock(cleaned);
    if (!block) return rawContent;
    const meta = parseFrontmatterBody(block.yaml);
    const hasExplicitSlug = typeof meta['slug'] === 'string' && meta['slug'].trim().length > 0;
    const hasExplicitLabel = typeof meta['label'] === 'string' && meta['label'].trim().length > 0;
    if (hasExplicitSlug || hasExplicitLabel) return rawContent;

    const rawTitle =
      (typeof meta['title'] === 'string' && meta['title'].trim()) ||
      (typeof meta['name'] === 'string' && meta['name'].trim()) ||
      extractFirstHeadingOrLine(block.body);
    const derivedSlug = rawTitle ? toPropertySlug(rawTitle) : '';
    if (!rawTitle || !derivedSlug) return rawContent;

    return buildDocumentFromTitle({
      slug: derivedSlug,
      label: rawTitle,
      body: block.body.replace(/^[\r\n]+/, '').trimEnd(),
    });
  }

  const lines = cleaned.split(/\r?\n/);
  const firstNonEmptyIdx = lines.findIndex((line) => line.trim().length > 0);
  if (firstNonEmptyIdx === -1) return rawContent;

  const firstLine = lines[firstNonEmptyIdx]!.trim();
  if (UNDELIMITED_YAML_KEY_RE.test(firstLine)) return rawContent;

  const rawTitle = firstLine.replace(/^#+\s*/, '').trim();
  const derivedSlug = toPropertySlug(rawTitle);
  if (!derivedSlug) return rawContent;

  const body = lines.slice(firstNonEmptyIdx + 1).join('\n').replace(/^\n+/, '').trimEnd();
  return buildDocumentFromTitle({
    slug: derivedSlug,
    label: rawTitle,
    body,
  });
}

export interface UsePropertyCreateDraftInput {
  kind: 'effort' | 'equipment';
  isCreateMode: boolean;
  slug: string | undefined;
  buildBlankDocument: (targetSlug: string | undefined) => string;
  buildDocumentFromTitle: (seed: PropertyCreateTitleSeed) => string;
  parseDocument: (raw: string) => { slug: string; label: string; errors: string[] };
  detailPath: (slug: string) => string;
  cancelPath: string;
  refresh: () => Promise<void>;
  navigate: (to: string, options?: { replace?: boolean }) => void | Promise<void>;
}

export interface UsePropertyCreateDraftResult {
  createDocument: string;
  createEditorViewRef: MutableRefObject<EditorView | null>;
  isCreateDirty: boolean;
  handleCreateDocumentChange: (next: string) => void;
  handleCreateSubmit: () => Promise<void>;
  handleCreateCancel: () => void;
}

export function usePropertyCreateDraft({
  kind,
  isCreateMode,
  slug,
  buildBlankDocument,
  buildDocumentFromTitle,
  parseDocument,
  detailPath,
  cancelPath,
  refresh,
  navigate,
}: UsePropertyCreateDraftInput): UsePropertyCreateDraftResult {
  const initialCreateDocRef = useRef(buildBlankDocument(slug));
  const [createDocument, setCreateDocument] = useState(
    () => readCreateDraft(kind, slug) ?? initialCreateDocRef.current,
  );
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
      const fresh = buildBlankDocument(slug);
      initialCreateDocRef.current = fresh;
      const restored = readCreateDraft(kind, slug) ?? fresh;
      createDocumentRef.current = restored;
      setCreateDocument(restored);
    }
  }, [isCreateMode, kind, slug, buildBlankDocument, dismissCreateErrorToast]);

  const isCreateDirty = isCreateMode && createDocument !== initialCreateDocRef.current;
  useEffect(() => {
    if (!isCreateDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isCreateDirty]);

  const handleCreateDocumentChange = useCallback(
    (next: string) => {
      createDocumentRef.current = next;
      setCreateDocument(next);
      writeCreateDraft(kind, slug, next);
    },
    [kind, slug],
  );

  const handleCreateSubmit = useCallback(async () => {
    dismissCreateErrorToast();
    const rawDraft = createEditorViewRef.current?.state.doc.toString() ?? createDocumentRef.current;
    const activeCreateDoc = preparePropertyCreateDocument(rawDraft, buildDocumentFromTitle);
    const { slug: parsedSlug, label: parsedLabel, errors } = parseDocument(activeCreateDoc);
    if (errors.length > 0) {
      showCreateErrorToast('Invalid YAML', errors.join('\n'));
      return;
    }

    const slugValue = parsedSlug.trim();
    if (!slugValue) {
      showCreateErrorToast('Missing slug', 'A unique slug is required.');
      return;
    }
    if (!VALID_SLUG_RE.test(slugValue)) {
      showCreateErrorToast(
        'Invalid slug',
        `Slug must be lowercase and hyphenated — fix "slug: ${slugValue}" in the document.`,
      );
      return;
    }

    try {
      await commitReferenceNote({
        kind,
        slug: slugValue,
        rawContent: activeCreateDoc,
        title: parsedLabel.trim() || fileToDisplayName(slugValue),
        expectedSourceRevision: 0,
      });
      await refresh();
      dismissCreateErrorToast();
      clearCreateDraft(kind, slug);
      clearCreateDraft(kind, slugValue);
      void navigate(detailPath(slugValue), { replace: true });
    } catch (err) {
      showCreateErrorToast(
        'Save failed',
        err instanceof Error ? err.message : `Failed to save ${kind}.`,
      );
    }
  }, [
    buildDocumentFromTitle,
    detailPath,
    dismissCreateErrorToast,
    kind,
    navigate,
    parseDocument,
    refresh,
    showCreateErrorToast,
    slug,
  ]);

  const handleCreateCancel = useCallback(() => {
    dismissCreateErrorToast();
    clearCreateDraft(kind, slug);
    void navigate(cancelPath);
  }, [cancelPath, dismissCreateErrorToast, kind, navigate, slug]);

  return {
    createDocument,
    createEditorViewRef,
    isCreateDirty,
    handleCreateDocumentChange,
    handleCreateSubmit,
    handleCreateCancel,
  };
}

export interface UsePropertyLayerActionsInput {
  scopedLayers: UseScopedPropertyLayersResult;
  scopedNotebookId: string | undefined;
  entitySourceId: string | undefined;
  entityLabel: string;
  basePath: string;
  activeDocument: string;
  onRefresh: () => void | Promise<void>;
  onRequestConfirmGlobalRevert: () => void;
  navigate: (to: string, options?: { replace?: boolean }) => void | Promise<void>;
}

export interface UsePropertyLayerActionsResult {
  hasInheritedLayer: boolean;
  isRevertingGlobalOverride: boolean;
  onSelectScope: (scope: string) => void;
  onOverrideGlobally: () => void;
  onRevertOverride: (scope: string) => void;
  onSheetSaved: (targetNotebookId: string) => void;
  onSheetRemoved: (targetNotebookId: string) => void;
}

/**
 * Shared layer-strip and override-sheet controller for Property Note detail pages
 * (Effort, Equipment, Tag), replacing copy-pasted scope/revert/navigation branching.
 */
export function usePropertyLayerActions({
  scopedLayers,
  scopedNotebookId,
  entitySourceId,
  entityLabel,
  basePath,
  activeDocument,
  onRefresh,
  onRequestConfirmGlobalRevert,
  navigate,
}: UsePropertyLayerActionsInput): UsePropertyLayerActionsResult {
  const hasInheritedLayer = scopedLayers.layers.some((layer) => layer.readOnly);
  const isRevertingGlobalOverride = Boolean(
    !scopedNotebookId &&
      hasInheritedLayer &&
      (scopedLayers.inspectedScope === GLOBAL_OVERRIDE_SCOPE || entitySourceId === GLOBAL_OVERRIDE_SCOPE),
  );

  const onSelectScope = useCallback(
    (scope: string) => {
      if (scope !== 'notebook/defaults' && scope !== GLOBAL_OVERRIDE_SCOPE && !scope.startsWith('feed:')) {
        void navigate(`${basePath}?notebook=${encodeURIComponent(scope)}`);
      } else if (scopedNotebookId) {
        scopedLayers.selectScope(scope);
        void navigate(basePath);
      } else {
        scopedLayers.selectScope(scope);
      }
    },
    [basePath, navigate, scopedLayers, scopedNotebookId],
  );

  const onOverrideGlobally = useCallback(() => {
    void scopedLayers.saveOverride(GLOBAL_OVERRIDE_SCOPE, activeDocument, entityLabel).then(() => {
      toast({
        title: 'Global Override created',
        description: `"${entityLabel}" now uses your personal rules across all notebooks.`,
      });
      if (scopedNotebookId) {
        void navigate(basePath);
      }
    });
  }, [activeDocument, basePath, entityLabel, navigate, scopedLayers, scopedNotebookId]);

  const onRevertOverride = useCallback(
    (scope: string) => {
      if (scope === GLOBAL_OVERRIDE_SCOPE && hasInheritedLayer) {
        onRequestConfirmGlobalRevert();
        return;
      }
      void scopedLayers.removeOverride(scope).then(() => {
        toast({ title: 'Override removed', description: `Reverted "${entityLabel}".` });
        if (scopedNotebookId === scope) {
          void navigate(basePath, { replace: true });
        }
      });
    },
    [basePath, entityLabel, hasInheritedLayer, navigate, onRequestConfirmGlobalRevert, scopedLayers, scopedNotebookId],
  );

  const onSheetSaved = useCallback(
    (targetNotebookId: string) => {
      void onRefresh();
      void scopedLayers.reload();
      if (targetNotebookId === GLOBAL_OVERRIDE_SCOPE) {
        if (scopedNotebookId) {
          void navigate(basePath);
        }
      } else {
        void navigate(`${basePath}?notebook=${encodeURIComponent(targetNotebookId)}`);
      }
    },
    [basePath, navigate, onRefresh, scopedLayers, scopedNotebookId],
  );

  const onSheetRemoved = useCallback(
    (targetNotebookId: string) => {
      void onRefresh();
      void scopedLayers.reload();
      if (scopedNotebookId && scopedNotebookId === targetNotebookId) {
        void navigate(basePath, { replace: true });
      }
    },
    [basePath, navigate, onRefresh, scopedLayers, scopedNotebookId],
  );

  return {
    hasInheritedLayer,
    isRevertingGlobalOverride,
    onSelectScope,
    onOverrideGlobally,
    onRevertOverride,
    onSheetSaved,
    onSheetRemoved,
  };
}
