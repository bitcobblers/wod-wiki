import { z } from 'zod';
import { patchFrontmatterProperty } from '@bitcobblers/wod-wiki-core';
import { bundledEfforts, type IEffort } from '@bitcobblers/wod-wiki-lang';
import { effortToMarkdown, equipmentToMarkdown, readFrontmatterMeta } from '../../exchange';
import {
  getNotebookRulePrecedence,
  resolveScopedPropertyCatalog,
  saveScopedPropertyOverride,
  type CanonicalPropertyInheritanceMode,
} from '../../notebook/propertyInheritance';
import { defineAgentTool } from '../types';

const catalogLookupInputSchema = z.strictObject({
  kind: z
    .enum(['effort', 'equipment', 'tag', 'tag-type'])
    .describe('Catalog family to search or inspect.'),
  search: z.string().optional().describe('Case-insensitive slug, label, or alias filter.'),
  slug: z.string().optional().describe('Exact canonical slug/name to look up.'),
  notebookId: z
    .string()
    .optional()
    .describe('Optional Notebook scope for 4-layer property inheritance resolution.'),
  mode: z
    .enum(['global-first', 'notebook-first'])
    .optional()
    .describe('Precedence rule: "global-first" (default, My Global Overrides win) or "notebook-first" (author notebook rules win over global overrides).'),
  limit: z.number().int().min(1).max(250).optional().describe('Max entries to return (default 50).'),
});

