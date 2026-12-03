import { MetricType, type IMetric } from '../models/Metric';

/** Runtime block types representing structural containers rather than leaf exercises. */
export const STRUCTURAL_CONTAINER_BLOCK_TYPES: ReadonlySet<string> = new Set([
  'SessionRoot',
  'Root',
  'WaitingToStart',
  'AMRAP',
  'EMOM',
  'Tabata',
  'Rounds',
  'Group',
]);

export function isStructuralContainerBlockType(blockType?: string): boolean {
  if (!blockType) return false;
  return STRUCTURAL_CONTAINER_BLOCK_TYPES.has(blockType.trim());
}

const STRUCTURAL_CONTAINER_EFFORT_EXACT: ReadonlySet<string> = new Set([
  'amrap',
  'emom',
  'tabata',
  'for time',
  'for-time',
  'rounds',
  'round',
  'rounds of',
  'round of',
  'of',
  'sets',
  'set',
  'group',
]);

const STRUCTURAL_PROTOCOL_PREFIX_RE = /^(?:amrap|emom|tabata|for[- ]time)\b/i;
const STRUCTURAL_ROUNDS_PHRASE_RE = /^(?:\d+\s+)?(?:rounds?|sets?)(?:\s+of)?:?(?:\s+\d+(?:-\d+)*)?$/i;

/**
 * Returns true when an effort label/slug represents a structural workout container
 * (e.g. `amrap`, `emom`, `tabata`, `for time`, `rounds`, `Rounds of`, `of`, `3 Rounds of`)
 * rather than an athlete movement.
 */
export function isStructuralContainerEffort(slug?: string): boolean {
  if (!slug) return false;
  const trimmed = slug.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (STRUCTURAL_CONTAINER_EFFORT_EXACT.has(lower)) return true;
  if (STRUCTURAL_PROTOCOL_PREFIX_RE.test(trimmed)) return true;
  return STRUCTURAL_ROUNDS_PHRASE_RE.test(trimmed);
}

/**
 * Join multiple effort labels from one compound statement cleanly
 * (e.g. `["Thrusters", "and Pull-ups"]` -> `"Thrusters and Pull-ups"`).
 */
export function joinEffortLabels(labels: readonly string[]): string {
  const cleaned = labels.map((l) => l.trim()).filter(Boolean);
  if (cleaned.length === 0) return '';
  if (cleaned.length === 1) {
    return cleaned[0]!.replace(/^(?:and|&)\s+/i, '').trim();
  }
  return cleaned.reduce((acc, part, idx) => {
    if (idx === 0) return part.replace(/^(?:and|&)\s+/i, '').trim();
    if (/^(?:and|&)\s+/i.test(part)) return `${acc} ${part}`;
    return `${acc} + ${part}`;
  }, '');
}

/** Collect deduplicated effort labels from a statement's metrics in order. */
export function extractEffortLabels(
  metrics: Iterable<Pick<IMetric, 'type' | 'value' | 'image' | 'metadata'>>,
  opts: { excludeStructural?: boolean } = {},
): string[] {
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const m of metrics) {
    const t = String(m.type ?? '').toLowerCase();
    if (t !== 'effort' && t !== MetricType.Effort) continue;
    const slugMeta = typeof m.metadata?.effortSlug === 'string' ? m.metadata.effortSlug : undefined;
    const rawValue = typeof m.value === 'string' ? m.value : undefined;
    const text = (typeof m.image === 'string' && m.image.trim()) || (rawValue?.trim() ?? '') || (slugMeta?.trim() ?? '');
    if (!text) continue;
    if (opts.excludeStructural && (isStructuralContainerEffort(text) || (slugMeta && isStructuralContainerEffort(slugMeta)))) {
      continue;
    }
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    labels.push(text);
  }
  return labels;
}

/** Format a single or compound effort label from a statement's metrics. */
export function formatEffortLabel(
  metrics: Iterable<Pick<IMetric, 'type' | 'value' | 'image' | 'metadata'>>,
  opts: { excludeStructural?: boolean } = {},
): string {
  return joinEffortLabels(extractEffortLabels(metrics, opts));
}
