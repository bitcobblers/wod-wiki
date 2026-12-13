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
const LEADING_CONJUNCTION_RE = /^(?:and|[&+])\s+/i;

const EFFORT_SLUG_ACRONYMS: ReadonlySet<string> = new Set([
  'kb',
  'db',
  'bb',
  'ghd',
  'hspu',
  't2b',
  'ttb',
  'mu',
  'c2b',
  'ohs',
  'rdl',
  'du',
  'su',
  'amrap',
  'emom',
  'rpe',
  'pr',
  'rm',
]);

const EFFORT_ORIGIN_PRIORITY: Record<string, number> = {
  parser: 0,
  compiler: 1,
  dialect: 2,
  analyzed: 3,
  'analyzed-estimated': 3,
  runtime: 4,
  user: 5,
};

export type EffortMetricLike = {
  type?: IMetric['type'] | string;
  value?: unknown;
  image?: string;
  origin?: IMetric['origin'] | string;
  action?: IMetric['action'];
  metadata?: IMetric['metadata'];
};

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
 * Normalize a single effort label or slug fragment, stripping dangling leading
 * conjunctions (`and`, `&`, `+`) by default and optionally humanizing slugs.
 */
export function normalizeEffortLabelFragment(
  text: string,
  opts: { stripLeadingConjunction?: boolean; fromSlug?: boolean } = {},
): string {
  const { stripLeadingConjunction = true, fromSlug = false } = opts;
  let value = text.trim();
  if (!value) return '';

  if (fromSlug) {
    value = value.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (stripLeadingConjunction) {
      value = value.replace(LEADING_CONJUNCTION_RE, '').trim();
    }
    if (!value) return '';
    return value
      .split(/\s+/)
      .map((word, idx) => {
        const lower = word.toLowerCase();
        if (!stripLeadingConjunction && idx === 0 && lower === 'and') return 'and';
        if (EFFORT_SLUG_ACRONYMS.has(lower)) return lower.toUpperCase();
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join(' ');
  }

  value = value.replace(/\s+/g, ' ').trim();
  if (stripLeadingConjunction) {
    value = value.replace(LEADING_CONJUNCTION_RE, '').trim();
  }
  return value;
}

const SLUG_LIKE_RE = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;

/**
 * Join multiple effort labels from one compound statement cleanly
 * (e.g. `["Thrusters", "and Pull-ups"]` -> `"Thrusters and Pull-ups"`).
 */
export function joinEffortLabels(labels: readonly string[]): string {
  const cleaned = labels.map((l) => l.trim()).filter(Boolean);
  if (cleaned.length === 0) return '';
  if (cleaned.length === 1) {
    return normalizeEffortLabelFragment(cleaned[0]!, { stripLeadingConjunction: true });
  }
  return cleaned.reduce((acc, part, idx) => {
    if (idx === 0 || !acc) {
      return normalizeEffortLabelFragment(part, { stripLeadingConjunction: true });
    }
    if (/^(?:and|[&+])\s+/i.test(part)) return `${acc} ${part}`;
    return `${acc} + ${part}`;
  }, '');
}

function isEffortMetric(m: EffortMetricLike): boolean {
  const t = String(m.type ?? '').toLowerCase();
  if (t === 'effort' || t === MetricType.Effort) return true;
  const canonical =
    typeof m.metadata?.canonicalKey === 'string'
      ? m.metadata.canonicalKey.trim().toLowerCase()
      : '';
  return canonical === 'effort';
}

function effortMetricPriority(m: EffortMetricLike): number {
  const origin = typeof m.origin === 'string' ? m.origin.toLowerCase() : '';
  return EFFORT_ORIGIN_PRIORITY[origin] ?? 0;
}

function isEffortSuppressed(metrics: readonly EffortMetricLike[]): boolean {
  let maxSuppressPriority = -1;
  let maxValuePriority = -1;
  for (const m of metrics) {
    if (!isEffortMetric(m)) continue;
    const priority = effortMetricPriority(m);
    if (m.action === 'suppress') {
      if (priority > maxSuppressPriority) maxSuppressPriority = priority;
    } else {
      if (priority > maxValuePriority) maxValuePriority = priority;
    }
  }
  return maxSuppressPriority >= 0 && maxSuppressPriority >= maxValuePriority;
}

/** Collect deduplicated effort labels from a statement's metrics in order. */
export function extractEffortLabels(
  metrics: Iterable<EffortMetricLike>,
  opts: { excludeStructural?: boolean } = {},
): string[] {
  const list = Array.isArray(metrics) ? metrics : Array.from(metrics);
  if (isEffortSuppressed(list)) return [];

  const labels: string[] = [];
  const seen = new Set<string>();
  for (const m of list) {
    if (!isEffortMetric(m) || m.action === 'suppress') continue;
    const imageText = typeof m.image === 'string' ? m.image.trim() : '';
    const slugMeta = typeof m.metadata?.effortSlug === 'string' ? m.metadata.effortSlug.trim() : '';
    const rawValue = typeof m.value === 'string' ? m.value.trim() : '';
    const text = imageText
      ? imageText
      : rawValue
        ? SLUG_LIKE_RE.test(rawValue)
          ? normalizeEffortLabelFragment(rawValue, {
              fromSlug: true,
              stripLeadingConjunction: false,
            })
          : rawValue
        : slugMeta
          ? normalizeEffortLabelFragment(slugMeta, {
              fromSlug: true,
              stripLeadingConjunction: false,
            })
          : '';
    if (!text) continue;
    const stripped = normalizeEffortLabelFragment(text, { stripLeadingConjunction: true });
    if (
      opts.excludeStructural &&
      (isStructuralContainerEffort(text) ||
        (stripped && isStructuralContainerEffort(stripped)) ||
        (slugMeta && isStructuralContainerEffort(slugMeta)))
    ) {
      continue;
    }
    const key = (stripped || text).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    labels.push(text);
  }
  return labels;
}

/** Format a single or compound effort label from a statement's metrics. */
export function formatEffortLabel(
  metrics: Iterable<EffortMetricLike>,
  opts: { excludeStructural?: boolean } = {},
): string {
  return joinEffortLabels(extractEffortLabels(metrics, opts));
}

export interface ResolveSplitEffortLabelInput {
  metrics?: Iterable<EffortMetricLike> | null;
  effortSlug?: string | null;
  fallback?: string;
}

/**
 * Single authoritative split-row movement label resolver across Review Splits,
 * Output Statements, Session Peek, and WQL rollups.
 *
 * Preserves compound effort labels across mixed ownership layers, strips
 * dangling leading conjunctions, filters structural containers, and respects
 * explicit effort suppressors.
 */
export function resolveSplitEffortLabel(input: ResolveSplitEffortLabelInput): string {
  const fallback = input.fallback ?? '';
  if (input.metrics) {
    const list = Array.isArray(input.metrics) ? input.metrics : Array.from(input.metrics);
    if (isEffortSuppressed(list)) return fallback;
    const labels = extractEffortLabels(list, { excludeStructural: true });
    if (labels.length > 0) {
      const joined = joinEffortLabels(labels);
      if (joined) return joined;
    }
  }

  if (input.effortSlug && !isStructuralContainerEffort(input.effortSlug)) {
    const cleaned = normalizeEffortLabelFragment(input.effortSlug, { fromSlug: true });
    if (cleaned && !isStructuralContainerEffort(cleaned)) return cleaned;
  }

  return fallback;
}
