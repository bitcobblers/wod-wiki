/**
 * ScopedPropertyInheritance — Deep module owning Property Note override storage,
 * 4-layer Notebook-scoped inheritance:
 *   Layer 0: `notebook/defaults` (read-only WOD Wiki defaults)
 *   Layer 1: Subscribed Feed / Notebook (`feed:<id>` & `notebook/<feed-nb>`, read-only)
 *   Layer 2: User Notebook (`notebook/<user-nb>`, writable, travels on publish)
 *   Layer 3: My Global Overrides (`notebook/custom`, alias `'global'`, writable)
 *
 * Default precedence is `'global-first'` (Layer 3 wins so the user's personal
 * processing system applies across all Notebooks), with an explicit per-Notebook
 * opt-in (`'notebook-first'`) so a Notebook author's rules can take precedence.
 */

import {
  DEFAULT_PRINCIPAL_ID,
  KNOWN_SECTION_WIDGETS,
  createTagIndex,
  isNonPublishableNotebook,
  isScopedNotebookId,
  isSystemReadOnlyNotebook,
  notebookSlugFromId,
  patchFrontmatterProperty,
  reconcileNoteBlocks,
  toNotebookId,
  type BlockRevision,
  type Note,
  type NotebookId,
  type OverridePropertyKind,
  type PrincipalId,
  type ScopedPropertyOverride,
  type Tag,
  type TagContribution,
  type TagDefinition,
  type TagIndex,
  type TagTypeRecord,
} from '@bitcobblers/wod-wiki-core';
import {
  EffortResolver,
  InMemoryEffortRegistry,
  bundledEfforts,
  createReferenceIndex,
  documentToEffort,
  documentToEquipment,
  documentToTag,
  extractPropertyRulesFromMeta,
  type CreateAnalyticsEngineOptions,
  type IEffort,
  type IEquipment,
  type PropertyRuleInput,
  type ReferenceIndex,
} from '@bitcobblers/wod-wiki-lang';
import type { IStorage } from '@bitcobblers/wod-wiki-storage';
import { notebookOfItem, notebooksOfItem, parseFrontmatter } from '@bitcobblers/wod-wiki-wql';
import { effortToMarkdown, equipmentToMarkdown, readFrontmatterMeta } from '../exchange';

export const GLOBAL_OVERRIDE_SCOPE: NotebookId = 'notebook/custom';
export const NOTEBOOK_RULE_PRECEDENCE_META_KEY = 'notebook:rule-precedence';

export type CanonicalPropertyInheritanceMode = 'global-first' | 'notebook-first';
export type PropertyInheritanceMode =
  | CanonicalPropertyInheritanceMode
  | 'custom-runtime'
  | 'source-first';

export function normalizePropertyInheritanceMode(
  mode?: PropertyInheritanceMode,
): CanonicalPropertyInheritanceMode {
  if (mode === 'notebook-first' || mode === 'source-first') {
    return 'notebook-first';
  }
  return 'global-first';
}

export function resolveTargetOverrideScope(raw: string): NotebookId {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === 'global' || trimmed === 'notebook/custom') {
    return GLOBAL_OVERRIDE_SCOPE;
  }
  return toNotebookId(raw);
}

export type PropertyLayerTier = 'default' | 'feed-notebook' | 'user-notebook' | 'global';

export interface PropertyLayerEntry {
  scope: string;
  tier: PropertyLayerTier;
  kind: OverridePropertyKind;
  slug: string;
  label: string;
  rawContent: string;
  active: boolean;
  readOnly: boolean;
  feedSourceId?: string;
  ownerNoteId?: string;
}

export interface SaveScopedPropertyOverrideInput {
  /** Target scope: `'global'` / `'notebook/custom'` (Global Override) or `'notebook/<user-slug>'` (User Notebook). */
  targetNotebookId: string;
  kind: OverridePropertyKind;
  /** Canonical slug — preserved verbatim (no `-custom` suffixing required). */
  slug: string;
  rawContent: string;
  title?: string;
  category?: string;
}

export interface PropertyResolutionContext {
  note?: Pick<
    Note,
    'id' | 'notebookId' | 'notebookIds' | 'provenance' | 'feedSourceId' | 'sourceId' | 'sourcePath'
  >;
  notebookId?: string;
  mode?: PropertyInheritanceMode;
}

export interface ResolvedScopedCatalog {
  efforts: IEffort[];
  equipment: IEquipment[];
  tags: Tag[];
  tagTypes: TagTypeRecord[];
  referenceIndex: ReferenceIndex;
  tagIndex: TagIndex;
  /** Maps `${kind}:${slug}` -> winning scope identifier (`'notebook/defaults'`, `'notebook/custom'`, `'feed:<id>'`, or `'notebook/<slug>'`). */
  originByKey: Map<string, string>;
  /** Ordered layers (lowest to highest priority in effective precedence) per `${kind}:${slug}`. */
  layersByKey: Map<string, PropertyLayerEntry[]>;
  /** Maps `${kind}:${slug}` -> lower-priority non-default scopes shadowed by the winning layer. */
  shadowedByKey: Map<string, string[]>;
}

export interface NotebookRulePrecedenceMeta {
  key: typeof NOTEBOOK_RULE_PRECEDENCE_META_KEY;
  modes: Record<string, CanonicalPropertyInheritanceMode>;
}

export async function getNotebookRulePrecedence(
  storage: IStorage,
  notebookId?: string,
  ownerId?: PrincipalId,
): Promise<CanonicalPropertyInheritanceMode> {
  if (!notebookId) return 'global-first';
  const normalized = isScopedNotebookId(notebookId) ? notebookId.trim() : toNotebookId(notebookId);
  if (ownerId && ownerId !== DEFAULT_PRINCIPAL_ID) {
    try {
      const pRow = await storage
        .readonly('principal_meta')
        .get([ownerId, NOTEBOOK_RULE_PRECEDENCE_META_KEY]);
      const modes = (pRow?.value as { modes?: Record<string, CanonicalPropertyInheritanceMode> } | undefined)?.modes;
      const saved = modes?.[normalized] ?? modes?.[toNotebookId(notebookId)];
      if (saved === 'notebook-first' || saved === 'global-first') {
        return saved;
      }
    } catch {
      // Optional principal_meta store on lightweight test doubles
    }
  }
  try {
    const row = (await storage
      .readonly('meta')
      .get(NOTEBOOK_RULE_PRECEDENCE_META_KEY)) as NotebookRulePrecedenceMeta | undefined;
    const saved = row?.modes?.[normalized] ?? row?.modes?.[toNotebookId(notebookId)];
    if (saved === 'notebook-first' || saved === 'global-first') {
      return saved;
    }
  } catch {
    // Optional meta store on lightweight test doubles
  }
  return 'global-first';
}

