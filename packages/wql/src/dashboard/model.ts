/**
 * Dashboard Note model (#898 map, format locked in #899).
 *
 * A dashboard is a markdown note: frontmatter marks it (`dashboard: true`) and
 * declares top-level controls as `dashboard.*` dot-keys; the body composes
 * ```query[:<type>][-<N>|-full] blocks whose title/question associate from the
 * markdown heading/paragraph directly above each block. Queries reference
 * tokens as `$name`, substituted as raw text at execution time. A block body
 * body is a Query Document (decision 22); presentation params ride the
 * fence tag as `key=value` attributes.
 *
 * This module is pure — no React, no editor, no query service — so the editor
 * extensions, the inline block renderer, and the dashboard route all share it.
 */

import { supportsWqlFilterKey } from '../capabilities';
import { WQL_CALC_TARGETS } from '../vocabulary';
import { parseDocument } from '../document';
import { serialize } from '../serialize';
import { parseQuery, type QueryWindow, type TagFilter } from '../wql';
import {
  isYamlQueryBlockBody,
  parseQueryBlock,
  queryBlockAttributes,
  queryBlockToDocumentText,
  type QueryBlockObject,
} from '../queryBlockCodec';
export {
  DASHBOARD_WIDGET_TYPES,
  DASHBOARD_GRID_MAX_COLS,
  isDashboardWidgetType,
  parseQueryWidgetSuffix,
  type DashboardWidgetType,
  type QueryWidgetSuffix,
} from './fenceSuffix';

// ── Widget types ───────────────────────────────────────────────────────────

/** The widget type a block renders as: a bare ```query fence defaults to `table`. */
export function resolveWidgetType(type: string | undefined): string {
  return type == null || type === '' ? 'table' : type;
}

/** Shared badge messages — the editor, inline renderer, and route all word these identically. */
export function unknownWidgetTypeMessage(type: string): string {
  return `unknown widget type "${type}"`;
}

export function unknownTokensMessage(missing: readonly string[]): string {
  return `unknown token${missing.length > 1 ? 's' : ''}: ${missing.map((m) => `$${m}`).join(', ')}`;
}

/** Types whose renderer is planned for future maps (none remaining in #901). */
export const PLANNED_WIDGET_TYPES: readonly string[] = [];

// The known calc.* metric set IS the canonical vocabulary (WQL_CALC_TARGETS,
// kept in sync with the calc engine's registered outputs — #871). No
// hand-synced duplicate here; proposed/unknown calc.* keys render as the
// labeled placeholder badge via isProposedMetric (#901).
const KNOWN_CALC_METRICS: ReadonlySet<string> = new Set(WQL_CALC_TARGETS);

/**
 * True when a metric is a proposed calculation not yet landed in the engine
 * (e.g. `calc.readiness`, `calc.mvcBw`, `calc.hrv`). Renderers show a labeled
 * placeholder badge (#901).
 */
export function isProposedMetric(metricKey: string | undefined): boolean {
  if (!metricKey) return false;
  if (!metricKey.startsWith('calc.')) return false;
  return !KNOWN_CALC_METRICS.has(metricKey);
}

// ── Frontmatter tokens ─────────────────────────────────────────────────────

/** Frontmatter meta shape. */
export type DashboardMeta = Record<string, string | number | string[]>;

const TOKEN_PREFIX = 'dashboard.';

/** System-owned `dashboard.*` frontmatter keys excluded from user token controls. */
export const RESERVED_DASHBOARD_TOKEN_KEYS: ReadonlySet<string> = new Set(['active', 'scope']);

/** Entity-binding `dashboard.*` tokens resolved during execution but hidden from editable goal inputs. */
export const HIDDEN_SYSTEM_TOKEN_KEYS: ReadonlySet<string> = new Set(['block', 'session', 'result']);

/** True when a token is an internal entity binding (e.g. `$block`) rather than a user-tuned goal/control. */
export function isSystemBindingToken(name: string): boolean {
  return HIDDEN_SYSTEM_TOKEN_KEYS.has(name);
}

export interface DashboardToken {
  /** Token name without the `dashboard.` prefix (referenced as `$name`). */
  name: string;
  /** Scalar → single entry; block list → entries in declared order. */
  values: string[];
  /** List tokens render as segmented controls; scalars as inputs. */
  isList: boolean;
}

