/**
 * WodBlockCard — unified presentation for fenced Whiteboard Script (`timer` / `log`) blocks.
 *
 * Aligns the visual presentation of workout blocks across Chromecast TV
 * (Level 2 preview pane, Level 3 block selector), Storybook, StreamFeed,
 * and EntityPeekDrawer with the NoteEditor's metric-tokenized fence cards.
 *
 * Uses headless `@bitcobblers/wod-wiki-lang` parsing and `--metric-*` semantic
 * tokens only — zero CodeMirror or `@mcp-b/*` imports and Chromium 92-safe CSS.
 */

import React, { useMemo } from 'react';
import { Clock, Play } from 'lucide-react';
import { ChoiceGroupMetric, createParser, TAG_MARKER_PREFIX } from '@bitcobblers/wod-wiki-lang';
import { MetricType, type ICodeStatement, type IMetric } from '@bitcobblers/wod-wiki-core';
import type { FocusProps } from '@/hooks/useSpatialNavigation';
import { cn } from '@/lib/utils';

export type WodBlockDialect = 'time' | 'log';
export type WodBlockCardSize = 'compact' | 'default' | 'tv';

export interface WodBlockCardProps {
  /** Block dialect: runnable timer (`time`) or logged workout (`log`). */
  dialect?: WodBlockDialect;
  /** Optional block heading (shown in the header strip beside the dialect pill). */
  title?: string;
  /** Whiteboard Script source lines inside the fenced block. */
  content?: string;
  /** Optional compact duration / cadence badge (e.g. `10:00`, `EMOM 12`). */
  timerHint?: string;
  /** Optional step / statement count displayed in the header metadata. */
  statementCount?: number;
  /** Density & typography scale. */
  size?: WodBlockCardSize;
  /** Optional maximum number of script lines rendered before truncating. */
  maxLines?: number;
  /** Hide the top dialect header strip when embedding minimalist snippets. */
  showHeader?: boolean;
  /** Show "+N more lines" when `maxLines` truncates the script (default true). */
  showTruncationNotice?: boolean;
  /** Optional message shown when `content` is empty or omitted. */
  emptyMessage?: string;
  /** Optional spatial navigation focus props (`useSpatialNavigation().getFocusProps`). */
  focusProps?: FocusProps;
  /** Optional click / selection handler. */
  onClick?: () => void;
  /** Additional classes merged onto the card root. */
  className?: string;
  /** Optional test identifier for targeted tests. */
  'data-testid'?: string;
}

type HighlightKind =
  | 'duration'
  | 'rep'
  | 'effort'
  | 'rest'
  | 'rounds'
  | 'distance'
  | 'resistance'
  | 'action'
  | 'equipment'
  | 'tag';

interface TokenRange {
  from: number;
  to: number;
  kind: HighlightKind;
}

const HIGHLIGHT_CLASS_MAP: Record<HighlightKind, string> = {
  duration: 'font-semibold text-metric-time border-b border-metric-time/45',
  rep: 'font-semibold text-metric-rep border-b border-metric-rep/45',
  effort: 'font-medium text-metric-effort border-b border-metric-effort/40',
  rest: 'font-medium text-metric-rest border-b border-metric-rest/40',
  rounds: 'font-semibold text-metric-rounds border-b border-metric-rounds/45',
  distance: 'font-semibold text-metric-distance border-b border-metric-distance/45',
  resistance: 'font-semibold text-metric-resistance border-b border-metric-resistance/45',
  action: 'font-semibold text-metric-action border-b border-metric-action/45',
  equipment: 'text-metric-equipment border-b border-metric-equipment/40',
  tag: 'rounded bg-primary/15 px-1 text-primary font-medium',
};

const METRIC_TO_HIGHLIGHT_KIND: Partial<Record<string, HighlightKind>> = {
  [MetricType.Duration]: 'duration',
  [MetricType.Time]: 'duration',
  [MetricType.Elapsed]: 'duration',
  [MetricType.Rep]: 'rep',
  [MetricType.Effort]: 'effort',
  [MetricType.Rounds]: 'rounds',
  [MetricType.Distance]: 'distance',
  [MetricType.Resistance]: 'resistance',
  [MetricType.Action]: 'action',
  [MetricType.Equipment]: 'equipment',
};

function resolveHighlightKind(metric: IMetric): HighlightKind | null {
  if (typeof metric.type === 'string' && metric.type.startsWith(TAG_MARKER_PREFIX)) {
    return 'tag';
  }
  if (
    metric.type === MetricType.Custom &&
    typeof metric.value === 'string' &&
    /^#[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(metric.value.trim())
  ) {
    return 'tag';
  }

  const effectiveType =
    metric.type === MetricType.Choice
      ? (metric as ChoiceGroupMetric).alternatives[0]?.type
      : metric.type;

  if (effectiveType === MetricType.Effort) {
    const val = String(metric.value ?? '').trim().toLowerCase();
    return val === 'rest' ? 'rest' : 'effort';
  }

  return METRIC_TO_HIGHLIGHT_KIND[String(effectiveType)] ?? null;
}

