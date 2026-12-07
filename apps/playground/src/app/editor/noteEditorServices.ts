import type { Extension } from '@codemirror/state';
import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { EditorView, ViewPlugin } from '@codemirror/view';
import {
  activeCursorSection,
  attachmentUrlFacet,
  frontmatterSuggestions,
  frontmatterReferenceIndex,
  referenceIndexReload,
  type CustomCompletionSource,
  type FrontmatterReferenceProvider,
  type NestedCompletionOptions,
} from '@bitcobblers/wod-wiki-ui/extensions';
import { loadSuggestions } from '@bitcobblers/wod-wiki-ui';
import {
  addAliasToEffort,
  createReferenceIndex,
  effortToDocument,
  equipmentToDocument,
  slugifyRefLabel,
  tagToDocument,
  type IEffort,
  type IEquipment,
  type ReferenceIndex,
  type ReferenceResolutionDefaults,
} from '@bitcobblers/wod-wiki-lang';
import { parseFrontmatter } from '@bitcobblers/wod-wiki-wql';
import {
  getNotebookRulePrecedence,
  resolveScopedPropertyCatalog,
  type TagIndex,
} from '@bitcobblers/wod-wiki-engine';
import { storageService } from '@/services/storage';
import { commitReferenceNote } from '@/repositories/referenceNotes';
import { getAppEffortRegistry, hydrateAppEffortRegistry } from '@/services/effortRegistry';
import { getAppEquipmentRegistry, hydrateAppEquipmentRegistry } from '@/services/equipmentRegistry';
import type { NotebookScopeSnapshot } from '@/components/organisms/editor/wheelSources';
import { getTagIndex, refreshTagIndex, subscribeTagIndex } from '@/services/tags/tagCatalogue';
import { readSoundProfiles } from '@/services/sound/soundProfiles';
import { SEED_BROADCAST_CHANNEL } from '@/services/feed/feedSync';
import { v7 as uuidv7 } from 'uuid';
import { appWarn } from '@/lib/log';
import { IndexedDBNotePersistence, type INotePersistence } from '@/services/persistence';
import { entryOpenHref } from '../../../app/lib/entryActions';
import type { Entry } from '../../../app/lib/entryActions';
import type { PaletteDataSource, PaletteItem } from '@/components/organisms/command-palette/palette-types';

export function createFrontmatterSuggestions(): Extension {
  return frontmatterSuggestions.of(async () => {
    const [types, tags, catalog] = await Promise.all([
      storageService.getAllTagTypes(),
      storageService.getAllTags(),
      loadReferenceCatalog(),
    ]);
    // The tag record's type is the /t/:type/:tag route segment — refreshed
    // with every suggestion build, so reference links name the real type
    // (falling back to 'general' only before the first load).
    tagTypesByLabel = new Map(tags.map(tag => [tag.label, tag.type ?? 'general']));
    return {
      types: types.map((type) => type.name),
      tags,
      efforts: catalog.efforts.map((effort) => ({ slug: effort.slug, label: effort.label, aliases: effort.aliases ?? [] })),
      equipment: catalog.equipment.map((item) => ({ slug: item.slug, label: item.label, aliases: item.aliases ?? [] })),
    };
  });
}

// ── Shared reference resolver for the editor surface ─────────────────
// Sync over the hydrated app registries (refreshed by existing flows);
// rebuilt only when catalog content changes.

interface CatalogSnapshot {
  efforts: IEffort[];
  equipment: IEquipment[];
}

let providerCache: {
  index: ReferenceIndex;
  provider: FrontmatterReferenceProvider;
  signature: string;
} | null = null;

let activeEditorNotebookId: string | undefined;
let scopedCatalogCache: {
  notebookId?: string;
  referenceIndex: ReferenceIndex;
  tagIndex: TagIndex;
  efforts: IEffort[];
  equipment: IEquipment[];
  provider: FrontmatterReferenceProvider;
} | null = null;
const scopedCatalogListeners = new Set<() => void>();

export function subscribeScopedEditorCatalog(listener: () => void): () => void {
  scopedCatalogListeners.add(listener);
  return () => scopedCatalogListeners.delete(listener);
}

/**
 * Preload and cache the 4-layer scoped catalog (`notebook/defaults` -> Feed ->
 * User Notebook -> Global Overrides) for the currently open Notebook so
 * synchronous CodeMirror parsing matches `captureRun()` without async flicker.
 */