/** True when the note's frontmatter marks it as a dashboard (`dashboard: true`). */
export function isDashboardMeta(meta: DashboardMeta): boolean {
  return meta['dashboard'] === 'true' || meta['dashboard'] === true as unknown as string;
}

/** Extract `dashboard.*` dot-keys as user tokens, in frontmatter declaration order. */
export function extractDashboardTokens(meta: DashboardMeta): DashboardToken[] {
  const tokens: DashboardToken[] = [];
  for (const [key, value] of Object.entries(meta)) {
    if (!key.startsWith(TOKEN_PREFIX) || key === TOKEN_PREFIX) continue;
    const name = key.slice(TOKEN_PREFIX.length);
    if (name === '' || RESERVED_DASHBOARD_TOKEN_KEYS.has(name)) continue;
    if (Array.isArray(value)) {
      if (value.length > 0) tokens.push({ name, values: value.map(String), isList: true });
    } else {
      tokens.push({ name, values: [String(value)], isList: false });
    }
  }
  return tokens;
}

/** Default value per token: the scalar, or the first list entry (its control default). */
export function defaultTokenValues(tokens: readonly DashboardToken[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const token of tokens) values[token.name] = token.values[0];
  return values;
}

/**
 * Write a control change back into frontmatter meta (decision #899-6): a list
 * token reorders so the chosen value becomes the first entry (the default);
 * a scalar token's value is replaced. Returns a NEW meta object — serialize
 * with `serializeFrontmatter` and patch the note's frontmatter section.
 */
export function setDashboardTokenValue(
  meta: DashboardMeta,
  name: string,
  value: string,
): DashboardMeta {
  const key = `${TOKEN_PREFIX}${name}`;
  const current = meta[key];
  const next: DashboardMeta = { ...meta };
  if (Array.isArray(current)) {
    if (!current.includes(value)) return meta; // controls only offer declared values
    next[key] = [value, ...current.filter((v) => v !== value)];
  } else if (current != null) {
    next[key] = typeof current === 'number' && !isNaN(Number(value)) ? Number(value) : value;
  } else {
    next[key] = value;
  }
  return next;
}

// ── Token substitution ─────────────────────────────────────────────────────

const TOKEN_REF_RE = /\$([A-Za-z_][\w-]*)/g;

/**
 * Substitute `$name` references with token values — raw text replacement at
 * execution time (decision #899-6). Unknown references stay literal and are
 * reported in `missing` (renderers badge them; never silent).
 */