function extractTokenRanges(content: string): TokenRange[] {
  if (!content.trim()) return [];
  let statements: ICodeStatement[];
  try {
    const parser = createParser();
    statements = parser.read(content).statements as ICodeStatement[];
  } catch {
    return [];
  }

  const candidates: TokenRange[] = [];
  for (const statement of statements) {
    for (const metric of statement.metrics) {
      const kind = resolveHighlightKind(metric);
      if (!kind) continue;
      const meta = statement.metricMeta?.get(metric);
      if (!meta) continue;
      const from = meta.startOffset;
      const to = meta.endOffset;
      if (!Number.isFinite(from) || !Number.isFinite(to)) continue;
      if (from < 0 || to > content.length || from >= to) continue;
      candidates.push({ from, to, kind });
    }
  }

  candidates.sort((a, b) => a.from - b.from || b.to - a.to);

  // Deduplicate overlapping spans, keeping the outer / highest-priority token.
  const accepted: TokenRange[] = [];
  let cursor = 0;
  for (const range of candidates) {
    if (range.from < cursor) continue;
    accepted.push(range);
    cursor = range.to;
  }
  return accepted;
}

interface ScriptLineSegment {
  text: string;
  kind?: HighlightKind;
}

function buildHighlightedLines(
  content: string,
  ranges: readonly TokenRange[],
  maxLines?: number,
): { lines: ScriptLineSegment[][]; truncatedCount: number } {
  const rawLines = content.split(/\r?\n/);
  const limit = maxLines !== undefined && maxLines > 0 ? Math.min(maxLines, rawLines.length) : rawLines.length;
  const truncatedCount = Math.max(0, rawLines.length - limit);

  const lines: ScriptLineSegment[][] = [];
  let lineOffset = 0;
  let rangeIdx = 0;

  for (let i = 0; i < rawLines.length; i += 1) {
    const lineText = rawLines[i] ?? '';
    const lineStart = lineOffset;
    const lineEnd = lineStart + lineText.length;
    lineOffset = lineEnd + 1;

    while (rangeIdx < ranges.length && ranges[rangeIdx]!.to <= lineStart) {
      rangeIdx += 1;
    }

    if (i >= limit) break;

    if (lineText.length === 0) {
      lines.push([{ text: '\u00A0' }]);
      continue;
    }

    const segments: ScriptLineSegment[] = [];
    let pos = lineStart;
    let scanIdx = rangeIdx;

    while (scanIdx < ranges.length) {
      const token = ranges[scanIdx]!;
      if (token.from >= lineEnd) break;

      const sliceFrom = Math.max(lineStart, token.from);
      const sliceTo = Math.min(lineEnd, token.to);

      if (sliceFrom > pos) {
        segments.push({ text: content.slice(pos, sliceFrom) });
      }
      if (sliceTo > sliceFrom) {
        segments.push({
          text: content.slice(sliceFrom, sliceTo),
          kind: token.kind,
        });
      }
      pos = Math.max(pos, sliceTo);
      if (token.to <= lineEnd) {
        scanIdx += 1;
      } else {
        break;
      }
    }

    if (pos < lineEnd) {
      segments.push({ text: content.slice(pos, lineEnd) });
    }

    lines.push(segments.length > 0 ? segments : [{ text: lineText }]);
  }

  return { lines, truncatedCount };
}

const SIZE_STYLES: Record<
  WodBlockCardSize,
  {
    headerPad: string;
    bodyPad: string;
    titleText: string;
    codeText: string;
    metaText: string;
    badgeText: string;
  }
> = {
  compact: {
    headerPad: 'px-3 py-1.5',
    bodyPad: 'px-3 py-2.5',
    titleText: 'text-xs',
    codeText: 'text-xs leading-relaxed',
    metaText: 'text-[11px]',
    badgeText: 'text-[10px] px-2 py-0.5',
  },
  default: {
    headerPad: 'px-3.5 py-2',
    bodyPad: 'px-3.5 py-3',
    titleText: 'text-sm',
    codeText: 'text-[13px] leading-relaxed',
    metaText: 'text-xs',
    badgeText: 'text-[11px] px-2.5 py-0.5',
  },
  tv: {
    headerPad: 'px-5 py-3',
    bodyPad: 'px-5 py-4',
    titleText: 'text-base',
    codeText: 'text-[15px] leading-7',
    metaText: 'text-xs',
    badgeText: 'text-[11px] px-2.5 py-0.5',
  },
};