export async function preloadScopedEditorCatalog(notebookId?: string): Promise<void> {
  activeEditorNotebookId = notebookId;
  if (!notebookId) {
    if (scopedCatalogCache !== null) {
      scopedCatalogCache = null;
      for (const listener of scopedCatalogListeners) listener();
    }
    return;
  }
  try {
    const mode = await getNotebookRulePrecedence(storageService.storage, notebookId);
    const resolved = await resolveScopedPropertyCatalog(storageService.storage, {
      notebookId,
      mode,
    });
    if (activeEditorNotebookId !== notebookId) return;
    scopedCatalogCache = {
      notebookId,
      referenceIndex: resolved.referenceIndex,
      tagIndex: resolved.tagIndex,
      efforts: resolved.efforts,
      equipment: resolved.equipment,
      provider: buildProvider(resolved.referenceIndex),
    };
    for (const listener of scopedCatalogListeners) listener();
  } catch {
    // Best-effort preload; falls back to global registries + Global Overrides.
  }
}

export function getScopedTagIndex(notebookId?: string): TagIndex {
  const targetNb = notebookId ?? activeEditorNotebookId;
  if (targetNb && scopedCatalogCache?.notebookId === targetNb) {
    return scopedCatalogCache.tagIndex;
  }
  return getTagIndex();
}

/** Route href for an existing effort/equipment page via the app's entry actions. */
function referenceOpenHref(kind: 'effort' | 'equipment', slug: string, label: string): string {
  const entry: Entry = kind === 'effort'
    ? { id: slug, kind: 'effort', sourceNotebook: 'efforts', sourceNote: slug, title: label, date: null, effort: { slug, label } }
    : { id: slug, kind: 'equipment', sourceNotebook: 'equipment', sourceNote: slug, title: label, date: null };
  return entryOpenHref(entry);
}

/** Label → type cache, refreshed by every frontmatter-suggestion build. */
let tagTypesByLabel: Map<string, string> | undefined;

/** Route href for a tag — its own direct route, `/t/:type/:tag`. The type
 *  segment comes from the hydrated tag record; until the first load the
 *  link names 'general' (the editor resolves the tag by label either way). */
function tagOpenHref(slug: string, explicitType?: string): string {
  const normalized = explicitType?.trim().toLowerCase();
  const isWrapperKey =
    !normalized || normalized === 'tag' || normalized === 'tags' || normalized === 'category';
  const type = (!isWrapperKey ? normalized : undefined) ?? tagTypesByLabel?.get(slug) ?? 'general';
  return `/t/${encodeURIComponent(type)}/${encodeURIComponent(slug)}`;
}

function resolveCatalogueTag(slugOrLabel: string, tagType?: string): { slug: string; type?: string } | null {
  const trimmed = slugOrLabel.trim();
  if (!trimmed) return null;
  const tagIndex = getTagIndex();
  const def = tagIndex.resolve(trimmed) ?? tagIndex.resolve(trimmed.toLowerCase());
  if (!def || def.isCategory) return null;
  const categoryFromContributions = def.contributions.find(
    (c): c is { kind: 'tag'; slug: string } => c.kind === 'tag' && Boolean(tagIndex.resolve(c.slug)?.isCategory),
  )?.slug;
  const resolvedType = tagTypesByLabel?.get(def.slug) ?? categoryFromContributions ?? tagType;
  return { slug: def.slug, type: resolvedType };
}

function buildProvider(index: ReferenceIndex): FrontmatterReferenceProvider {
  return {
    resolve: (label, defaults) => index.resolve(label, defaults),
    resolveEffort: (slugOrAlias) => index.resolveEffort(slugOrAlias),
    resolveEquipment: (slugOrAlias) => index.resolveEquipment(slugOrAlias),
    resolveTag: resolveCatalogueTag,
    openHref: (kind, slug, tagType) =>
      kind === 'tag' ? tagOpenHref(slug, tagType) : referenceOpenHref(kind, slug, slug),
    createHref: (kind) => (kind === 'effort'
      ? '/effort/new?mode=create'
      : kind === 'equipment'
        ? '/equipment/new?mode=create'
        : '/tags'),
  };
}

function catalogSignature(snapshot: CatalogSnapshot): string {
  return JSON.stringify([
    snapshot.efforts.map((effort) => [effort.slug, effort.label, effort.aliases ?? [], effort.equipment ?? []]),
    snapshot.equipment.map((item) => [item.slug, item.label, item.aliases ?? []]),
  ]);
}

/**
 * Synchronous accessor for the shared resolver provider. Reads the hydrated
 * registry singletons; returns null until hydration completes (no chips, no
 * diagnostics — never a wrong "unknown").
 */
