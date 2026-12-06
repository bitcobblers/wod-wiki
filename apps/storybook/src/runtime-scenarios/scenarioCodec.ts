/**
 * Browser-safe codec for loading and exporting unified `.scenario.md` specs
 * (and legacy runtime `.md` fixtures during migration) inside Storybook's
 * stateless RuntimeScenarioBuilder.
 *
 * Wraps `parseRuntimeScenarioMarkdown` and `formatRuntimeScenarioMarkdown`
 * from `@bitcobblers/wod-wiki-engine` while gracefully handling unified-only
 * frontmatter (`capability`, `match`, `withoutDialects`, `startedAt`) and
 * unified-only sections (`## Expect Parse`, `## Expect Errors`, `## Queries`,
 * `## Lifecycle`) as well as parse-only fixtures that omit `## Timeline`.
 */
import {
  formatRuntimeScenarioMarkdown,
  parseRuntimeScenarioMarkdown,
  type RuntimeScenario,
} from '@bitcobblers/wod-wiki-engine';

export type UnifiedScenarioCapability =
  | 'language'
  | 'protocols'
  | 'analytics'
  | 'queries'
  | 'lifecycle';

export interface ExtraScenarioSection {
  name: string;
  body: string;
}

export interface UnifiedScenarioMeta {
  capability?: UnifiedScenarioCapability;
  match?: 'closed' | 'subset';
  withoutDialects?: boolean;
  startedAt?: string;
  extraSections: ExtraScenarioSection[];
}

export interface ParsedBuilderScenario {
  runtime: RuntimeScenario;
  hasTimeline: boolean;
  meta: UnifiedScenarioMeta;
}

export interface ScenarioPresetEntry {
  id: string;
  file: string;
  sourcePath: string;
  capability: UnifiedScenarioCapability | 'runtime';
  sourceKind: 'unified' | 'legacy';
  parsed: ParsedBuilderScenario;
}

const CORE_FRONTMATTER_KEYS = new Set([
  'title',
  'description',
  'dialect',
  'sport',
  'tags',
  'vo2max',
]);

const VALID_CAPABILITIES = new Set<UnifiedScenarioCapability>([
  'language',
  'protocols',
  'analytics',
  'queries',
  'lifecycle',
]);

const UNIFIED_ONLY_SECTIONS = new Set([
  'Expect Parse',
  'Expect Errors',
  'Queries',
  'Lifecycle',
]);

const CAPABILITY_ORDER: Record<UnifiedScenarioCapability | 'runtime', number> = {
  protocols: 0,
  analytics: 1,
  queries: 2,
  language: 3,
  lifecycle: 4,
  runtime: 5,
};

interface SectionSlice {
  name: string;
  start: number;
  end: number;
}