export async function setNotebookRulePrecedence(
  storage: IStorage,
  notebookId: string,
  mode: CanonicalPropertyInheritanceMode,
  ownerId?: PrincipalId,
): Promise<CanonicalPropertyInheritanceMode> {
  const normalized = isScopedNotebookId(notebookId) ? notebookId.trim() : toNotebookId(notebookId);
  if (ownerId && ownerId !== DEFAULT_PRINCIPAL_ID) {
    await storage.transaction(['principal_meta'], 'readwrite', async (tx) => {
      const store = tx.readwrite('principal_meta');
      const existing = await store.get([ownerId, NOTEBOOK_RULE_PRECEDENCE_META_KEY]);
      const prevModes =
        (existing?.value as { modes?: Record<string, CanonicalPropertyInheritanceMode> } | undefined)?.modes ?? {};
      const nextModes: Record<string, CanonicalPropertyInheritanceMode> = { ...prevModes };
      if (mode === 'global-first') {
        delete nextModes[normalized];
      } else {
        nextModes[normalized] = mode;
      }
      await store.put({
        ownerId,
        key: NOTEBOOK_RULE_PRECEDENCE_META_KEY,
        value: { modes: nextModes },
        updatedAt: Date.now(),
      });
    });
    return mode;
  }
  await storage.transaction(['meta'], 'readwrite', async (tx) => {
    const store = tx.readwrite('meta');
    const existing = (await store.get(NOTEBOOK_RULE_PRECEDENCE_META_KEY)) as
      | NotebookRulePrecedenceMeta
      | undefined;
    const nextModes: Record<string, CanonicalPropertyInheritanceMode> = {
      ...(existing?.modes ?? {}),
    };
    if (mode === 'global-first') {
      delete nextModes[normalized];
    } else {
      nextModes[normalized] = mode;
    }
    await store.put({
      key: NOTEBOOK_RULE_PRECEDENCE_META_KEY,
      modes: nextModes,
    } satisfies NotebookRulePrecedenceMeta);
  });
  return mode;
}

export function makeScopedOverrideId(
  notebookId: string,
  kind: OverridePropertyKind,
  slug: string,
): string {
  return `${notebookId}:${kind}:${slug}`;
}

export function categoryDefinitionsFrom(records: readonly TagTypeRecord[]): TagDefinition[] {
  return records
    .filter((record) => record.name.trim().length > 0)
    .map((record) => ({
      slug: record.name.trim(),
      isCategory: true,
      contributions: record.contributions ?? [],
    }));
}

export function buildTagDefinitions(
  tags: readonly Tag[],
  categories: readonly TagTypeRecord[] = [],
  inferContributions?: (slug: string) => TagContribution[],
  seedBuiltInSlugs: readonly string[] = [],
): TagDefinition[] {
  const definitions: TagDefinition[] = [];
  const slugs = new Set<string>([
    ...seedBuiltInSlugs,
    ...categories.map((category) => category.name.trim()),
  ]);
  for (const tag of tags) {
    const slug = tag.label.trim();
    if (slug.length > 0) slugs.add(slug);
  }

  for (const tag of tags) {
    const slug = tag.label.trim();
    if (slug.length === 0) continue;

    const contributions = tag.contributions?.length
      ? [...tag.contributions]
      : [...(inferContributions?.(slug) ?? [])];

    const category = tag.type?.trim();
    if (
      category &&
      category !== slug &&
      category !== 'category' &&
      slugs.has(category) &&
      !contributions.some((c) => c.kind === 'tag' && c.slug === category)
    ) {
      contributions.push({ kind: 'tag', slug: category });
    }

    definitions.push({
      slug,
      ...(category === 'category' ? { isCategory: true } : {}),
      contributions,
    });
  }
  return definitions;
}

export function tagToMarkdown(tag: Tag): string {
  const lines: string[] = [
    '---',
    'type: tag',
    `id: ${tag.id}`,
    `slug: ${tag.label}`,
    `label: ${JSON.stringify(tag.label)}`,
    ...(tag.type ? [`category: ${tag.type}`] : []),
  ];
  const metricLines: string[] = [];
  const summaryLines: string[] = [];
  const widgetLines: string[] = [];
  const tagRefs: string[] = [];
  const fnRefs: string[] = [];

  for (const c of tag.contributions ?? []) {
    if (c.kind === 'metric') {
      if (c.type.startsWith('summaries.')) {
        summaryLines.push(`  ${c.type.slice('summaries.'.length)}: ${JSON.stringify(String(c.value ?? ''))}`);
      } else if (c.type.startsWith('widgets.')) {
        widgetLines.push(`  ${c.type.slice('widgets.'.length)}: ${JSON.stringify(String(c.value ?? ''))}`);
      } else {
        const formatted = c.unit ? `${c.value ?? ''} ${c.unit}`.trim() : c.value;
        metricLines.push(`  ${c.type}: ${typeof formatted === 'number' ? formatted : JSON.stringify(String(formatted ?? ''))}`);
      }
    } else if (c.kind === 'tag') {
      tagRefs.push(c.slug);
    } else if (c.kind === 'function') {
      fnRefs.push(c.name);
    }
  }

  if (metricLines.length > 0) lines.push('metrics:', ...metricLines);
  if (summaryLines.length > 0) lines.push('summaries:', ...summaryLines);
  if (widgetLines.length > 0) lines.push('widgets:', ...widgetLines);
  if (tagRefs.length > 0) lines.push('tags:', ...tagRefs.map((s) => `  - ${s}`));
  if (fnRefs.length > 0) lines.push('functions:', ...fnRefs.map((fn) => `  - ${fn}`));
  lines.push('---', '', `# ${tag.label}`, '');
  return lines.join('\n');
}

export function tagTypeToMarkdown(record: TagTypeRecord): string {
  const lines: string[] = [
    '---',
    'type: tag-type',
    `id: ${record.id}`,
    `slug: ${record.name}`,
    `label: ${JSON.stringify(record.label || record.name)}`,
    ...(record.color ? [`color: ${JSON.stringify(record.color)}`] : []),
    '---',
    '',
    `# ${record.label || record.name}`,
    '',
  ];
  return lines.join('\n');
}

export function contributionsFromParsedTag(parsed: {
  metrics: Record<string, string | number | readonly string[]>;
  summaries: Record<string, string>;
  widgets?: Record<string, string>;
  tags: string[];
  functions: string[];
}): TagContribution[] {
  const contributions: TagContribution[] = [];
  for (const [mKey, mVal] of Object.entries(parsed.metrics)) {
    if (typeof mVal !== 'string' && typeof mVal !== 'number') continue;
    const strVal = String(mVal).trim();
    const qtyMatch = strVal.match(/^([+-]?\d+(?:\.\d+)?)\s*([A-Za-z%/][\w%/.-]*)$/);
    if (qtyMatch) {
      contributions.push({ kind: 'metric', type: mKey, value: Number(qtyMatch[1]), unit: qtyMatch[2] });
    } else {
      contributions.push({ kind: 'metric', type: mKey, value: mVal });
    }
  }
  for (const [sKey, sExpr] of Object.entries(parsed.summaries)) {
    contributions.push({ kind: 'metric', type: `summaries.${sKey}`, value: sExpr });
  }
  for (const [wKey, wSpec] of Object.entries(parsed.widgets ?? {})) {
    contributions.push({ kind: 'metric', type: `widgets.${wKey}`, value: wSpec });
  }
  for (const tSlug of parsed.tags) {
    contributions.push({ kind: 'tag', slug: tSlug });
  }
  for (const fnName of parsed.functions) {
    contributions.push({ kind: 'function', name: fnName });
  }
  return contributions;
}