export function getFrontmatterReferenceProvider(notebookId?: string): FrontmatterReferenceProvider | null {
  const targetNb = notebookId ?? activeEditorNotebookId;
  if (targetNb && scopedCatalogCache?.notebookId === targetNb) {
    return scopedCatalogCache.provider;
  }
  const effortRegistry = getAppEffortRegistry();
  const equipmentRegistry = getAppEquipmentRegistry();
  // Null until BOTH registries hydrate — never diagnose against a half-loaded catalog.
  if (!effortRegistry.isInitialized() || !equipmentRegistry.isInitialized()) return null;
  const snapshot: CatalogSnapshot = {
    efforts: [...effortRegistry.list()],
    equipment: [...equipmentRegistry.list()],
  };
  const signature = catalogSignature(snapshot);
  if (!providerCache || providerCache.signature !== signature) {
    const index = createReferenceIndex(snapshot);
    providerCache = { index, provider: buildProvider(index), signature };
  }
  return providerCache.provider;
}

/**
 * The same shared ReferenceIndex the provider wraps, for hosts that take
 * the raw index (e.g. `createParser({ references })`). Null until both
 * registries hydrate.
 */
export function getSharedReferenceIndex(notebookId?: string): ReferenceIndex | null {
  const targetNb = notebookId ?? activeEditorNotebookId;
  if (targetNb && scopedCatalogCache?.notebookId === targetNb) {
    return scopedCatalogCache.referenceIndex;
  }
  getFrontmatterReferenceProvider(targetNb);
  return providerCache?.index ?? null;
}

/**
 * Extension wiring the shared reference resolver into the editor facets,
 * plus a reload listener: a seed-import broadcast forces the frontmatter
 * preview to rebuild against the refreshed catalog.
 */
export function createFrontmatterReferenceProvider(): Extension {
  const reloadListener = ViewPlugin.fromClass(
    class {
      private readonly channel: BroadcastChannel | null = null;
      private readonly unsubscribeTags: () => void;
      private readonly unsubscribeScoped: () => void;
      private readonly onReload = () => {
        this.view.dispatch({ effects: referenceIndexReload.of(null) });
      };
      constructor(private readonly view: EditorView) {
        if (typeof BroadcastChannel !== 'undefined') {
          this.channel = new BroadcastChannel(SEED_BROADCAST_CHANNEL);
          this.channel.onmessage = this.onReload;
        }
        this.unsubscribeTags = subscribeTagIndex(this.onReload);
        this.unsubscribeScoped = subscribeScopedEditorCatalog(this.onReload);
      }
      destroy() {
        this.channel?.close();
        this.unsubscribeTags();
        this.unsubscribeScoped();
      }
    },
  );
  return [frontmatterReferenceIndex.of(() => getFrontmatterReferenceProvider()), reloadListener];
}

/** Catalog rows for palette pickers and completions (registry-backed). */
export async function loadReferenceCatalog(): Promise<CatalogSnapshot> {
  const effortRegistry = getAppEffortRegistry();
  return {
    efforts: [...effortRegistry.list()],
    equipment: [...getAppEquipmentRegistry().list()],
  };
}
export interface NoteCompletionSources {
  loadCatalog?: () => Promise<{
    efforts: readonly {
      slug: string;
      label: string;
      aliases?: readonly string[];
      baseAttributes?: { discipline?: string };
      equipment?: readonly string[];
      sourcePath?: string;
    }[];
    equipment: readonly { slug: string; label: string; aliases?: readonly string[] }[];
  }>;
  loadTags?: () => Promise<readonly string[]> | readonly string[];
  loadSounds?: () => Promise<readonly { id: string; name: string }[]> | readonly { id: string; name: string }[];
  loadWqlSuggestions?: (key: string) => Promise<readonly { value: string; label?: string }[]>;
  getNotebookScope?: () => NotebookScopeSnapshot;
  onCreateEffort?: (raw: string) => void | Promise<void>;
  onCreateTag?: (slug: string) => void | Promise<void>;
}

function collectScopeKeywords(scope: NotebookScopeSnapshot | undefined): Set<string> {
  const words = new Set<string>();
  if (!scope) return words;
  const add = (raw?: string) => {
    if (!raw) return;
    const cleaned = raw.trim().toLowerCase();
    if (!cleaned) return;
    words.add(cleaned);
    for (const part of cleaned.split(/[\s/_-]+/)) {
      if (part.length >= 3) words.add(part);
    }
  };
  add(scope.notebookSlug);
  for (const tag of scope.tags) add(tag);
  add(scope.defaultEffort);
  for (const eq of scope.defaultEquipment) add(eq);
  return words;
}

