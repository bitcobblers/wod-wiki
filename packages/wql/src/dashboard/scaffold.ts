/**
 * buildDashboardScaffold — raw markdown for a freshly created dashboard note
 * (#907 creation flow, format locked in #899).
 */

import { serializeFrontmatter, type ParsedFrontmatter } from './frontmatter';
import { renderWidgetGroup, type WidgetSpec } from './noteOps';

export const DEFAULT_DASHBOARD_TITLE = 'New Dashboard';

/** Trim and collapse whitespace runs in a dashboard title. */
export function normalizeDashboardTitle(title: string): string {
  return title.trim().replace(/\s+/g, ' ');
}

/** Validate a dashboard title, returning an inline error message when blank or null when valid. */
export function validateDashboardTitle(title: string): string | null {
  return normalizeDashboardTitle(title) ? null : 'Dashboard title cannot be empty.';
}

/** Resolve an optional dashboard title, falling back to DEFAULT_DASHBOARD_TITLE when blank. */
export function resolveDashboardTitle(title?: string): string {
  const normalized = title ? normalizeDashboardTitle(title) : '';
  return normalized || DEFAULT_DASHBOARD_TITLE;
}

/** Slugify a dashboard title for route addressing (/dashboard/:slug). */
export function dashboardSlug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'dashboard';
}

export interface DashboardScaffoldOptions {
  /** Explicit route slug override (defaults to `dashboardSlug(title)`). */
  slug?: string;
  /** Initial widgets to emit in the scaffold body (defaults to empty — no unrequested widgets). */
  widgets?: readonly WidgetSpec[];
  /** Explicit `dashboard.<name>` frontmatter tokens (defaults to none). */
  tokens?: Record<string, string | number | readonly string[]>;
  /** Whether to stamp `dashboard.active: true` (defaults to `true`). */
  active?: boolean;
}

export function buildDashboardScaffold(
  title: string = DEFAULT_DASHBOARD_TITLE,
  options?: DashboardScaffoldOptions,
): string {
  const resolvedTitle = resolveDashboardTitle(title);
  const slug = options?.slug?.trim() ? dashboardSlug(options.slug) : dashboardSlug(resolvedTitle);
  const meta: ParsedFrontmatter['meta'] = {
    title: resolvedTitle,
    slug,
  };
  if (options?.tokens) {
    for (const [rawKey, value] of Object.entries(options.tokens)) {
      const key = rawKey.startsWith('dashboard.') ? rawKey : `dashboard.${rawKey}`;
      meta[key] = Array.isArray(value) ? [...value] : (value as string | number);
    }
  }

  const headerLines = [
    'dashboard: true',
    ...(options?.active === false ? [] : ['dashboard.active: true']),
    ...serializeFrontmatter(meta).split('\n').filter(Boolean),
  ];

  const widgetBlocks = (options?.widgets ?? []).map((spec) => renderWidgetGroup(spec).join('\n'));
  const body = widgetBlocks.length > 0 ? `\n${widgetBlocks.join('\n\n')}\n` : '';
  return `---\n${headerLines.join('\n')}\n---\n${body}`;
}

export interface WorkoutDashboardScaffoldOptions {
  title: string;
  slug?: string;
  resultId?: string;
  blockContentId?: string;
  notebookSlug?: string;
  metric?: string;
  /** @deprecated Workout dashboards now inherit the shared dashboard Time Window by default. */
  range?: string;
  effortSlug?: string;
  view?: 'timeseries' | 'bar' | 'value';
  pinnedToRun?: boolean;
}

/**
 * Scaffold a workout-scoped Dashboard Note with `$block` / `$notebook` / `$metric`
 * tokens and 4 coherent bound widgets (Latest Summary, Run History, Split /
 * Movement Breakdown, and Notebook Comparison) inheriting the dashboard's
 * shared Time Window cleanly by default.
 */
export function buildWorkoutDashboardScaffold(options: WorkoutDashboardScaffoldOptions): string {
  const title = options.title.trim() || DEFAULT_DASHBOARD_TITLE;
  const slug = options.slug?.trim() ? dashboardSlug(options.slug) : dashboardSlug(title);
  const metric = options.metric?.trim() || 'totalVolume';
  const blockId = options.blockContentId?.trim();
  const notebook = options.notebookSlug?.trim().replace(/^notebook\//, '') || 'journal';
  const summaryQuery =
    options.pinnedToRun && options.resultId
      ? `:session{result:${options.resultId}}`
      : blockId
        ? ':session{block:$block}'
        : options.resultId
          ? `:session{result:${options.resultId}}`
          : ':session{}';
  const blockFilter = blockId ? '{block:$block}' : options.effortSlug ? `{effort:${options.effortSlug}}` : '{}';
  const historyView = options.view === 'bar' ? 'bar' : 'timeseries';

  return `---
dashboard: true
dashboard.active: true
title: ${title}
slug: ${slug}
${blockId ? `dashboard.block: ${blockId}\n` : ''}dashboard.notebook: ${notebook}
dashboard.metric:
  - ${metric}
  - totalVolume
  - tis
  - totalReps
---

\`\`\`query
title: Latest Session Summary
description: Most recent execution metrics and movement rollup
view: summary
span: 4
query: ${summaryQuery}
\`\`\`

\`\`\`query
title: Run History Trend
description: How this block progresses across recorded sessions
view: ${historyView}
span: 2
query: sum:$metric${blockFilter} by {week}
\`\`\`

\`\`\`query
title: Split & Movement Breakdown
description: Distribution by effort and round across runs
view: bar
span: 2
query: sum:${metric}${blockFilter} by {effort}
\`\`\`

\`\`\`query
title: Notebook Volume Trend
description: Comparison across the bound notebook ($notebook)
view: timeseries
span: 4
query: sum:${metric}{notebook:$notebook} by {week}
\`\`\`
`;
}