export const WodBlockCard: React.FC<WodBlockCardProps> = ({
  dialect = 'time',
  title,
  content = '',
  timerHint,
  statementCount,
  size = 'default',
  maxLines,
  showHeader = true,
  showTruncationNotice = true,
  emptyMessage,
  focusProps,
  onClick,
  className,
  'data-testid': dataTestId,
}) => {
  const isTime = dialect === 'time';
  const isInteractive = Boolean(onClick || focusProps);
  const scale = SIZE_STYLES[size];

  const { lines, truncatedCount } = useMemo(() => {
    const trimmedRight = content.replace(/\s+$/, '');
    if (!trimmedRight) {
      return { lines: [] as ScriptLineSegment[][], truncatedCount: 0 };
    }
    const ranges = extractTokenRanges(trimmedRight);
    return buildHighlightedLines(trimmedRight, ranges, maxLines);
  }, [content, maxLines]);

  const cardSurfaceClass = cn(
    'flex flex-col overflow-hidden rounded-xl border bg-card text-left transition-colors',
    isTime ? 'border-metric-time/35' : 'border-metric-effort/35',
    isInteractive &&
      (isTime
        ? 'tv-focusable cursor-pointer hover:border-metric-time/65 hover:bg-card'
        : 'tv-focusable cursor-pointer hover:border-metric-effort/65 hover:bg-card'),
    className,
  );

  const headerStripClass = cn(
    'flex shrink-0 items-center justify-between gap-3 border-b',
    scale.headerPad,
    isTime
      ? 'border-metric-time/20 bg-metric-time/10'
      : 'border-metric-effort/20 bg-metric-effort/10',
  );

  const dialectBadgeClass = cn(
    'inline-flex shrink-0 items-center gap-1.5 rounded-full border font-sans font-bold uppercase tracking-wider',
    scale.badgeText,
    isTime
      ? 'border-metric-time/35 bg-metric-time/15 text-metric-time'
      : 'border-metric-effort/35 bg-metric-effort/15 text-metric-effort',
  );

  const innerContent = (
    <>
      {showHeader && (
        <div className={headerStripClass}>
          <div className="flex min-w-0 items-center gap-2.5">
            {onClick && (
              <Play
                className={cn(
                  'h-4 w-4 shrink-0',
                  isTime ? 'text-metric-time' : 'text-metric-effort',
                )}
                aria-hidden="true"
              />
            )}
            <span className={dialectBadgeClass} data-dialect={dialect}>
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-85"
                aria-hidden="true"
              />
              <span>{isTime ? 'timer' : 'log'}</span>
            </span>
            {title && (
              <span className={cn('truncate font-semibold text-foreground', scale.titleText)}>
                {title}
              </span>
            )}
          </div>

          {(timerHint || (statementCount !== undefined && statementCount > 0)) && (
            <div className={cn('flex shrink-0 items-center gap-2 tabular-nums', scale.metaText)}>
              {timerHint && (
                <span className="inline-flex items-center gap-1 rounded bg-metric-time/15 px-2 py-0.5 font-mono font-semibold text-metric-time">
                  <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{timerHint}</span>
                </span>
              )}
              {statementCount !== undefined && statementCount > 0 && (
                <span className="font-mono text-muted-foreground">
                  {statementCount} {statementCount === 1 ? 'step' : 'steps'}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {(lines.length > 0 || emptyMessage) && (
        <div
          className={cn(
            'min-h-0 flex-1 font-mono tabular-nums text-foreground',
            scale.bodyPad,
            scale.codeText,
          )}
        >
          {lines.length > 0 ? (
            <div className="flex flex-col">
              {lines.map((segments, lineIdx) => (
                <div key={lineIdx} className="whitespace-pre-wrap break-words">
                  {segments.map((segment, segIdx) =>
                    segment.kind ? (
                      <span
                        key={segIdx}
                        data-metric-type={segment.kind}
                        className={HIGHLIGHT_CLASS_MAP[segment.kind]}
                      >
                        {segment.text}
                      </span>
                    ) : (
                      <React.Fragment key={segIdx}>{segment.text}</React.Fragment>
                    ),
                  )}
                </div>
              ))}
              {showTruncationNotice && truncatedCount > 0 && (
                <div className="mt-1 font-sans text-xs text-muted-foreground">
                  +{truncatedCount} more {truncatedCount === 1 ? 'line' : 'lines'}
                </div>
              )}
            </div>
          ) : (
            <p className="font-sans text-sm text-muted-foreground">{emptyMessage}</p>
          )}
        </div>
      )}
    </>
  );

  if (isInteractive) {
    return (
      <button
        type="button"
        {...focusProps}
        onClick={onClick}
        data-testid={dataTestId}
        className={cn(cardSurfaceClass, 'w-full')}
      >
        {innerContent}
      </button>
    );
  }

  return (
    <div data-testid={dataTestId} className={cardSurfaceClass}>
      {innerContent}
    </div>
  );
};