function scoreCatalogEffort(
  effort: {
    slug: string;
    baseAttributes?: { discipline?: string };
    equipment?: readonly string[];
    sourcePath?: string;
  },
  scope: NotebookScopeSnapshot | undefined,
  keywords: Set<string>,
): number {
  if (!scope) return 0;
  let score = 0;
  if (scope.defaultEffort && effort.slug === scope.defaultEffort) score += 100;
  if (effort.equipment?.some((eq) => scope.defaultEquipment.includes(eq))) score += 40;
  if (effort.baseAttributes?.discipline && keywords.has(effort.baseAttributes.discipline.toLowerCase())) {
    score += 30;
  }
  if (effort.sourcePath) {
    const lowerPath = effort.sourcePath.toLowerCase();
    for (const kw of keywords) {
      if (kw.length >= 3 && lowerPath.includes(kw)) {
        score += 20;
        break;
      }
    }
  }
  const lowerSlug = effort.slug.toLowerCase();
  for (const kw of keywords) {
    if (kw.length >= 4 && lowerSlug.includes(kw)) {
      score += 10;
      break;
    }
  }
  return score;
}

/**
 * Shared factory for nested ```wql, ```query, ```time, and ```log completion options.
 * Used identically by playground NoteEditor and Storybook LanguageWorkbench.
 */