export const wodCatalogLookupTool = defineAgentTool({
  name: 'wod_catalog_lookup',
  title: 'Lookup Efforts, Equipment & Tags',
  description:
    'Search or inspect the Effort movement registry, Equipment catalog, Tags, and Tag Categories with 4-layer override precedence (`notebook/defaults` -> Subscribed Feed -> User Notebook -> `notebook/custom` Global Personal Override).',
  tier: 0,
  domain: 'catalog',
  annotations: {
    title: 'Lookup Catalog',
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  inputSchema: catalogLookupInputSchema,
  cliEquivalent: 'wod catalog <efforts|equipment|tags> --json',
  async execute(args, ctx) {
    const effectiveMode: CanonicalPropertyInheritanceMode =
      args.mode ?? (args.notebookId ? await getNotebookRulePrecedence(ctx.storage, args.notebookId) : 'global-first');
    const resolved = await resolveScopedPropertyCatalog(ctx.storage, {
      ...(args.notebookId ? { notebookId: args.notebookId } : {}),
      mode: effectiveMode,
    });
    const limit = args.limit ?? 50;
    const q = args.search?.trim().toLowerCase();
    const exactSlug = args.slug?.trim().toLowerCase();

    if (args.kind === 'effort') {
      const merged = new Map<string, IEffort>();
      for (const eff of bundledEfforts) merged.set(eff.slug, eff);
      for (const eff of resolved.efforts) merged.set(eff.slug, eff);

      const items = [...merged.values()].filter((e) => {
        if (exactSlug) return e.slug.toLowerCase() === exactSlug;
        if (!q) return true;
        return (
          e.slug.toLowerCase().includes(q) ||
          e.label.toLowerCase().includes(q) ||
          (e.aliases ?? []).some((a) => a.toLowerCase().includes(q))
        );
      });

      return {
        kind: 'effort' as const,
        rulePrecedence: effectiveMode,
        totalCount: items.length,
        items: items.slice(0, limit).map((e) => {
          const key = `effort:${e.slug}`;
          return {
            slug: e.slug,
            label: e.label,
            aliases: e.aliases ?? [],
            met: e.baseAttributes?.met,
            scope: resolved.originByKey.get(key) ?? 'notebook/defaults',
            layers: resolved.layersByKey.get(key) ?? [],
            shadowedScopes: resolved.shadowedByKey.get(key) ?? [],
            ...(exactSlug ? { markdown: effortToMarkdown(e) } : {}),
          };
        }),
      };
    }

    if (args.kind === 'equipment') {
      const items = resolved.equipment.filter((eq) => {
        if (exactSlug) return eq.slug.toLowerCase() === exactSlug;
        if (!q) return true;
        return (
          eq.slug.toLowerCase().includes(q) ||
          eq.label.toLowerCase().includes(q) ||
          (eq.aliases ?? []).some((a) => a.toLowerCase().includes(q))
        );
      });

      return {
        kind: 'equipment' as const,
        rulePrecedence: effectiveMode,
        totalCount: items.length,
        items: items.slice(0, limit).map((eq) => {
          const key = `equipment:${eq.slug}`;
          return {
            slug: eq.slug,
            label: eq.label,
            aliases: eq.aliases ?? [],
            scope: resolved.originByKey.get(key) ?? 'notebook/defaults',
            layers: resolved.layersByKey.get(key) ?? [],
            shadowedScopes: resolved.shadowedByKey.get(key) ?? [],
            ...(exactSlug ? { markdown: equipmentToMarkdown(eq) } : {}),
          };
        }),
      };
    }

    if (args.kind === 'tag') {
      const items = resolved.tags.filter((t) => {
        if (exactSlug) return t.label.toLowerCase() === exactSlug;
        if (!q) return true;
        return (
          t.label.toLowerCase().includes(q) ||
          (t.type ?? '').toLowerCase().includes(q)
        );
      });

      return {
        kind: 'tag' as const,
        rulePrecedence: effectiveMode,
        totalCount: items.length,
        items: items.slice(0, limit).map((t) => {
          const key = `tag:${t.label}`;
          return {
            id: t.id,
            label: t.label,
            type: t.type ?? 'general',
            contributions: t.contributions ?? [],
            scope: resolved.originByKey.get(key) ?? 'notebook/defaults',
            layers: resolved.layersByKey.get(key) ?? [],
            shadowedScopes: resolved.shadowedByKey.get(key) ?? [],
          };
        }),
      };
    }

    const items = resolved.tagTypes.filter((tt) => {
      if (exactSlug) return tt.name.toLowerCase() === exactSlug;
      if (!q) return true;
      return tt.name.toLowerCase().includes(q) || tt.label.toLowerCase().includes(q);
    });

    return {
      kind: 'tag-type' as const,
      rulePrecedence: effectiveMode,
      totalCount: items.length,
      items: items.slice(0, limit).map((tt) => {
        const key = `tag-type:${tt.name}`;
        return {
          ...tt,
          scope: resolved.originByKey.get(key) ?? 'notebook/defaults',
          layers: resolved.layersByKey.get(key) ?? [],
          shadowedScopes: resolved.shadowedByKey.get(key) ?? [],
        };
      }),
    };
  },
});

const catalogUpsertInputSchema = z.strictObject({
  kind: z
    .enum(['effort', 'equipment', 'tag', 'tag-type'])
    .describe('Property definition family to create or override.'),
  slug: z.string().min(1).describe('Canonical kebab-case slug (e.g. "kettlebell-swing", "barbell").'),
  label: z.string().optional().describe('Human-readable display label.'),
  targetNotebookId: z
    .string()
    .optional()
    .describe('Target Notebook scope: defaults to "global" ("notebook/custom", Global Personal Override across all notebooks) or a writable user Notebook.'),
  markdown: z
    .string()
    .optional()
    .describe('Full Property Note Markdown with YAML frontmatter. If omitted, synthesized from structured fields below.'),
  met: z.number().positive().optional().describe('MET metabolic equivalent (for kind="effort", default 5.0).'),
  discipline: z
    .string()
    .optional()
    .describe('Movement discipline when kind="effort" (e.g. "strength", "rowing", "gymnastics").'),
  aliases: z.array(z.string()).optional().describe('Optional movement/equipment aliases.'),
  category: z.string().optional().describe('Tag category when kind="tag" (e.g. "equipment", "quality", "format").'),
  color: z.string().optional().describe('Hex color when kind="tag-type" (e.g. "#10b981").'),
});

function hasNestedMet(lines: readonly string[], sectionKey: 'baseAttributes' | 'metrics'): boolean {
  const headerRe = new RegExp(`^${sectionKey}:\\s*(?:#.*)?$`);
  const start = lines.findIndex((l) => headerRe.test(l));
  if (start === -1) return false;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\S/.test(line)) break;
    if (/^\s+met\s*:\s*\S/.test(line)) return true;
  }
  return false;
}