export async function saveScopedPropertyOverride(
  storage: IStorage,
  input: SaveScopedPropertyOverrideInput,
): Promise<ScopedPropertyOverride> {
  const targetNotebookId = resolveTargetOverrideScope(input.targetNotebookId);
  if (isSystemReadOnlyNotebook(targetNotebookId)) {
    throw new Error(`Notebook '${targetNotebookId}' is read-only and cannot store overrides.`);
  }
  if (targetNotebookId === 'notebook/journal' || targetNotebookId === 'notebook/playground') {
    throw new Error(
      `Property overrides belong in Global Overrides ('notebook/custom') or a shared user Notebook, not '${targetNotebookId}'.`,
    );
  }

  const cleanSlug = input.slug.trim().toLowerCase();
  if (!cleanSlug) {
    throw new Error('Property override requires a non-empty canonical slug.');
  }

  const nbSlug = notebookSlugFromId(targetNotebookId);
  const ownerNoteId = `override/${nbSlug}/${input.kind}/${cleanSlug}`;
  const deterministicEntityId = `${input.kind}-override-${nbSlug}-${cleanSlug}`;
  const now = Date.now();

  let rawContent = input.rawContent;
  const fm = readFrontmatterMeta(rawContent);
  if (typeof fm['id'] !== 'string' || !fm['id'].trim()) {
    rawContent = patchFrontmatterProperty(rawContent, ['id'], deterministicEntityId);
  }
  if (typeof fm['slug'] !== 'string' || fm['slug'].trim() !== cleanSlug) {
    rawContent = patchFrontmatterProperty(rawContent, ['slug'], cleanSlug);
  }

  let label = input.title?.trim() || cleanSlug;
  let payload: Record<string, unknown>;

  if (input.kind === 'effort') {
    const parsed = documentToEffort(rawContent);
    if (parsed.errors.length > 0) {
      throw new Error(parsed.errors.join('\n'));
    }
    label = parsed.effort.label || label;
    const effort: IEffort = {
      ...parsed.effort,
      id: typeof fm['id'] === 'string' && fm['id'].trim() ? fm['id'].trim() : deterministicEntityId,
      slug: cleanSlug,
      label,
      registrySource: 'user',
      ownerNoteId,
      sourceId: targetNotebookId,
      updatedAt: new Date(now).toISOString(),
    };
    payload = effort as unknown as Record<string, unknown>;
  } else if (input.kind === 'equipment') {
    const parsed = documentToEquipment(rawContent);
    if (parsed.errors.length > 0) {
      throw new Error(parsed.errors.join('\n'));
    }
    label = parsed.equipment.label || label;
    const equipment: IEquipment = {
      ...parsed.equipment,
      id: typeof fm['id'] === 'string' && fm['id'].trim() ? fm['id'].trim() : deterministicEntityId,
      slug: cleanSlug,
      label,
      registrySource: 'user',
      ownerNoteId,
      sourceId: targetNotebookId,
      updatedAt: new Date(now).toISOString(),
    };
    payload = equipment as unknown as Record<string, unknown>;
  } else if (input.kind === 'tag') {
    const category = input.category ?? 'tag';
    const parsed = documentToTag(rawContent, category);
    if (parsed.errors.length > 0) {
      throw new Error(parsed.errors.join('\n'));
    }
    const resolvedCat = parsed.tag.category || category;
    label = parsed.tag.label || label;
    const tagRow: Tag = {
      id: parsed.tag.id || deterministicEntityId,
      label: cleanSlug,
      ...(resolvedCat !== 'tag' ? { type: resolvedCat } : {}),
      contributions: contributionsFromParsedTag(parsed.tag),
      createdAt: now,
    };
    payload = tagRow as unknown as Record<string, unknown>;
  } else {
    const parsed = documentToTag(rawContent, 'tag');
    const contributions = contributionsFromParsedTag(parsed.tag);
    label = (typeof fm['label'] === 'string' && fm['label'].trim()) || label;
    const tagTypeRow: TagTypeRecord = {
      id: deterministicEntityId,
      name: cleanSlug,
      label,
      ...(typeof fm['color'] === 'string' && fm['color'].trim() ? { color: fm['color'].trim() } : {}),
      ...(contributions.length > 0 ? { contributions } : {}),
      createdAt: now,
    };
    payload = tagTypeRow as unknown as Record<string, unknown>;
  }

  const overrideRecord: ScopedPropertyOverride = {
    id: makeScopedOverrideId(targetNotebookId, input.kind, cleanSlug),
    notebookId: targetNotebookId,
    kind: input.kind,
    slug: cleanSlug,
    label,
    ownerNoteId,
    rawContent,
    payload,
    seedOrigin: 'user',
    updatedAt: now,
  };

  await storage.transaction(
    ['notes', 'block_revisions', 'property_overrides', 'tags', 'tag_types', 'efforts', 'equipment'],
    'readwrite',
    async (tx) => {
      const landing = await tx.readonly('notes').get(targetNotebookId);
      if (landing && (landing.feedOrigin === 'feed' || landing.seedOrigin === 'seed')) {
        throw new Error(`Notebook '${targetNotebookId}' is feed-delivered and read-only.`);
      }

      const priorNote = await tx.readonly('notes').get(ownerNoteId);
      const nextRev = (priorNote?.sourceRevision ?? 0) + 1;
      const blocks = reconcileNoteBlocks(rawContent, {
        sourceRevision: nextRev,
        registeredWidgets: KNOWN_SECTION_WIDGETS,
      });
      const revisions: BlockRevision[] = Object.values(blocks).map((b) => ({
        noteId: ownerNoteId,
        blockId: b.id,
        version: b.version,
        kind: b.kind,
        rawContent: rawContent.slice(b.from, b.to),
        savedAt: now,
        ...(b.dialect ? { dialect: b.dialect } : {}),
        ...(b.sport ? { sport: b.sport } : {}),
      }));

      await tx.readwrite('notes').put({
        id: ownerNoteId,
        title: label,
        rawContent,
        ...(input.kind === 'effort'
          ? { type: 'effort' as const }
          : input.kind === 'equipment'
            ? { type: 'equipment' as const }
            : priorNote?.type
              ? { type: priorNote.type }
              : {}),
        sourceRevision: nextRev,
        blocks,
        createdAt: priorNote?.createdAt ?? now,
        notebookId: targetNotebookId,
        notebookIds: [targetNotebookId],
        seedOrigin: 'user',
      });
      if (revisions.length > 0) {
        await tx.readwrite('block_revisions').putMany(revisions);
      }
      await tx.readwrite('property_overrides').put(overrideRecord);

      if (targetNotebookId === GLOBAL_OVERRIDE_SCOPE) {
        if (input.kind === 'effort') {
          const existingEffort = await tx.readonly('efforts').get(cleanSlug);
          if (existingEffort?.registrySource !== 'bundled' && !bundledEfforts.some((e) => e.slug === cleanSlug)) {
            const effortPayload = payload as unknown as IEffort;
            await tx.readwrite('efforts').put({
              ...effortPayload,
              ...(existingEffort?.id ? { id: existingEffort.id } : {}),
              ownerNoteId: existingEffort?.ownerNoteId ?? ownerNoteId,
              sourceId: existingEffort?.sourceId ?? 'efforts',
              sourcePath: existingEffort?.sourcePath ?? ownerNoteId,
              ...(existingEffort?.createdAt ? { createdAt: existingEffort.createdAt } : {}),
            });
          }
        } else if (input.kind === 'equipment') {
          const existingEquipment = await tx.readonly('equipment').get(cleanSlug);
          if (existingEquipment?.registrySource !== 'bundled') {
            const equipmentPayload = payload as unknown as IEquipment;
            await tx.readwrite('equipment').put({
              ...equipmentPayload,
              ...(existingEquipment?.id ? { id: existingEquipment.id } : {}),
              ownerNoteId: existingEquipment?.ownerNoteId ?? ownerNoteId,
              sourceId: existingEquipment?.sourceId ?? 'equipment',
              sourcePath: existingEquipment?.sourcePath ?? ownerNoteId,
              ...(existingEquipment?.createdAt ? { createdAt: existingEquipment.createdAt } : {}),
            });
          }
        } else if (input.kind === 'tag') {
          await tx.readwrite('tags').put(payload as unknown as Tag);
        } else if (input.kind === 'tag-type') {
          await tx.readwrite('tag_types').put(payload as unknown as TagTypeRecord);
        }
      }
    },
  );

  return overrideRecord;
}