export function substituteTokens(
  query: string,
  values: Record<string, string>,
): { query: string; missing: string[] } {
  const missing = new Set<string>();
  let hadEmpty = false;
  let substituted = query.replace(TOKEN_REF_RE, (raw, name: string) => {
    const value = values[name];
    if (value == null) {
      missing.add(name);
      return raw;
    }
    if (value.trim() === '') hadEmpty = true;
    return value;
  });
  if (hadEmpty) {
    // Cleanly drop empty optional spread filters (`{a:1, $scope}` when $scope="")
    // and empty window clauses (`last $range` when $range="") without leaving
    // dangling commas or orphan `last` keywords.
    substituted = substituted
      .replace(/\{\s*,+/g, '{')
      .replace(/,+\s*\}/g, '}')
      .replace(/,\s*,+/g, ', ')
      .replace(/\blast\s+(?:[dw]\b)?(?=\s*(?:\||$|\r?\n))/gi, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }
  return { query: substituted, missing: [...missing] };
}

/** Token names a query references, in order of first appearance. */
export function referencedTokens(query: string): string[] {
  const names = new Set<string>();
  for (const match of query.matchAll(TOKEN_REF_RE)) names.add(match[1]);
  return [...names];
}

// ── Shared scope inheritance & explicit window inspection ──────────────────

const CATALOG_FIND_TARGETS: ReadonlySet<string> = new Set(['effort', 'equipment', 'dashboard', 'tag']);

/** Parse a dashboard-level filter string (`effort:back-squat`, `{notebook:spring}`, or `:note{tags:pr}`) into canonical `TagFilter`s. */
export function parseDashboardScopeFilters(scopeText: string): TagFilter[] {
  const trimmed = scopeText.trim();
  if (!trimmed) return [];

  // Full WQL query expression (e.g. `:note{notebook:spring}` or `sum:totalVolume{effort:back-squat}`).
  if (trimmed.startsWith(':') || /^[a-z]+:[a-zA-Z0-9_.*$]+\{/.test(trimmed)) {
    const parsed = parseQuery(trimmed);
    if (!parsed.error) {
      if (parsed.family === 'aggregate' || parsed.family === 'find') {
        return parsed.filters.filter((f) => f.kind !== 'spreadParam');
      }
      if (parsed.family === 'pipeline' && parsed.source.kind === 'query') {
        return parsed.source.query.filters.filter((f) => f.kind !== 'spreadParam');
      }
    }
  }

  const inner =
    trimmed.startsWith('{') && trimmed.endsWith('}')
      ? trimmed.slice(1, -1).trim()
      : trimmed;
  if (!inner) return [];

  const wrapped = parseQuery(`:segment{${inner}}`);
  if (!wrapped.error && wrapped.family === 'find') {
    return wrapped.filters.filter((f) => f.kind !== 'spreadParam');
  }
  return [];
}

/** True when a widget explicitly opts out of inheriting `dashboard.scope`. */
export function isWidgetScopeLocked(widget: Partial<Pick<DashboardWidget, 'attributes' | 'rawBody'>>): boolean {
  if (widget.attributes?.ignoreScope === 'true' || widget.attributes?.scope === 'locked') {
    return true;
  }
  if (widget.rawBody && /^\s*(?:ignoreScope\s*:\s*true|scope\s*:\s*locked)\s*$/mi.test(widget.rawBody)) {
    return true;
  }
  return false;
}

/** True when a widget explicitly pins unbounded all-time history (`ignoreRange: true` or `range: all`), ignoring the board Time Window. */
export function isWidgetRangeLocked(widget: Partial<Pick<DashboardWidget, 'attributes' | 'rawBody'>>): boolean {
  if (widget.attributes?.ignoreRange === 'true' || widget.attributes?.range === 'all') {
    return true;
  }
  if (widget.rawBody && /^\s*(?:ignoreRange\s*:\s*true|range\s*:\s*all)\s*$/mi.test(widget.rawBody)) {
    return true;
  }
  return false;
}

/**
 * Explain when a widget does not inherit the active board filter (`dashboard.scope`):
 * returns `'Filter locked'` if the widget explicitly opted out (`ignoreScope`), or
 * `'Pinned filter'` when the board filter is active yet none of its clauses merged
 * because the widget pins `result:` or a colliding filter key (e.g. `effort:bench-press`).
 */
export function extractLockedScopeLabel(
  query: string,
  scopeText: string,
  widget: Partial<Pick<DashboardWidget, 'attributes' | 'rawBody'>>,
): string | undefined {
  if (isWidgetScopeLocked(widget)) {
    return 'Filter locked';
  }
  if (!scopeText.trim()) return undefined;
  const scopeFilters = parseDashboardScopeFilters(scopeText);
  if (scopeFilters.length === 0) return undefined;
  if (widget.rawBody && referencedTokens(widget.rawBody).includes('scope')) {
    return undefined;
  }
  const merged = applyDashboardScopeToQuery(query, scopeText, {
    ignoreScope: false,
    rawBody: widget.rawBody,
  });
  if (merged === query) {
    return 'Pinned filter';
  }
  return undefined;
}

function mergeScopeFilters(
  existing: readonly TagFilter[],
  incoming: readonly TagFilter[],
  findTarget?: string,
): TagFilter[] {
  // Queries pinned to a single run (`result:<id>`) never get broadened/narrowed by board scope.
  if (existing.some((f) => f.key === 'result')) return [...existing];
  // Catalog entity lookups (`:effort`, `:equipment`, `:dashboard`, `:tag`) have incompatible schemas.
  if (findTarget && CATALOG_FIND_TARGETS.has(findTarget)) return [...existing];

  const family: 'find' | 'aggregate' = findTarget ? 'find' : 'aggregate';
  const existingKeys = new Set(existing.map((f) => f.key));
  const extra = incoming.filter((f) => {
    if (existingKeys.has(f.key)) return false;
    if (f.kind === 'spreadParam' || f.key.startsWith('$')) return true;
    return supportsWqlFilterKey(findTarget ?? '', family, f.key);
  });
  if (extra.length === 0) return [...existing];
  return [...existing, ...extra];
}

function applyScopeFiltersToSingleQuery(singleQuery: string, scopeFilters: readonly TagFilter[]): string {
  const parsed = parseQuery(singleQuery);
  if (parsed.error) return singleQuery;

  if (parsed.family === 'aggregate') {
    const merged = mergeScopeFilters(parsed.filters, scopeFilters);
    if (merged.length === parsed.filters.length) return singleQuery;
    return serialize({ ...parsed, filters: merged });
  }
  if (parsed.family === 'find') {
    const merged = mergeScopeFilters(parsed.filters, scopeFilters, parsed.target);
    if (merged.length === parsed.filters.length) return singleQuery;
    return serialize({ ...parsed, filters: merged });
  }
  if (parsed.family === 'pipeline' && parsed.source.kind === 'query') {
    const src = parsed.source.query;
    const merged = mergeScopeFilters(
      src.filters,
      scopeFilters,
      src.family === 'find' ? src.target : undefined,
    );
    if (merged.length === src.filters.length) return singleQuery;
    return serialize({
      ...parsed,
      source: { kind: 'query', query: { ...src, filters: merged } },
    });
  }
  return singleQuery;
}

/**
 * Automatically inherit dashboard-level `dashboard.scope` filter clauses into a
 * widget query at execution time, unless the widget opted out (`ignoreScope` /
 * `scope: locked`), already explicitly referenced `$scope`, or pins its own
 * incompatible filter key / run `result:`.
 */
export function applyDashboardScopeToQuery(
  query: string,
  scopeText: string,
  options?: { ignoreScope?: boolean; rawBody?: string },
): string {
  if (options?.ignoreScope) return query;
  if (!scopeText.trim()) return query;
  if (options?.rawBody && referencedTokens(options.rawBody).includes('scope')) {
    return query;
  }

  const scopeFilters = parseDashboardScopeFilters(scopeText);
  if (scopeFilters.length === 0) return query;

  const docParse = parseDocument(query);
  if (!docParse.doc.degenerate && docParse.doc.assignments.length > 0) {
    const queryAssignNames = new Set(
      docParse.doc.assignments
        .filter((a) => a.kind === 'query' && a.queryText)
        .map((a) => a.name),
    );
    if (queryAssignNames.size === 0) return query;

    return query
      .split('\n')
      .map((line) => {
        const m = /^(\s*([A-Za-z_][\w-]*)\s*=\s*)(.+)$/.exec(line);
        if (!m || !queryAssignNames.has(m[2]!)) return line;
        const nextExpr = applyScopeFiltersToSingleQuery(m[3]!.trim(), scopeFilters);
        return `${m[1]!}${nextExpr}`;
      })
      .join('\n');
  }

  return applyScopeFiltersToSingleQuery(query, scopeFilters);
}

function formatExplicitWindow(w: QueryWindow): string {
  if (w.kind === 'relative') return `last ${w.size}${w.unit}`;
  if (w.kind === 'param') return `last $${w.param}${w.unit ? ` ${w.unit}` : ''}`;
  return w.end ? `${w.start}..${w.end}` : `from ${w.start}`;
}

/**
 * Return a concise human-readable label (e.g. `"last 12w"`) when a widget's
 * resolved query explicitly pins its own time window instead of inheriting the
 * dashboard's shared Time Window. Returns `undefined` when inherited.
 */
export function extractExplicitWindowLabel(
  resolvedQuery: string,
  queryObject?: QueryBlockObject,
  widget?: Pick<DashboardWidget, 'attributes' | 'rawBody'>,
): string | undefined {
  if (
    queryObject?.attributes?.ignoreRange === 'true' ||
    queryObject?.attributes?.range === 'all' ||
    (widget && isWidgetRangeLocked(widget))
  ) {
    return 'All time';
  }
  const trimmed = resolvedQuery.trim();
  if (trimmed) {
    const docParse = parseDocument(trimmed);
    if (!docParse.doc.degenerate && docParse.doc.assignments.length > 0) {
      if (docParse.doc.defaults?.window) {
        return formatExplicitWindow(docParse.doc.defaults.window);
      }
      for (const assign of docParse.doc.assignments) {
        if (assign.kind !== 'query' || !assign.queryText) continue;
        const parsedAssign = parseQuery(assign.queryText);
        if (parsedAssign.error) continue;
        if ((parsedAssign.family === 'aggregate' || parsedAssign.family === 'find') && parsedAssign.window) {
          return formatExplicitWindow(parsedAssign.window);
        }
        if (parsedAssign.family === 'pipeline') {
          if (parsedAssign.source.kind === 'query' && parsedAssign.source.query.window) {
            return formatExplicitWindow(parsedAssign.source.query.window);
          }
          const trWin = parsedAssign.transforms.find((t) => t.window)?.window;
          if (trWin) return formatExplicitWindow(trWin);
        }
      }
    } else {
      const parsed = parseQuery(trimmed);
      if (!parsed.error) {
        if ((parsed.family === 'aggregate' || parsed.family === 'find') && parsed.window) {
          return formatExplicitWindow(parsed.window);
        }
        if (parsed.family === 'pipeline') {
          if (parsed.source.kind === 'query' && parsed.source.query.window) {
            return formatExplicitWindow(parsed.source.query.window);
          }
          const trWin = parsed.transforms.find((t) => t.window)?.window;
          if (trWin) return formatExplicitWindow(trWin);
        }
      }
    }
  }

  if (queryObject?.window && queryObject.window.kind !== 'param') {
    return formatExplicitWindow(queryObject.window);
  }
  return undefined;
}

// ── Widget body ────────────────────────────────────────────────────────────

// ── Dashboard document ─────────────────────────────────────────────────────

/** Structural input for the builder — satisfied by EditorSection + doc text. */
export interface DashboardSectionInput {
  /** Section type ('query', 'markdown', 'frontmatter', …). */
  type: string;
  /** Markdown subtype ('heading', 'paragraph', …) for markdown sections. */
  subtype?: string;
  /** Raw inner content of the section. */
  content: string;
  /** Raw fence tag (`query` or `query:bar-2`) when parsed from markdown. */
  fenceTag?: string;
  /** Widget type suffix parsed from the fence tag (query sections). */
  widgetType?: string;
  /** Grid column span parsed from the fence tag (query sections). */
  spanCols?: number;
  /** Full-row flag parsed from the fence tag (query sections). */
  spanFull?: boolean;
  /** Malformed fence-suffix reason — carried so route mode badges it too. */
  widgetError?: string;
  /** Fence-tag presentation attributes (decision 22). */
  attributes?: Record<string, string>;
  attributeOrder?: string[];
}

export interface DashboardWidget {
  /** Stable key within the document (section index). */
  key: string;
  /** Raw widget type ('' → default `table` in dashboard composition). */
  type: string;
  spanCols?: number;
  spanFull?: boolean;
  /** Executable Query Document / WQL string consumed by runners and validators. */
  body: string;
  /** Raw fenced text before YAML → QueryDocument compilation. */
  rawBody?: string;
  /** Canonical structured QueryBlockObject parsed from YAML, 1-line shorthand, or legacy fences. */
  queryObject?: QueryBlockObject;
  /** Malformed fence-suffix or YAML reason — renderers badge instead of executing. */
  widgetError?: string;
  /** Presentation attributes (`goal`, `targets`, `comparePr`, `label.<id>`, or legacy tag attrs). */
  attributes: Record<string, string>;
  attributeOrder: string[];
  /** Title from inline YAML `title:` (preferred) or markdown heading directly above. */
  title?: string;
  /** Coaching question / description from inline YAML `description:` or paragraph directly above. */
  question?: string;
}

export interface DashboardDocument {
  isDashboard: boolean;
  /** Note title from frontmatter. */
  title?: string;
  tokens: DashboardToken[];
  widgets: DashboardWidget[];
}

/** First line of a heading section's content, without the leading #'s. */
function headingText(content: string): string | undefined {
  const line = content.split('\n', 1)[0].replace(/^#{1,6}\s*/, '').trim();
  return line === '' ? undefined : line;
}

/** Paragraph content collapsed to one line. */
function paragraphText(content: string): string | undefined {
  const text = content.replace(/\s*\n\s*/g, ' ').trim();
  return text === '' ? undefined : text;
}

/**
 * Build the dashboard document from ordered sections + frontmatter meta.
 *
 * Title/question association (decision #899-4) is strictly adjacency-based:
 * a paragraph directly above the block is its question; a heading directly
 * above that paragraph — or directly above the block — is its title. Anything
 * else leaves the widget untitled (renderers fall back to the query text).
 */
export function buildDashboardDocument(
  sections: readonly DashboardSectionInput[],
  meta: DashboardMeta,
): DashboardDocument {
  const widgets: DashboardWidget[] = [];

  sections.forEach((section, i) => {
    if (section.type !== 'query') return;

    let adjacentTitle: string | undefined;
    let adjacentQuestion: string | undefined;
    const above = sections[i - 1];
    if (above?.type === 'markdown' && above.subtype === 'paragraph') {
      adjacentQuestion = paragraphText(above.content);
      const heading = sections[i - 2];
      if (heading?.type === 'markdown' && heading.subtype === 'heading') {
        adjacentTitle = headingText(heading.content);
      }
    } else if (above?.type === 'markdown' && above.subtype === 'heading') {
      adjacentTitle = headingText(above.content);
    }

    if (isYamlQueryBlockBody(section.content)) {
      const obj = parseQueryBlock(section.content, {
        fenceTag: section.fenceTag,
        adjacentTitle,
        adjacentDescription: adjacentQuestion,
      });
      const compiledBody = queryBlockToDocumentText(obj);
      const derivedAttrs = queryBlockAttributes(obj);
      const mergedAttributes: Record<string, string> = {
        ...derivedAttrs.attributes,
        ...(section.attributes ?? {}),
      };
      const mergedOrder = [
        ...derivedAttrs.attributeOrder,
        ...(section.attributeOrder ?? []).filter((k) => !(k in derivedAttrs.attributes)),
      ];
      widgets.push({
        key: `w${widgets.length}`,
        type: section.widgetType ?? obj.rawViewType ?? obj.view,
        spanCols: section.spanCols ?? (typeof obj.span === 'number' ? obj.span : undefined),
        spanFull: section.spanFull ?? (obj.span === 'full' ? true : undefined),
        widgetError: section.widgetError ?? obj.error,
        body: compiledBody,
        rawBody: section.content.trim(),
        queryObject: obj,
        attributes: mergedAttributes,
        attributeOrder: mergedOrder,
        title: obj.title ?? adjacentTitle,
        question: obj.description ?? adjacentQuestion,
      });
      return;
    }

    // Legacy or 1-line shorthand body: preserve line-normalized body verbatim
    // while hydrating `queryObject` for the unified builder.
    const body = section.content
      .split('\n')
      .filter((l) => { const s = l.trim(); return s !== '' && !s.startsWith('#'); })
      .map((l) => l.trim())
      .join('\n');

    const synthesizedTag =
      section.fenceTag ??
      (section.widgetType
        ? `query:${section.widgetType}${section.spanFull ? '-full' : section.spanCols ? `-${section.spanCols}` : ''}`
        : 'query');
    const obj = parseQueryBlock(section.content, {
      fenceTag: synthesizedTag,
      adjacentTitle,
      adjacentDescription: adjacentQuestion,
    });

    widgets.push({
      key: `w${widgets.length}`,
      type: section.widgetType ?? '',
      spanCols: section.spanCols,
      spanFull: section.spanFull,
      widgetError: section.widgetError,
      body,
      rawBody: body,
      queryObject: obj,
      attributes: section.attributes ?? {},
      attributeOrder: section.attributeOrder ?? [],
      title: adjacentTitle,
      question: adjacentQuestion,
    });
  });

  const titleMeta = meta['title'];
  return {
    isDashboard: isDashboardMeta(meta),
    title: typeof titleMeta === 'string' && titleMeta !== '' ? titleMeta : undefined,
    tokens: extractDashboardTokens(meta),
    widgets,
  };
}