function mergeMarkdownWithArgs(args: z.infer<typeof catalogUpsertInputSchema>): string {
  const cleanSlug = args.slug.trim().toLowerCase();
  let doc = args.markdown!;
  const fm = readFrontmatterMeta(doc);

  const currentSlug = typeof fm['slug'] === 'string' ? fm['slug'].trim().toLowerCase() : '';
  if (!currentSlug || currentSlug !== cleanSlug) {
    doc = patchFrontmatterProperty(doc, ['slug'], cleanSlug);
  }

  const explicitLabel = args.label?.trim();
  const currentLabel = typeof fm['label'] === 'string' ? fm['label'].trim() : '';
  if (explicitLabel) {
    doc = patchFrontmatterProperty(doc, ['label'], explicitLabel);
  } else if (!currentLabel) {
    doc = patchFrontmatterProperty(doc, ['label'], cleanSlug);
  }

  if (args.aliases !== undefined) {
    doc = patchFrontmatterProperty(doc, ['aliases'], args.aliases);
  }

  if (args.kind === 'effort') {
    if (args.discipline?.trim()) {
      doc = patchFrontmatterProperty(doc, ['discipline'], args.discipline.trim().toLowerCase());
    }
    const fmAfter = readFrontmatterMeta(doc);
    const blockMatch = doc.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const fmLines = blockMatch ? blockMatch[1].split(/\r?\n/) : [];
    const hasFlatMetricsMet = fmAfter['metrics.met'] !== undefined && String(fmAfter['metrics.met']).trim() !== '';
    const hasNestedMetricsMet = hasNestedMet(fmLines, 'metrics');
    const hasNestedBaseMet = hasNestedMet(fmLines, 'baseAttributes');
    const topMetRaw = fmAfter['met'];
    const hasTopMet = typeof topMetRaw === 'string' && topMetRaw.trim() !== '';

    if (args.met !== undefined) {
      if (hasFlatMetricsMet) {
        doc = patchFrontmatterProperty(doc, ['metrics.met'], args.met);
      } else if (hasNestedMetricsMet) {
        doc = patchFrontmatterProperty(doc, ['metrics', 'met'], args.met);
      } else {
        doc = patchFrontmatterProperty(doc, ['baseAttributes', 'met'], args.met);
      }
      if (hasTopMet) {
        doc = patchFrontmatterProperty(doc, ['met'], null);
      }
    } else if (!hasFlatMetricsMet && !hasNestedMetricsMet && !hasNestedBaseMet) {
      if (hasTopMet) {
        const parsedTopMet = Number(topMetRaw);
        if (Number.isFinite(parsedTopMet) && parsedTopMet > 0) {
          doc = patchFrontmatterProperty(doc, ['baseAttributes', 'met'], parsedTopMet);
          doc = patchFrontmatterProperty(doc, ['met'], null);
        }
      } else {
        doc = patchFrontmatterProperty(doc, ['baseAttributes', 'met'], 5.0);
      }
    }
  } else if (args.kind === 'equipment') {
    const fmType = typeof fm['type'] === 'string' ? fm['type'].trim() : '';
    if (!fmType) {
      doc = patchFrontmatterProperty(doc, ['type'], 'equipment');
    }
  } else if (args.kind === 'tag') {
    const fmType = typeof fm['type'] === 'string' ? fm['type'].trim() : '';
    if (!fmType) {
      doc = patchFrontmatterProperty(doc, ['type'], 'tag');
    }
    const fmCat = typeof fm['category'] === 'string' ? fm['category'].trim() : '';
    if (args.category?.trim()) {
      doc = patchFrontmatterProperty(doc, ['category'], args.category.trim());
    } else if (!fmCat) {
      doc = patchFrontmatterProperty(doc, ['category'], 'general');
    }
  } else {
    const fmType = typeof fm['type'] === 'string' ? fm['type'].trim() : '';
    if (!fmType) {
      doc = patchFrontmatterProperty(doc, ['type'], 'tag-type');
    }
    const fmColor = typeof fm['color'] === 'string' ? fm['color'].trim() : '';
    if (args.color?.trim()) {
      doc = patchFrontmatterProperty(doc, ['color'], args.color.trim());
    } else if (!fmColor) {
      doc = patchFrontmatterProperty(doc, ['color'], '#6366f1');
    }
  }

  return doc;
}