export function buildNestedCompletionOptions(sources?: NoteCompletionSources): NestedCompletionOptions {
  return {
    wql: {
      values: async (key) => {
        const loader = sources?.loadWqlSuggestions ?? (async (k) => loadSuggestions(k === 'tags' ? 'tag' : k));
        return (await loader(key)).map((item) => ({
          label: item.value,
          detail: item.label,
          type: 'constant' as const,
        }));
      },
      tagTypeValues: async (key) => {
        const normKey = key.trim().toLowerCase();
        const tags = await storageService.getAllTags().catch(() => []);
        return tags
          .filter((tag) => tag.type?.toLowerCase() === normKey)
          .map((tag) => tag.label);
      },
    },
    whiteboardScript: {
      efforts: async () => {
        const catalog = sources?.loadCatalog ? await sources.loadCatalog() : await loadReferenceCatalog();
        const scope = sources?.getNotebookScope?.();
        const keywords = collectScopeKeywords(scope);
        return catalog.efforts.map((effort) => {
          const score = scoreCatalogEffort(effort, scope, keywords);
          const discipline = effort.baseAttributes?.discipline;
          const equipmentFields = effort.equipment?.length ? { equipment: effort.equipment } : {};
          if (score > 0) {
            return {
              value: effort.slug,
              label: effort.label,
              aliases: effort.aliases,
              ...equipmentFields,
              detail: discipline ? `In notebook · ${discipline}` : 'In this notebook',
              section: 'In this notebook',
              boost: Math.min(25, 10 + Math.round(score / 10)),
            };
          }
          return {
            value: effort.slug,
            label: effort.label,
            aliases: effort.aliases,
            ...equipmentFields,
            detail: discipline ?? effort.slug,
            section: 'Movements',
          };
        });
      },
      equipment: async () => {
        const catalog = sources?.loadCatalog ? await sources.loadCatalog() : await loadReferenceCatalog();
        const scope = sources?.getNotebookScope?.();
        const scopedEq = new Set((scope?.defaultEquipment ?? []).map((eq) => eq.toLowerCase()));
        return catalog.equipment.map((item) => {
          const isScoped = scopedEq.has(item.slug.toLowerCase());
          return isScoped
            ? {
                value: item.slug,
                label: item.label,
                aliases: item.aliases,
                detail: 'In this notebook',
                section: 'In this notebook',
                boost: 12,
              }
            : {
                value: item.slug,
                label: item.label,
                aliases: item.aliases,
                detail: 'Equipment',
                section: 'Equipment',
              };
        });
      },
      tags: async () => {
        const scope = sources?.getNotebookScope?.();
        const rawTags = sources?.loadTags
          ? [...(await sources.loadTags())]
          : getTagIndex().list().map((tag) => tag.slug);
        if (!scope?.tags.length) {
          return rawTags.map((t) => ({ value: t, detail: 'Tag', section: 'Tags' }));
        }
        const seen = new Set<string>();
        const ordered: {
          value: string;
          detail: string;
          section: string;
          boost?: number;
        }[] = [];
        for (const scoped of scope.tags) {
          const clean = scoped.replace(/^#/, '').trim();
          const lower = clean.toLowerCase();
          if (!clean || seen.has(lower)) continue;
          seen.add(lower);
          ordered.push({
            value: clean,
            detail: 'In this notebook',
            section: 'In this notebook',
            boost: 12,
          });
        }
        for (const tag of rawTags) {
          const clean = tag.replace(/^#/, '').trim();
          const lower = clean.toLowerCase();
          if (!clean || seen.has(lower)) continue;
          seen.add(lower);
          ordered.push({
            value: clean,
            detail: 'Tag',
            section: 'Tags',
          });
        }
        return ordered;
      },
      sounds: () => {
        if (sources?.loadSounds) {
          const sounds = sources.loadSounds();
          if (Array.isArray(sounds)) return sounds.map((s) => ({ value: s.id, label: s.name }));
        }
        return readSoundProfiles().map((profile) => ({ value: profile.id, label: profile.name }));
      },
      ...(sources?.getNotebookScope
        ? {
            preferredUnits: () => {
              const scope = sources.getNotebookScope?.();
              return [scope?.preferredMassUnit, scope?.preferredDistanceUnit].filter(
                (u): u is string => typeof u === 'string' && u.length > 0,
              );
            },
          }
        : {}),
      ...(sources?.onCreateEffort ? { onCreateEffort: sources.onCreateEffort } : {}),
      ...(sources?.onCreateTag ? { onCreateTag: sources.onCreateTag } : {}),
    },
  };
}

/**
 * Prose completion source for Markdown body text outside fences and frontmatter:
 * supports `[[Wiki Link]]` search against saved Notes and `#tag` inline picks
 * while preserving `# Heading` at the start of Markdown lines.
 */
export function createMarkdownProseCompletionSource(): CustomCompletionSource {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const section = activeCursorSection(context.state);
    if (section && section.type !== 'markdown') return null;

    // Skip YAML frontmatter header lines even before closing `---`.
    const line = context.state.doc.lineAt(context.pos);
    if (line.number > 1 && context.state.doc.line(1).text.trim() === '---') {
      let closed = false;
      for (let i = 2; i < line.number; i++) {
        if (/^(?:---|\.\.\.)\s*$/.test(context.state.doc.line(i).text)) {
          closed = true;
          break;
        }
      }
      if (!closed) return null;
    }

    const textBefore = line.text.slice(0, context.pos - line.from);

    const wikiMatch = /\[\[([^\]]*)$/.exec(textBefore);
    if (wikiMatch) {
      const notes = await storageService.getAllNotes().catch(() => []);
      const seen = new Set<string>();
      const options = [];
      for (const note of notes) {
        const title = note.title?.trim();
        if (!title || seen.has(title.toLowerCase())) continue;
        seen.add(title.toLowerCase());
        options.push({
          label: title,
          detail: note.tags?.slice(0, 2).map((t) => `#${t}`).join(' ') || 'Note',
          type: 'class',
          apply: (targetView, _completion, from, to) => {
            const hasClosingBrackets = targetView.state.doc.sliceString(to, to + 2) === ']]';
            const insert = `${title}${hasClosingBrackets ? '' : ']]'}`;
            targetView.dispatch({
              changes: { from, to, insert },
              selection: { anchor: from + insert.length },
              userEvent: 'input.complete',
            });
          },
        });
      }
      if (options.length === 0) return null;
      return {
        from: context.pos - wikiMatch[1].length,
        options: options.slice(0, 40),
        validFor: /^[^\]]*$/,
      };
    }

    // Never hijack `# Heading` at the start of a Markdown line; allow `#tag` at start (with letter) or mid-line `#...`.
    if (/^\s*#{1,6}(?:\s|$)/.test(textBefore)) return null;
    const tagMatch = /(?:^#([a-zA-Z][a-zA-Z0-9-]*)|(?<=\s)#([a-zA-Z0-9-]*))$/.exec(textBefore);
    if (tagMatch) {
      const tagStart = textBefore.lastIndexOf('#');
      const from = line.from + tagStart;
      const tags = getTagIndex().list().filter((d) => !d.isCategory);
      if (tags.length === 0) return null;
      const options = tags.map((tag) => {
        const first = tag.contributions[0];
        const detail =
          first?.kind === 'metric'
            ? first.type
            : first?.kind === 'function'
              ? first.name
              : first?.kind === 'tag'
                ? `#${first.slug}`
                : 'Tag';
        return {
          label: `#${tag.slug}`,
          detail,
          type: 'keyword',
          apply: `#${tag.slug} `,
        };
      });
      const restTag = /^[a-zA-Z0-9-]*/.exec(line.text.slice(context.pos - line.from))![0];
      if (restTag.length > 0) {
        const typedLower = (tagMatch[1] ?? tagMatch[2] ?? '').toLowerCase();
        const filtered = options.filter((opt) => opt.label.toLowerCase().includes(`#${typedLower}`));
        return filtered.length > 0
          ? {
              from,
              to: context.pos + restTag.length,
              options: filtered,
              filter: false,
            }
          : null;
      }
      return {
        from,
        options,
        validFor: /^#[a-zA-Z0-9-]*$/,
      };
    }

    return null;
  };
}

/**
 * Flat `metrics.*` note defaults for the reference resolver (executable
 * keys only): `metrics.effort` + `metrics.equipment`. Read from the full
 * document so section-scoped parses (focused-line chips, runtime) honor
 * the note defaults without each caller re-parsing frontmatter.
 */
export function readNoteReferenceDefaults(source: string): ReferenceResolutionDefaults {
  const { meta } = parseFrontmatter(source);
  const effortValue = meta['metrics.effort'];
  const effort = typeof effortValue === 'string' && effortValue.trim() ? effortValue.trim() : undefined;
  const equipmentValue = meta['metrics.equipment'];
  const equipment = (Array.isArray(equipmentValue) ? equipmentValue : [equipmentValue])
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
  return {
    ...(effort ? { effort } : {}),
    ...(equipment.length > 0 ? { equipment } : {}),
  };
}

/** Palette source over the effort/equipment catalog; optional slug allow-list for diagnostics repair. */
export function referencePaletteSource(
  kind: 'effort' | 'equipment',
  candidateSlugs?: readonly string[],
): PaletteDataSource {
  return {
    id: `reference:${kind}`,
    label: kind === 'effort' ? 'Effort' : 'Equipment',
    search: async (query) => {
      const catalog = await loadReferenceCatalog();
      const rows = kind === 'effort' ? catalog.efforts : catalog.equipment;
      const pool = candidateSlugs ? rows.filter((row) => candidateSlugs.includes(row.slug)) : rows;
      const items: PaletteItem[] = pool.map((row) => ({
        id: row.slug,
        label: `${row.label} (${row.slug})`,
        category: kind === 'effort' ? 'Effort' : 'Equipment',
        type: 'statement-part',
        payload: row.slug,
      }));
      if (!query) return items;
      const q = query.toLowerCase();
      return items.filter((item) => item.label.toLowerCase().includes(q));
    },
  };
}

// ── Inline one-tap entity creation & alias linking ────────────────────
// ponytail: creates user-tier starter notes with default MET 5.0 / empty contributions; edit full attributes on the opened page when needed.

function displayLabelFromToken(token: string): string {
  const cleaned = token.replace(/^#/, '').trim();
  if (!cleaned) return 'Custom';
  if (cleaned.includes(' ') || /[A-Z]/.test(cleaned)) return cleaned;
  return cleaned
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export async function createInlineEffortFromToken(rawToken: string): Promise<{ slug: string; label: string }> {
  const slug = slugifyRefLabel(rawToken) || `effort-${Date.now().toString(36)}`;
  const label = displayLabelFromToken(rawToken);
  const aliases = rawToken.trim().toLowerCase() !== label.toLowerCase() && rawToken.trim().toLowerCase() !== slug
    ? [rawToken.trim()]
    : [];
  const now = new Date().toISOString();
  const doc = effortToDocument({
    id: `effort-user-${uuidv7()}`,
    slug,
    label,
    aliases,
    baseAttributes: { met: 5.0 },
    registrySource: 'user',
    createdAt: now,
    updatedAt: now,
  });
  await commitReferenceNote({
    kind: 'effort',
    slug,
    rawContent: doc,
    title: label,
    expectedSourceRevision: 0,
  });
  await hydrateAppEffortRegistry(getAppEffortRegistry());
  return { slug, label };
}

export async function addInlineEffortAlias(targetSlug: string, aliasText: string): Promise<IEffort> {
  const registry = getAppEffortRegistry();
  const updated = await addAliasToEffort(registry, targetSlug, aliasText);
  await hydrateAppEffortRegistry(registry);
  return updated;
}

export async function createInlineEquipmentFromToken(rawToken: string): Promise<{ slug: string; label: string }> {
  const slug = slugifyRefLabel(rawToken) || `equipment-${Date.now().toString(36)}`;
  const label = displayLabelFromToken(rawToken);
  const aliases = rawToken.trim().toLowerCase() !== label.toLowerCase() && rawToken.trim().toLowerCase() !== slug
    ? [rawToken.trim()]
    : [];
  const doc = equipmentToDocument({
    id: `equipment-user-${uuidv7()}`,
    slug,
    label,
    aliases,
    registrySource: 'user',
  });
  await commitReferenceNote({
    kind: 'equipment',
    slug,
    rawContent: doc,
    title: label,
    expectedSourceRevision: 0,
  });
  await hydrateAppEquipmentRegistry(getAppEquipmentRegistry());
  return { slug, label };
}

export async function createInlineTagFromSlug(rawSlug: string, category = 'general'): Promise<{ slug: string }> {
  const slug = rawSlug.replace(/^#/, '').trim();
  if (!slug) throw new Error('Tag name cannot be empty.');
  const doc = tagToDocument({
    id: `tag-${slug}`,
    slug,
    label: slug,
    category,
    aliases: [],
    metrics: {},
    summaries: {},
    tags: [],
    functions: [],
  });
  await commitReferenceNote({
    kind: 'tag',
    slug,
    rawContent: doc,
    title: slug,
    expectedSourceRevision: 0,
    category,
  });
  tagTypesByLabel?.set(slug, category);
  await refreshTagIndex();
  return { slug };
}

// ── Focused-line reference JSON authoring ─────────────────────────────
// Malformed suffixes are detected and REFUSED for structured rewrites —
// they stay verbatim in the source, never duplicated or dropped.

export interface LineRefs {
  effort?: string;
  equipment: string[];
  /** Char range of the parsed JSON suffix within the line. */
  jsonFrom: number;
  jsonTo: number;
  /** Trailing JSON exists but does not parse — structured writes must refuse. */
  malformed: boolean;
  /** Parsed JSON contains non-string reference values — rewrite would lose them. */
  hasInvalidEntries: boolean;
}

/**
 * Extract a trailing JSON object from a line. Handles braces nested inside
 * JSON strings by attempting a parse from each opening brace, last first
 * (reference suffixes are short; the cap keeps pathological lines cheap).
 */
function extractTrailingJson(lineText: string): { json: string; from: number; to: number } | null {
  const trimmed = lineText.trimEnd();
  if (!trimmed.endsWith("}")) return null;
  let attempts = 0;
  for (let i = trimmed.length - 1; i >= 0 && attempts < 24; i--) {
    if (trimmed[i] !== "{") continue;
    attempts++;
    const candidate = trimmed.slice(i);
    try {
      JSON.parse(candidate);
      return { json: candidate, from: i, to: i + candidate.length };
    } catch {
      // keep scanning left for an outer object
    }
  }
  return null;
}

/**
 * Parse a statement line's trailing reference JSON. `malformed` marks a
 * JSON-looking suffix that does not parse; `hasInvalidEntries` marks parsed
 * JSON whose effort/equipment values are not strings — both must be fixed
 * in the raw source, never rewritten by the structured paths.
 */
export function parseLineRefs(lineText: string): LineRefs {
  const extracted = extractTrailingJson(lineText);
  if (!extracted) {
    return { equipment: [], jsonFrom: -1, jsonTo: -1, malformed: false, hasInvalidEntries: false };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted.json);
  } catch {
    return { equipment: [], jsonFrom: extracted.from, jsonTo: extracted.to, malformed: true, hasInvalidEntries: false };
  }
  let hasInvalidEntries = false;
  let effort: string | undefined;
  const equipment: string[] = [];
  if (typeof parsed === 'object' && parsed !== null) {
    const record = parsed as Record<string, unknown>;
    if (record.effort !== undefined) {
      if (typeof record.effort === 'string' && record.effort.trim()) effort = record.effort.trim();
      else hasInvalidEntries = true;
    }
    if (record.equipment !== undefined) {
      const values = Array.isArray(record.equipment) ? record.equipment : [record.equipment];
      for (const value of values) {
        if (typeof value === 'string' && value.trim()) equipment.push(value.trim());
        else hasInvalidEntries = true;
      }
    }
  } else {
    hasInvalidEntries = true;
  }
  return { effort, equipment, jsonFrom: extracted.from, jsonTo: extracted.to, malformed: false, hasInvalidEntries };
}

/**
 * Merge reference updates into a line, replacing a valid JSON suffix or
 * appending one. The original parsed object is merged — unrelated keys
 * (rpe, resistance, notes, …) survive untouched; only the requested
 * effort/equipment keys change. Returns the line UNCHANGED when the
 * existing suffix is malformed or holds non-string values — the caller
 * keeps the authored source and surfaces the diagnostic instead.
 */
export function buildLineWithRefs(
  lineText: string,
  updates: { effort?: string | null; equipment?: string[] },
): string {
  const existing = parseLineRefs(lineText);
  if (existing.malformed || existing.hasInvalidEntries) return lineText;
  const base = existing.jsonFrom >= 0 ? lineText.slice(0, existing.jsonFrom).trimEnd() : lineText.trimEnd();
  let merged: Record<string, unknown> = {};
  if (existing.jsonFrom >= 0) {
    try {
      merged = JSON.parse(lineText.slice(existing.jsonFrom, existing.jsonTo)) as Record<string, unknown>;
    } catch {
      return lineText;
    }
  }
  if (updates.effort !== undefined) {
    if (updates.effort === null) delete merged.effort;
    else merged.effort = updates.effort;
  }
  if (updates.equipment !== undefined) {
    if (updates.equipment.length === 0) delete merged.equipment;
    else merged.equipment = updates.equipment;
  }
  if (Object.keys(merged).length === 0) return base;
  return `${base} ${JSON.stringify(merged)}`;
}

export function resolveNotePersistence(
  cache: { current: INotePersistence | null },
  provided?: INotePersistence,
): INotePersistence {
  if (provided) {
    return provided;
  }

  if (!cache.current) {
    cache.current = new IndexedDBNotePersistence();
  }

  return cache.current;
}

function persistAndInsertAttachmentFiles(
  files: FileList,
  pos: number,
  view: EditorView,
  noteId: string | undefined,
  notePersistence: INotePersistence,
): void {
  Array.from(files).forEach((file) => {
    const id = uuidv7();
    const reader = new FileReader();

    reader.onload = async () => {
      const data = reader.result as ArrayBuffer;

      if (noteId) {
        try {
          await notePersistence.mutateNote(noteId, {
            attachments: {
              add: [{
                id,
                file: new File([data], file.name || `paste-${id.slice(0, 8)}`, { type: file.type }),
              }],
            },
          });
        } catch (error) {
          appWarn('NoteEditor', 'Attachment persist skipped:', error);
        }
      }

      const isImage = file.type.startsWith('image/');
      const prefix = isImage ? '!' : '';
      const displayName = file.name || (isImage ? 'Pasted image' : 'Attachment');
      const markdown = `\n${prefix}[${displayName}](${id})\n`;
      const insertAt = Math.min(pos, view.state.doc.length);

      view.dispatch({
        changes: { from: insertAt, insert: markdown },
        selection: { anchor: insertAt + markdown.length },
      });
    };

    reader.readAsArrayBuffer(file);
  });
}

export function createAttachmentUrlExtension(
  noteId: string | undefined,
): Extension {
  const objectUrlCache = new Map<string, string>();

  const cleanupPlugin = ViewPlugin.fromClass(
    class {
      destroy() {
        for (const url of objectUrlCache.values()) {
          URL.revokeObjectURL(url);
        }
        objectUrlCache.clear();
      }
    },
  );

  return [
    attachmentUrlFacet.of(async (target) => {
      const cached = objectUrlCache.get(target);
      if (cached) return cached;
      if (!noteId) return null;
      try {
        const attachments = await storageService.getAttachmentsForNote(noteId);
        const match = attachments.find((att) => att.id === target);
        if (!match) return null;
        if (typeof match.data === 'string' && /^(https?:\/\/|data:|blob:)/i.test(match.data)) {
          return match.data;
        }
        const blob = new Blob([match.data], {
          type: match.mimeType || 'application/octet-stream',
        });
        const url = URL.createObjectURL(blob);
        objectUrlCache.set(target, url);
        return url;
      } catch {
        return null;
      }
    }),
    cleanupPlugin,
  ];
}

export function createFileDropHandler(
  noteId: string | undefined,
  notePersistence: INotePersistence,
): Extension {
  return EditorView.domEventHandlers({
    drop: (event, view) => {
      const files = event.dataTransfer?.files;
      if (!files || files.length === 0) return false;

      event.preventDefault();

      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos === null) return false;

      persistAndInsertAttachmentFiles(files, pos, view, noteId, notePersistence);
      return true;
    },
    paste: (event, view) => {
      const files = event.clipboardData?.files;
      if (!files || files.length === 0) return false;

      event.preventDefault();
      const pos = view.state.selection.main.to;
      persistAndInsertAttachmentFiles(files, pos, view, noteId, notePersistence);
      return true;
    },
  });
}