function splitSections(lines: string[], bodyStart: number): SectionSlice[] {
  const headers: Array<{ name: string; start: number }> = [];
  for (let i = bodyStart; i < lines.length; i++) {
    const m = lines[i]?.match(/^##\s+(.+)$/);
    if (m) {
      headers.push({ name: m[1].trim(), start: i });
    }
  }
  return headers.map((h, idx) => ({
    name: h.name,
    start: h.start,
    end: idx + 1 < headers.length ? headers[idx + 1].start : lines.length,
  }));
}

/**
 * Parse a unified `.scenario.md` or legacy runtime `.md` fixture so it can be
 * loaded into `RuntimeScenarioBuilder` for visual MockClock stepping and inspection.
 */
export function parseScenarioForBuilder(raw: string, file = '<inline>'): ParsedBuilderScenario {
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');

  if (lines[0]?.trim() !== '---') {
    const runtime = parseRuntimeScenarioMarkdown(normalized, file);
    return {
      runtime,
      hasTimeline: true,
      meta: { extraSections: [] },
    };
  }

  let fmEnd = -1;
  const extraFm: Record<string, string> = {};
  const coreFmLines: string[] = ['---'];

  for (let i = 1; i < lines.length; i++) {
    if (lines[i]?.trim() === '---') {
      fmEnd = i;
      coreFmLines.push('---');
      break;
    }
    const kv = lines[i]?.match(/^([a-zA-Z0-9]+):\s*(.*)$/);
    if (kv && !CORE_FRONTMATTER_KEYS.has(kv[1])) {
      extraFm[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '');
    } else {
      coreFmLines.push(lines[i] ?? '');
    }
  }

  if (fmEnd === -1) {
    const runtime = parseRuntimeScenarioMarkdown(normalized, file);
    return {
      runtime,
      hasTimeline: true,
      meta: { extraSections: [] },
    };
  }

  const sections = splitSections(lines, fmEnd + 1);
  const hasTimeline = sections.some((s) => s.name === 'Timeline');

  const strippedBody: string[] = [];
  const extraSections: ExtraScenarioSection[] = [];
  const firstSectionStart = sections[0]?.start ?? lines.length;

  for (let i = fmEnd + 1; i < firstSectionStart; i++) {
    strippedBody.push(lines[i] ?? '');
  }

  for (const s of sections) {
    if (UNIFIED_ONLY_SECTIONS.has(s.name)) {
      const body = lines.slice(s.start + 1, s.end).join('\n').trim();
      if (body) {
        extraSections.push({ name: s.name, body });
      }
    } else {
      for (let i = s.start; i < s.end; i++) {
        strippedBody.push(lines[i] ?? '');
      }
    }
  }

  const coreLines = [...coreFmLines, ...strippedBody];
  if (!hasTimeline) {
    coreLines.push('', '## Timeline', '', '### 0. start — Initial waiting state', '');
  }

  const runtime = parseRuntimeScenarioMarkdown(coreLines.join('\n'), file);

  const capability = VALID_CAPABILITIES.has(extraFm.capability as UnifiedScenarioCapability)
    ? (extraFm.capability as UnifiedScenarioCapability)
    : undefined;
  const match =
    extraFm.match === 'closed' || extraFm.match === 'subset' ? extraFm.match : undefined;
  const withoutDialects =
    extraFm.withoutDialects === 'true'
      ? true
      : extraFm.withoutDialects === 'false'
        ? false
        : undefined;
  const startedAt = extraFm.startedAt || undefined;

  return {
    runtime,
    hasTimeline,
    meta: {
      ...(capability ? { capability } : {}),
      ...(match ? { match } : {}),
      ...(withoutDialects !== undefined ? { withoutDialects } : {}),
      ...(startedAt ? { startedAt } : {}),
      extraSections,
    },
  };
}

/**
 * Serialize a `RuntimeScenario` and optional unified metadata/sections into
 * a clean unified `.scenario.md` document for `packages/engine/tests/scenarios/`.
 */
export function formatUnifiedScenarioMarkdown(
  scenario: RuntimeScenario,
  meta: Partial<UnifiedScenarioMeta> = {},
): string {
  const base = formatRuntimeScenarioMarkdown(scenario);
  const lines = base.replace(/\r\n/g, '\n').split('\n');

  const extraFmLines: string[] = [];
  if (meta.capability) extraFmLines.push(`capability: ${meta.capability}`);
  if (meta.match) extraFmLines.push(`match: ${meta.match}`);
  if (meta.withoutDialects) extraFmLines.push('withoutDialects: true');
  if (meta.startedAt) extraFmLines.push(`startedAt: ${meta.startedAt}`);

  // Insert unified frontmatter right after `title:` (index 1)
  if (extraFmLines.length > 0 && lines[0] === '---') {
    lines.splice(2, 0, ...extraFmLines);
  }

  const output = lines.join('\n').trimEnd();
  const extraSections = (meta.extraSections ?? []).filter((s) => s.body.trim().length > 0);
  if (extraSections.length === 0) {
    return `${output}\n`;
  }

  const sectionBlocks = extraSections.map((s) => `## ${s.name}\n\n${s.body.trim()}`);
  return `${output}\n\n${sectionBlocks.join('\n\n')}\n`;
}

/**
 * Sanitize a scenario title or filename into a `<slug>.scenario.md` filename.
 */
export function sanitizeScenarioFilename(rawName: string): string {
  const base = rawName
    .replace(/\.scenario\.md$/i, '')
    .replace(/\.md$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${base || 'scenario'}.scenario.md`;
}

function inferCapabilityFromPath(filePath: string): UnifiedScenarioCapability | undefined {
  const segments = filePath.split('/');
  const parent = segments[segments.length - 2];
  if (parent && VALID_CAPABILITIES.has(parent as UnifiedScenarioCapability)) {
    return parent as UnifiedScenarioCapability;
  }
  return undefined;
}

/**
 * Build the deduplicated, capability-grouped preset list from unified
 * `.scenario.md` modules and any remaining legacy runtime `.md` modules.
 * Unified scenarios always take precedence when the same slug exists in both.
 */
export function buildPresetScenarios(
  unifiedModules: Record<string, string>,
  legacyModules: Record<string, string> = {},
): ScenarioPresetEntry[] {
  const byId = new Map<string, ScenarioPresetEntry>();

  for (const [sourcePath, raw] of Object.entries(unifiedModules)) {
    const file = sourcePath.split('/').pop() ?? sourcePath;
    const id = file.replace(/\.scenario\.md$/, '');
    const parsed = parseScenarioForBuilder(raw, file);
    const capability = parsed.meta.capability ?? inferCapabilityFromPath(sourcePath) ?? 'protocols';
    byId.set(id, {
      id,
      file,
      sourcePath,
      capability,
      sourceKind: 'unified',
      parsed: {
        ...parsed,
        meta: {
          ...parsed.meta,
          capability,
        },
      },
    });
  }

  for (const [sourcePath, raw] of Object.entries(legacyModules)) {
    const file = sourcePath.split('/').pop() ?? sourcePath;
    const id = file.replace(/\.md$/, '');
    if (byId.has(id)) continue;
    const parsed = parseScenarioForBuilder(raw, file);
    byId.set(id, {
      id,
      file,
      sourcePath,
      capability: parsed.meta.capability ?? 'runtime',
      sourceKind: 'legacy',
      parsed,
    });
  }

  return Array.from(byId.values()).sort((a, b) => {
    const orderDiff = CAPABILITY_ORDER[a.capability] - CAPABILITY_ORDER[b.capability];
    if (orderDiff !== 0) return orderDiff;
    return a.file.localeCompare(b.file);
  });
}

/**
 * Resolve an initial preset ID with graceful fallback if a fixture was renamed.
 */
export function resolveInitialPreset(
  presets: ScenarioPresetEntry[],
  initialPreset: string,
): ScenarioPresetEntry | undefined {
  return (
    presets.find((p) => p.id === initialPreset) ??
    presets.find((p) => `${p.capability}/${p.id}` === initialPreset) ??
    presets.find((p) => p.parsed.hasTimeline && p.id.includes('emom')) ??
    presets.find((p) => p.parsed.hasTimeline) ??
    presets[0]
  );
}