function synthesizePropertyMarkdown(args: z.infer<typeof catalogUpsertInputSchema>): string {
  if (args.markdown?.trim()) return mergeMarkdownWithArgs(args);
  const slug = args.slug.trim().toLowerCase();
  const label = args.label?.trim() || slug;
  const aliasesYaml =
    args.aliases && args.aliases.length > 0
      ? `\naliases:\n${args.aliases.map((a) => `  - ${JSON.stringify(a)}`).join('\n')}`
      : '';

  if (args.kind === 'effort') {
    const met = args.met ?? 5.0;
    const disciplineLine = args.discipline?.trim()
      ? `\ndiscipline: ${args.discipline.trim().toLowerCase()}`
      : '';
    return `---\nid: effort-${slug}\nslug: ${slug}\nlabel: ${JSON.stringify(label)}${aliasesYaml}${disciplineLine}\nbaseAttributes:\n  met: ${met}\n---\n\n# ${label}\n`;
  }
  if (args.kind === 'equipment') {
    return `---\ntype: equipment\nid: equipment-${slug}\nslug: ${slug}\nlabel: ${JSON.stringify(label)}${aliasesYaml}\n---\n\n# ${label}\n`;
  }
  if (args.kind === 'tag') {
    const cat = args.category ?? 'general';
    return `---\ntype: tag\nid: tag-${slug}\nslug: ${slug}\nlabel: ${JSON.stringify(label)}\ncategory: ${cat}\n---\n\n# ${label}\n`;
  }
  const color = args.color ?? '#6366f1';
  return `---\ntype: tag-type\nid: type-${slug}\nslug: ${slug}\nlabel: ${JSON.stringify(label)}\ncolor: ${JSON.stringify(color)}\n---\n\n# ${label}\n`;
}

export const wodCatalogUpsertTool = defineAgentTool({
  name: 'wod_catalog_upsert',
  title: 'Save Effort, Equipment, or Tag Property Note',
  description:
    'Create or update a Scoped Property Override (`effort`, `equipment`, `tag`, or `tag-type`) in `"global"` (`notebook/custom`, Global Personal Override) or a writable user Notebook.',
  tier: 1,
  domain: 'catalog',
  annotations: {
    title: 'Save Catalog Property',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  inputSchema: catalogUpsertInputSchema,
  cliEquivalent: 'wod catalog save <kind> <file|-> --json',
  async execute(args, ctx) {
    const rawContent = synthesizePropertyMarkdown(args);
    const saved = await saveScopedPropertyOverride(ctx.storage, {
      targetNotebookId: args.targetNotebookId ?? 'notebook/custom',
      kind: args.kind,
      slug: args.slug,
      rawContent,
      title: args.label,
      category: args.category,
    });
    await ctx.onMutated?.([
      'notes',
      'block_revisions',
      'property_overrides',
      'efforts',
      'equipment',
      'tags',
      'tag_types',
    ]);
    return {
      id: saved.id,
      kind: saved.kind,
      slug: saved.slug,
      label: saved.label,
      notebookId: saved.notebookId,
      ownerNoteId: saved.ownerNoteId,
    };
  },
});

export const CATALOG_AGENT_TOOLS = [wodCatalogLookupTool, wodCatalogUpsertTool] as const;