function toNumericCreatedAt(primary?: number, fallback?: string | number): number {
  if (typeof primary === 'number') return primary;
  if (typeof fallback === 'number') return fallback;
  if (typeof fallback === 'string') {
    const parsed = Date.parse(fallback);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.now();
}

export interface DeleteScopedPropertyOverrideInput {
  targetNotebookId: string;
  kind: OverridePropertyKind;
  slug: string;
}

export interface DeleteScopedPropertyOverrideResult {
  deleted: boolean;
  notebookId: NotebookId;
  ownerNoteId: string;
}

/**
 * Remove a scoped Property Note override (and its backing `override/...` note
 * and custom tag/tag-type mirror row when applicable) so the canonical slug
 * cleanly falls back to its inherited definition (WW-175).
 */
export async function deleteScopedPropertyOverride(
  storage: IStorage,
  input: DeleteScopedPropertyOverrideInput,
): Promise<DeleteScopedPropertyOverrideResult> {
  const targetNotebookId = resolveTargetOverrideScope(input.targetNotebookId);
  const cleanSlug = input.slug.trim().toLowerCase();
  if (!cleanSlug) {
    throw new Error('Deleting a property override requires a non-empty canonical slug.');
  }
  const nbSlug = notebookSlugFromId(targetNotebookId);
  const overrideId = makeScopedOverrideId(targetNotebookId, input.kind, cleanSlug);
  const defaultOwnerNoteId = `override/${nbSlug}/${input.kind}/${cleanSlug}`;

  return storage.transaction(
    ['notes', 'block_revisions', 'property_overrides', 'tags', 'tag_types', 'efforts', 'equipment'],
    'readwrite',
    async (tx) => {
      const existing = await tx.readonly('property_overrides').get(overrideId);
      const ownerNoteId = existing?.ownerNoteId ?? defaultOwnerNoteId;
      const existingNote = await tx.readonly('notes').get(ownerNoteId);

      if (existing) {
        await tx.readwrite('property_overrides').delete(overrideId);
      }
      if (existingNote) {
        await tx.readwrite('notes').delete(ownerNoteId);
      }
      try {
        const revisions = await tx
          .readonly('block_revisions')
          .getAllFromIndex('by-note', ownerNoteId);
        for (const rev of revisions) {
          await tx.readwrite('block_revisions').delete([rev.noteId, rev.blockId, rev.version]);
        }
      } catch {
        // Optional index on lightweight test doubles
      }

      if (targetNotebookId === GLOBAL_OVERRIDE_SCOPE) {
        if (input.kind === 'effort') {
          const existingEffort = await tx.readonly('efforts').get(cleanSlug);
          if (existingEffort && existingEffort.registrySource === 'user') {
            const baseNoteId = `effort/${cleanSlug}`;
            const baseNote = await tx.readonly('notes').get(baseNoteId);
            if (baseNote && baseNote.seedOrigin === 'user') {
              const parsedBase = documentToEffort(baseNote.rawContent);
              if (parsedBase.errors.length === 0) {
                await tx.readwrite('efforts').put({
                  ...parsedBase.effort,
                  id: existingEffort.id,
                  slug: cleanSlug,
                  registrySource: 'user',
                  ownerNoteId: baseNote.id,
                  sourceId: 'efforts',
                  sourcePath: baseNote.id,
                  ...(existingEffort.createdAt ? { createdAt: existingEffort.createdAt } : {}),
                });
              }
            } else if (existingEffort.ownerNoteId === ownerNoteId || !baseNote) {
              // WW-235: Removing a personal override must never silently delete a user-created
              // custom effort definition. Promote legacy override-only records into `effort/<slug>`.
              const fallbackRaw = existingNote?.rawContent ?? existing?.rawContent ?? effortToMarkdown(existingEffort);
              const blocks = reconcileNoteBlocks(fallbackRaw, {
                sourceRevision: 1,
                registeredWidgets: KNOWN_SECTION_WIDGETS,
              });
              await tx.readwrite('notes').put({
                id: baseNoteId,
                title: existingEffort.label || cleanSlug,
                rawContent: fallbackRaw,
                type: 'effort',
                sourceRevision: 1,
                blocks,
                createdAt: toNumericCreatedAt(existingNote?.createdAt, existingEffort.createdAt),
                notebookId: GLOBAL_OVERRIDE_SCOPE,
                notebookIds: [GLOBAL_OVERRIDE_SCOPE],
                seedOrigin: 'user',
              });
              await tx.readwrite('efforts').put({
                ...existingEffort,
                ownerNoteId: baseNoteId,
                sourceId: 'efforts',
                sourcePath: baseNoteId,
              });
            }
          }
        } else if (input.kind === 'equipment') {
          const existingEquipment = await tx.readonly('equipment').get(cleanSlug);
          if (existingEquipment && existingEquipment.registrySource === 'user') {
            const baseNoteId = `equipment/${cleanSlug}`;
            const baseNote = await tx.readonly('notes').get(baseNoteId);
            if (baseNote && baseNote.seedOrigin === 'user') {
              const parsedBase = documentToEquipment(baseNote.rawContent);
              if (parsedBase.errors.length === 0) {
                await tx.readwrite('equipment').put({
                  ...parsedBase.equipment,
                  id: existingEquipment.id,
                  slug: cleanSlug,
                  registrySource: 'user',
                  ownerNoteId: baseNote.id,
                  sourceId: 'equipment',
                  sourcePath: baseNote.id,
                  ...(existingEquipment.createdAt ? { createdAt: existingEquipment.createdAt } : {}),
                });
              }
            } else if (existingEquipment.ownerNoteId === ownerNoteId || !baseNote) {
              // WW-235: Preserve user-created custom equipment definition on override removal.
              const fallbackRaw = existingNote?.rawContent ?? existing?.rawContent ?? equipmentToMarkdown(existingEquipment);
              const blocks = reconcileNoteBlocks(fallbackRaw, {
                sourceRevision: 1,
                registeredWidgets: KNOWN_SECTION_WIDGETS,
              });
              await tx.readwrite('notes').put({
                id: baseNoteId,
                title: existingEquipment.label || cleanSlug,
                rawContent: fallbackRaw,
                type: 'equipment',
                sourceRevision: 1,
                blocks,
                createdAt: toNumericCreatedAt(existingNote?.createdAt, existingEquipment.createdAt),
                notebookId: GLOBAL_OVERRIDE_SCOPE,
                notebookIds: [GLOBAL_OVERRIDE_SCOPE],
                seedOrigin: 'user',
              });
              await tx.readwrite('equipment').put({
                ...existingEquipment,
                ownerNoteId: baseNoteId,
                sourceId: 'equipment',
                sourcePath: baseNoteId,
              });
            }
          }
        }
      }

      if (existing && targetNotebookId === GLOBAL_OVERRIDE_SCOPE) {
        const payloadId =
          typeof (existing.payload as { id?: unknown } | undefined)?.id === 'string'
            ? (existing.payload as { id: string }).id
            : undefined;
        if (payloadId) {
          if (input.kind === 'tag') {
            await tx.readwrite('tags').delete(payloadId).catch(() => {});
          } else if (input.kind === 'tag-type') {
            await tx.readwrite('tag_types').delete(payloadId).catch(() => {});
          }
        }
      }

      return {
        deleted: Boolean(existing || existingNote),
        notebookId: targetNotebookId,
        ownerNoteId,
      };
    },
  );
}

export async function listScopedPropertyOverrides(
  storage: IStorage,
  filter?: { notebookId?: string; kind?: OverridePropertyKind; slug?: string },
): Promise<ScopedPropertyOverride[]> {
  const normalizedNotebookId = filter?.notebookId
    ? resolveTargetOverrideScope(filter.notebookId)
    : undefined;
  const normalizedSlug = filter?.slug?.trim().toLowerCase();
  let rows: ScopedPropertyOverride[];
  try {
    if (normalizedNotebookId) {
      rows = await storage.readonly('property_overrides').getAllFromIndex('by-notebook', normalizedNotebookId);
    } else if (filter?.kind && normalizedSlug) {
      rows = await storage
        .readonly('property_overrides')
        .getAllFromIndex('by-kind-slug', [filter.kind, normalizedSlug]);
    } else {
      rows = await storage.readonly('property_overrides').getAll();
    }
  } catch {
    try {
      rows = await storage.readonly('property_overrides').getAll();
    } catch {
      return [];
    }
  }
  return rows.filter((r) => {
    if (normalizedNotebookId && r.notebookId !== normalizedNotebookId) return false;
    if (filter?.kind && r.kind !== filter.kind) return false;
    if (normalizedSlug && r.slug.trim().toLowerCase() !== normalizedSlug) return false;
    return true;
  });
}

function deriveSourceScopes(context: PropertyResolutionContext): string[] {
  const scopes: string[] = [];
  const pushScope = (raw: string | undefined) => {
    if (!raw || !raw.trim()) return;
    if (raw.startsWith('feed:')) {
      if (!scopes.includes(raw)) scopes.push(raw);
      return;
    }
    if (isScopedNotebookId(raw)) {
      const scoped = raw.trim();
      if (!scopes.includes(scoped)) scopes.push(scoped);
      return;
    }
    const nb = toNotebookId(raw);
    if (
      nb === 'notebook/defaults' ||
      nb === GLOBAL_OVERRIDE_SCOPE ||
      nb === 'notebook/journal' ||
      nb === 'notebook/playground'
    ) {
      return;
    }
    if (!scopes.includes(nb)) scopes.push(nb);
  };

  if (context.note) {
    const feedId = context.note.provenance?.feedSourceId ?? context.note.feedSourceId;
    if (feedId && feedId !== 'core' && feedId !== 'local') {
      pushScope(`feed:${feedId}`);
    }
    if (context.note.provenance?.sourceNotebookId) {
      pushScope(context.note.provenance.sourceNotebookId);
    }
    for (const nb of notebooksOfItem(context.note)) {
      pushScope(nb);
    }
    const directNb = notebookOfItem(context.note);
    if (directNb) pushScope(directNb);
  }
  if (context.notebookId) pushScope(context.notebookId);
  return scopes;
}

export async function resolveScopedPropertyCatalog(
  storage: IStorage,
  context: PropertyResolutionContext = {},
): Promise<ResolvedScopedCatalog> {
  let allOverrides: ScopedPropertyOverride[] = [];
  try {
    allOverrides = await storage.readonly('property_overrides').getAll();
  } catch {
    // Optional store on lightweight mocks
  }

  let storedEfforts: IEffort[] = [];
  let storedEquipment: IEquipment[] = [];
  let storedTags: Tag[] = [];
  let storedTagTypes: TagTypeRecord[] = [];
  try {
    [storedEfforts, storedEquipment, storedTags, storedTagTypes] = await Promise.all([
      storage.readonly('efforts').getAll(),
      storage.readonly('equipment').getAll(),
      storage.readonly('tags').getAll(),
      storage.readonly('tag_types').getAll(),
    ]);
  } catch {
    // Partial mock fallback
  }

  const byScope = new Map<string, ScopedPropertyOverride[]>();
  for (const ov of allOverrides) {
    const arr = byScope.get(ov.notebookId) ?? [];
    arr.push(ov);
    byScope.set(ov.notebookId, arr);
  }

  const sourceScopes = deriveSourceScopes(context);
  const landingFeedStatus = new Map<string, boolean>();
  const notebookCandidates = sourceScopes.filter((s) => !s.startsWith('feed:'));
  if (notebookCandidates.length > 0) {
    try {
      const landings = await storage.readonly('notes').getMany(notebookCandidates);
      for (let i = 0; i < notebookCandidates.length; i++) {
        const landing = landings[i];
        if (landing && (landing.feedOrigin === 'feed' || landing.seedOrigin === 'seed')) {
          landingFeedStatus.set(notebookCandidates[i]!, true);
        }
      }
    } catch {
      // Optional on lightweight mocks
    }
  }

  const isFeedScope = (scope: string): boolean => {
    if (scope.startsWith('feed:')) return true;
    if (landingFeedStatus.get(scope)) return true;
    const rows = byScope.get(scope) ?? [];
    return rows.some((r) => r.seedOrigin === 'seed' || Boolean(r.feedSourceId));
  };

  const feedScopes: string[] = [];
  const userNotebookScopes: string[] = [];
  for (const scope of sourceScopes) {
    if (isFeedScope(scope)) {
      feedScopes.push(scope);
    } else {
      userNotebookScopes.push(scope);
    }
  }

  const explicitNb = context.notebookId ? resolveTargetOverrideScope(context.notebookId) : undefined;
  const effectiveMode = normalizePropertyInheritanceMode(context.mode);

  let orderedScopes: string[];
  if (explicitNb === 'notebook/defaults') {
    orderedScopes = ['notebook/defaults'];
  } else if (effectiveMode === 'notebook-first' && (feedScopes.length > 0 || userNotebookScopes.length > 0)) {
    orderedScopes = ['notebook/defaults', GLOBAL_OVERRIDE_SCOPE, ...feedScopes, ...userNotebookScopes];
  } else {
    orderedScopes = ['notebook/defaults', ...feedScopes, ...userNotebookScopes, GLOBAL_OVERRIDE_SCOPE];
  }

  const effortsBySlug = new Map<string, IEffort>();
  const equipmentBySlug = new Map<string, IEquipment>();
  const tagsBySlug = new Map<string, Tag>();
  const tagTypesByName = new Map<string, TagTypeRecord>();
  const originByKey = new Map<string, string>();
  const layersByKey = new Map<string, PropertyLayerEntry[]>();

  const pushLayer = (key: string, entry: Omit<PropertyLayerEntry, 'active'>) => {
    const arr = layersByKey.get(key) ?? [];
    const existingIdx = arr.findIndex((item) => item.scope === entry.scope);
    const fullEntry: PropertyLayerEntry = { ...entry, active: false };
    if (existingIdx >= 0) {
      arr[existingIdx] = fullEntry;
    } else {
      arr.push(fullEntry);
    }
    layersByKey.set(key, arr);
  };

  // Layer 0: core bundled primitives (`notebook/defaults`)
  for (const eff of storedEfforts) {
    if (eff.registrySource === 'bundled' && (!eff.sourceId || eff.sourceId === 'core' || eff.sourceId === 'efforts')) {
      effortsBySlug.set(eff.slug, eff);
      originByKey.set(`effort:${eff.slug}`, 'notebook/defaults');
      pushLayer(`effort:${eff.slug}`, {
        scope: 'notebook/defaults',
        tier: 'default',
        kind: 'effort',
        slug: eff.slug,
        label: eff.label || eff.slug,
        rawContent: effortToMarkdown(eff),
        readOnly: true,
        ...(eff.ownerNoteId ? { ownerNoteId: eff.ownerNoteId } : {}),
      });
    }
  }
  for (const eq of storedEquipment) {
    if (eq.registrySource === 'bundled' && (!eq.sourceId || eq.sourceId === 'core' || eq.sourceId === 'equipment')) {
      equipmentBySlug.set(eq.slug, eq);
      originByKey.set(`equipment:${eq.slug}`, 'notebook/defaults');
      pushLayer(`equipment:${eq.slug}`, {
        scope: 'notebook/defaults',
        tier: 'default',
        kind: 'equipment',
        slug: eq.slug,
        label: eq.label || eq.slug,
        rawContent: equipmentToMarkdown(eq),
        readOnly: true,
        ...(eq.ownerNoteId ? { ownerNoteId: eq.ownerNoteId } : {}),
      });
    }
  }
  for (const t of storedTags) {
    tagsBySlug.set(t.label, t);
    originByKey.set(`tag:${t.label}`, 'notebook/defaults');
    pushLayer(`tag:${t.label}`, {
      scope: 'notebook/defaults',
      tier: 'default',
      kind: 'tag',
      slug: t.label,
      label: t.label,
      rawContent: tagToMarkdown(t),
      readOnly: true,
    });
  }
  for (const tt of storedTagTypes) {
    tagTypesByName.set(tt.name, tt);
    originByKey.set(`tag-type:${tt.name}`, 'notebook/defaults');
    pushLayer(`tag-type:${tt.name}`, {
      scope: 'notebook/defaults',
      tier: 'default',
      kind: 'tag-type',
      slug: tt.name,
      label: tt.label || tt.name,
      rawContent: tagTypeToMarkdown(tt),
      readOnly: true,
    });
  }

  // Standalone user-created `-custom` / standalone definitions in global stores when `notebook/custom` is active
  const includeGlobalUserDefinitions = orderedScopes.includes(GLOBAL_OVERRIDE_SCOPE);
  const ownerRawContentById = new Map<string, string>();
  if (includeGlobalUserDefinitions) {
    const ownerIds = new Set<string>();
    for (const eff of storedEfforts) {
      if (eff.registrySource === 'user') {
        ownerIds.add(eff.ownerNoteId ?? `effort/${eff.slug}`);
      }
    }
    for (const eq of storedEquipment) {
      if (eq.registrySource === 'user') {
        ownerIds.add(eq.ownerNoteId ?? `equipment/${eq.slug}`);
      }
    }
    if (ownerIds.size > 0) {
      const requestedIds = [...ownerIds];
      try {
        const ownerNotes = await storage.readonly('notes').getMany(requestedIds);
        for (let i = 0; i < requestedIds.length; i++) {
          const note = ownerNotes[i];
          if (note && typeof note.rawContent === 'string') {
            ownerRawContentById.set(requestedIds[i]!, note.rawContent);
          }
        }
      } catch {
        // Optional on lightweight mocks
      }
    }
  }

  const pushGlobalUserDefinitions = () => {
    for (const eff of storedEfforts) {
      if (eff.registrySource === 'user' && !effortsBySlug.has(eff.slug)) {
        const ownerNoteId = eff.ownerNoteId ?? `effort/${eff.slug}`;
        const rawContent = ownerRawContentById.get(ownerNoteId) ?? effortToMarkdown(eff);
        effortsBySlug.set(eff.slug, eff);
        originByKey.set(`effort:${eff.slug}`, GLOBAL_OVERRIDE_SCOPE);
        pushLayer(`effort:${eff.slug}`, {
          scope: GLOBAL_OVERRIDE_SCOPE,
          tier: 'global',
          kind: 'effort',
          slug: eff.slug,
          label: eff.label || eff.slug,
          rawContent,
          readOnly: false,
          ...(eff.ownerNoteId ? { ownerNoteId: eff.ownerNoteId } : {}),
        });
      }
    }
    for (const eq of storedEquipment) {
      if (eq.registrySource === 'user' && !equipmentBySlug.has(eq.slug)) {
        const ownerNoteId = eq.ownerNoteId ?? `equipment/${eq.slug}`;
        const rawContent = ownerRawContentById.get(ownerNoteId) ?? equipmentToMarkdown(eq);
        equipmentBySlug.set(eq.slug, eq);
        originByKey.set(`equipment:${eq.slug}`, GLOBAL_OVERRIDE_SCOPE);
        pushLayer(`equipment:${eq.slug}`, {
          scope: GLOBAL_OVERRIDE_SCOPE,
          tier: 'global',
          kind: 'equipment',
          slug: eq.slug,
          label: eq.label || eq.slug,
          rawContent,
          readOnly: false,
          ...(eq.ownerNoteId ? { ownerNoteId: eq.ownerNoteId } : {}),
        });
      }
    }
  };

  if (includeGlobalUserDefinitions && effectiveMode === 'notebook-first') {
    pushGlobalUserDefinitions();
  }

  const tierForScope = (scope: string): PropertyLayerTier => {
    if (scope === 'notebook/defaults') return 'default';
    if (scope === GLOBAL_OVERRIDE_SCOPE) return 'global';
    if (isFeedScope(scope)) return 'feed-notebook';
    return 'user-notebook';
  };

  for (const scope of orderedScopes) {
    if (scope === 'notebook/defaults') {
      const defaultRows = byScope.get('notebook/defaults') ?? [];
      for (const row of defaultRows) {
        const key = `${row.kind}:${row.slug}`;
        if (row.kind === 'effort') {
          const eff = (row.payload as unknown as IEffort | undefined) ?? documentToEffort(row.rawContent).effort;
          effortsBySlug.set(row.slug, { ...eff, slug: row.slug });
          originByKey.set(key, 'notebook/defaults');
        } else if (row.kind === 'equipment') {
          const eq = (row.payload as unknown as IEquipment | undefined) ?? documentToEquipment(row.rawContent).equipment;
          equipmentBySlug.set(row.slug, { ...eq, slug: row.slug });
          originByKey.set(key, 'notebook/defaults');
        } else if (row.kind === 'tag' && row.payload) {
          tagsBySlug.set(row.slug, row.payload as unknown as Tag);
          originByKey.set(key, 'notebook/defaults');
        } else if (row.kind === 'tag-type' && row.payload) {
          tagTypesByName.set(row.slug, row.payload as unknown as TagTypeRecord);
          originByKey.set(key, 'notebook/defaults');
        }
        pushLayer(key, {
          scope: 'notebook/defaults',
          tier: 'default',
          kind: row.kind,
          slug: row.slug,
          label: row.label || row.slug,
          rawContent: row.rawContent,
          readOnly: true,
          ...(row.ownerNoteId ? { ownerNoteId: row.ownerNoteId } : {}),
        });
      }
      continue;
    }

    const rows = byScope.get(scope) ?? [];
    const tier = tierForScope(scope);
    const readOnly = tier === 'feed-notebook' || tier === 'default';
    for (const row of rows) {
      const key = `${row.kind}:${row.slug}`;
      if (row.kind === 'effort') {
        const eff = (row.payload as unknown as IEffort | undefined) ?? documentToEffort(row.rawContent).effort;
        effortsBySlug.set(row.slug, { ...eff, slug: row.slug });
        originByKey.set(key, scope);
        pushLayer(key, {
          scope,
          tier,
          kind: 'effort',
          slug: row.slug,
          label: row.label || eff.label || row.slug,
          rawContent: row.rawContent,
          readOnly,
          ...(row.feedSourceId ? { feedSourceId: row.feedSourceId } : {}),
          ...(row.ownerNoteId ? { ownerNoteId: row.ownerNoteId } : {}),
        });
      } else if (row.kind === 'equipment') {
        const eq = (row.payload as unknown as IEquipment | undefined) ?? documentToEquipment(row.rawContent).equipment;
        equipmentBySlug.set(row.slug, { ...eq, slug: row.slug });
        originByKey.set(key, scope);
        pushLayer(key, {
          scope,
          tier,
          kind: 'equipment',
          slug: row.slug,
          label: row.label || eq.label || row.slug,
          rawContent: row.rawContent,
          readOnly,
          ...(row.feedSourceId ? { feedSourceId: row.feedSourceId } : {}),
          ...(row.ownerNoteId ? { ownerNoteId: row.ownerNoteId } : {}),
        });
      } else if (row.kind === 'tag') {
        const tag =
          (row.payload as unknown as Tag | undefined) ??
          (() => {
            const parsed = documentToTag(row.rawContent, 'tag');
            const resolvedCat = parsed.tag.category || 'tag';
            return {
              id: parsed.tag.id || row.ownerNoteId || `tag:${row.slug}`,
              label: row.slug,
              ...(resolvedCat !== 'tag' ? { type: resolvedCat } : {}),
              contributions: contributionsFromParsedTag(parsed.tag),
              createdAt: row.updatedAt,
            } satisfies Tag;
          })();
        tagsBySlug.set(row.slug, tag);
        originByKey.set(key, scope);
        pushLayer(key, {
          scope,
          tier,
          kind: 'tag',
          slug: row.slug,
          label: row.label || row.slug,
          rawContent: row.rawContent,
          readOnly,
          ...(row.feedSourceId ? { feedSourceId: row.feedSourceId } : {}),
          ...(row.ownerNoteId ? { ownerNoteId: row.ownerNoteId } : {}),
        });
      } else if (row.kind === 'tag-type') {
        const tt =
          (row.payload as unknown as TagTypeRecord | undefined) ??
          (() => {
            const parsed = documentToTag(row.rawContent, 'tag');
            const fm = readFrontmatterMeta(row.rawContent);
            const contributions = contributionsFromParsedTag(parsed.tag);
            return {
              id: row.ownerNoteId || `tag-type:${row.slug}`,
              name: row.slug,
              label: row.label || row.slug,
              ...(typeof fm['color'] === 'string' && fm['color'].trim() ? { color: fm['color'].trim() } : {}),
              ...(contributions.length > 0 ? { contributions } : {}),
              createdAt: row.updatedAt,
            } satisfies TagTypeRecord;
          })();
        tagTypesByName.set(row.slug, tt);
        originByKey.set(key, scope);
        pushLayer(key, {
          scope,
          tier,
          kind: 'tag-type',
          slug: row.slug,
          label: row.label || tt.label || row.slug,
          rawContent: row.rawContent,
          readOnly,
          ...(row.feedSourceId ? { feedSourceId: row.feedSourceId } : {}),
          ...(row.ownerNoteId ? { ownerNoteId: row.ownerNoteId } : {}),
        });
      }
    }
  }

  if (includeGlobalUserDefinitions && effectiveMode === 'global-first') {
    pushGlobalUserDefinitions();
  }

  const shadowedByKey = new Map<string, string[]>();
  for (const [key, entries] of layersByKey.entries()) {
    const winningScope = originByKey.get(key);
    if (!winningScope || entries.length === 0) continue;
    const shadowed: string[] = [];
    for (const entry of entries) {
      entry.active = entry.scope === winningScope;
      if (!entry.active && entry.scope !== 'notebook/defaults') {
        shadowed.push(entry.scope);
      }
    }
    if (shadowed.length > 0) {
      shadowedByKey.set(key, shadowed);
    }
  }

  const efforts = [...effortsBySlug.values()];
  const equipment = [...equipmentBySlug.values()];
  const tags = [...tagsBySlug.values()];
  const tagTypes = [...tagTypesByName.values()];

  const tagDefs: TagDefinition[] = [
    ...categoryDefinitionsFrom(tagTypes),
    ...buildTagDefinitions(tags, tagTypes),
  ];

  return {
    efforts,
    equipment,
    tags,
    tagTypes,
    referenceIndex: createReferenceIndex({ efforts, equipment }),
    tagIndex: createTagIndex(tagDefs),
    originByKey,
    layersByKey,
    shadowedByKey,
  };
}

/**
 * Promote any Global (`notebook/custom`) Property Note overrides referenced by a
 * publishable user Notebook directly into that Notebook's `property_overrides`
 * scope, returning the Notebook's complete override rows for Feed emission.
 */
export async function promoteReferencedOverridesToNotebook(
  storage: IStorage,
  input: {
    notebookId: string;
    effortSlugs?: Iterable<string>;
    equipmentSlugs?: Iterable<string>;
    tagSlugs?: Iterable<string>;
  },
): Promise<ScopedPropertyOverride[]> {
  const targetNb: NotebookId = toNotebookId(input.notebookId);
  if (isNonPublishableNotebook(targetNb)) return [];

  let customOverrides: ScopedPropertyOverride[];
  let existingNbOverrides: ScopedPropertyOverride[];
  try {
    [customOverrides, existingNbOverrides] = await Promise.all([
      storage.readonly('property_overrides').getAllFromIndex('by-notebook', GLOBAL_OVERRIDE_SCOPE),
      storage.readonly('property_overrides').getAllFromIndex('by-notebook', targetNb),
    ]);
  } catch {
    return [];
  }

  const existingByKey = new Map(existingNbOverrides.map((o) => [`${o.kind}:${o.slug}`, o]));
  const customByKey = new Map(customOverrides.map((o) => [`${o.kind}:${o.slug}`, o]));
  const wantedKeys = new Set<string>();
  for (const s of input.effortSlugs ?? []) wantedKeys.add(`effort:${s}`);
  for (const s of input.equipmentSlugs ?? []) wantedKeys.add(`equipment:${s}`);
  for (const s of input.tagSlugs ?? []) wantedKeys.add(`tag:${s}`);

  const toWrite: ScopedPropertyOverride[] = [];
  const now = Date.now();
  for (const key of wantedKeys) {
    if (existingByKey.has(key)) continue;
    const fromCustom = customByKey.get(key);
    if (!fromCustom) continue;
    const promoted: ScopedPropertyOverride = {
      ...fromCustom,
      id: makeScopedOverrideId(targetNb, fromCustom.kind, fromCustom.slug),
      notebookId: targetNb,
      updatedAt: now,
    };
    toWrite.push(promoted);
    existingByKey.set(key, promoted);
  }

  if (toWrite.length > 0) {
    await storage.transaction(['property_overrides'], 'readwrite', async (tx) => {
      await tx.readwrite('property_overrides').putMany(toWrite);
    });
  }

  return [...existingByKey.values()];
}

const FRONTMATTER_TAG_KEYS = [
  'tags',
  'category',
  'domain',
  'format',
  'equipment',
  'quality',
  'intent',
  'discipline',
  'intensity',
  'sound',
] as const;

/**
 * Assemble `CreateAnalyticsEngineOptions` for a workout run from the Note's
 * frontmatter (`metrics.*` / `summaries.*` / `widgets.*` + authored tags) and
 * its resolved Notebook-scoped Property catalog (`tagIndex`, `referenceIndex`,
 * and overridden `efforts`).
 */
export function buildAnalyticsOptionsForNote(
  noteRawContent: string | undefined,
  catalog: ResolvedScopedCatalog | undefined,
  overrides?: CreateAnalyticsEngineOptions,
): CreateAnalyticsEngineOptions {
  const tags = overrides?.tags ?? catalog?.tagIndex;
  const references = overrides?.references ?? catalog?.referenceIndex;

  let effortResolver = overrides?.effortResolver;
  if (!effortResolver && catalog && catalog.efforts.length > 0) {
    const registry = new InMemoryEffortRegistry();
    registry.seed(bundledEfforts);
    registry.seed(catalog.efforts);
    effortResolver = new EffortResolver(registry);
  }

  const propertySources: PropertyRuleInput[] = [];
  const activeTags: string[] = [];

  if (noteRawContent && noteRawContent.trimStart().startsWith('---')) {
    const { meta } = parseFrontmatter(noteRawContent);
    const noteSource = extractPropertyRulesFromMeta(meta, 'note', 'note-frontmatter');
    if (
      Object.keys(noteSource.metrics ?? {}).length > 0 ||
      Object.keys(noteSource.summaries ?? {}).length > 0 ||
      Object.keys(noteSource.widgets ?? {}).length > 0
    ) {
      propertySources.push(noteSource);
    }
    if (tags) {
      for (const key of FRONTMATTER_TAG_KEYS) {
        const raw = meta[key];
        const values = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
        for (const item of values) {
          const slug = String(item).trim();
          if (slug && tags.resolve(slug) && !activeTags.includes(slug)) {
            activeTags.push(slug);
          }
        }
      }
    }
  }

  if (overrides?.propertySources?.length) {
    propertySources.push(...overrides.propertySources);
  }
  for (const slug of overrides?.activeTags ?? []) {
    if (slug && !activeTags.includes(slug)) {
      activeTags.push(slug);
    }
  }

  return {
    ...(effortResolver ? { effortResolver } : {}),
    ...(references ? { references } : {}),
    ...(tags ? { tags } : {}),
    ...(activeTags.length > 0 ? { activeTags } : {}),
    ...(propertySources.length > 0 ? { propertySources } : {}),
    ...(overrides?.userProfile ? { userProfile: overrides.userProfile } : {}),
    ...(overrides?.calcs ? { calcs: overrides.calcs } : {}),
  };
}
