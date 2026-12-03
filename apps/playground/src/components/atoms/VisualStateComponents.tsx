import React, { useState, useEffect, useMemo } from 'react';
import { IOutputStatement } from '@bitcobblers/wod-wiki-engine';
import { MetricType } from '@bitcobblers/wod-wiki-engine';
import { cn } from '@/lib/utils';
import { Clock, CheckCircle2, ListTree, Timer, Table2 } from 'lucide-react';
import { useTimerElapsed, useRoundDisplay, useScriptRuntime, useNextPreview } from '@/hooks/useRuntimeTimer';
import type { IScriptRuntime, IRuntimeBlock, MetricVisibility } from '@/hooks/useRuntimeTimer';
import { formatEffortLabel, formatTimeMMSS, MetricContainer } from '@bitcobblers/wod-wiki-engine';
import { MetricSourceRow } from '@/components/molecules/MetricSourceRow';
import { presentThemedGroup } from '@/components/metrics/presentation';
import { VisibilityBadge } from './VisibilityBadge';
import { useDebugMode } from '@/contexts/DebugModeContext';
import { BlockDebugDialog } from '@/components/organisms/track/BlockDebugDialog';

// ============================================================================
// History View
// ============================================================================

export function isCompletedWorkSegment(o: IOutputStatement): boolean {
    if (o.outputType !== 'segment') return false;
    const blockKey = (o.sourceBlockKey ?? '').toLowerCase();
    if (blockKey.startsWith('waiting-to-start') || blockKey.startsWith('session-root')) {
        return false;
    }
    const elapsedVal = o.getMetric(MetricType.Elapsed)?.value;
    const spanDuration = o.timeSpan.ended !== undefined
        ? o.timeSpan.ended - o.timeSpan.started
        : 0;
    const durationMs = typeof elapsedVal === 'number' && Number.isFinite(elapsedVal)
        ? elapsedVal
        : spanDuration;
    if (durationMs > 0) return true;
    return o.metrics.some(
        m =>
            m.type === MetricType.Effort ||
            m.type === MetricType.Rep ||
            m.type === MetricType.Distance ||
            m.type === MetricType.Resistance,
    );
}

export const HistorySummaryView: React.FC<{
    outputs: IOutputStatement[];
}> = ({ outputs }) => {
    // Filter for completed work segments, excluding zero-duration structural open/close markers
    const completedItems = outputs.filter(isCompletedWorkSegment);

    const totalDurationMs = completedItems.reduce((acc, curr) => {
        return acc + ((curr.getMetric(MetricType.Elapsed)?.value as number) ?? 0);
    }, 0);

    const formatDuration = (ms: number) => {
        const seconds = Math.floor(ms / 1000);
        const m = Math.floor(seconds / 60);
        const s = seconds % 60;
        return `${m}:${s.toString().padStart(2, '0')}`;
    };

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2 text-muted-foreground">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Completed</span>
                </div>
                <span className="font-mono font-medium">{completedItems.length}</span>
            </div>
            <div className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2 text-muted-foreground">
                    <Clock className="h-4 w-4" />
                    <span>Total Time</span>
                </div>
                <span className="font-mono font-medium">{formatDuration(totalDurationMs)}</span>
            </div>
        </div>
    );
};

// ============================================================================
// Stack View
// ============================================================================

const StackBlockItem: React.FC<{
    block: IRuntimeBlock;
    isLeaf: boolean;
    isRoot?: boolean;
    debug?: boolean;
}> = ({ block, isLeaf, isRoot = false, debug: debugProp }) => {
    // Consume debug context directly as fallback if prop not passed
    const { isDebugMode } = useDebugMode();
    const debug = debugProp ?? isDebugMode;
    const runtime = useScriptRuntime();
    const { elapsed, isRunning, timeSpans } = useTimerElapsed(block.key.toString());
    // Subscribe to round state for dynamic round label (updates reactively as rounds advance)
    const roundDisplay = useRoundDisplay(block);
    const [displayRows, setDisplayRows] = useState<MetricContainer[]>([]);
    const [promoteRows, setPromoteRows] = useState<MetricContainer[]>([]);
    const [privateRows, setPrivateRows] = useState<MetricContainer[]>([]);
    const [debugDialogOpen, setDebugDialogOpen] = useState(false);

    // Subscribe to metrics memory by visibility tier
    useEffect(() => {
        const updateRows = () => {
            // Display tier — always collected
            const displayLocs = block.getMetricMemoryByVisibility('display');
            setDisplayRows(displayLocs.map(loc => loc.metrics));

            if (debug) {
                // Promote & private tiers — only in debug mode
                const promoteLocs = block.getMetricMemoryByVisibility('promote');
                setPromoteRows(promoteLocs.map(loc => loc.metrics));

                const privateLocs = block.getMetricMemoryByVisibility('private');
                setPrivateRows(privateLocs.map(loc => loc.metrics));
            }
        };

        updateRows();

        // Subscribe to all metrics memory locations for reactivity
        const allLocs = debug
            ? [
                ...block.getMetricMemoryByVisibility('display'),
                ...block.getMetricMemoryByVisibility('promote'),
                ...block.getMetricMemoryByVisibility('private'),
            ]
            : block.getMetricMemoryByVisibility('display');

        const unsubscribes = allLocs.map(loc =>
            loc.subscribe(() => updateRows())
        );

        return () => unsubscribes.forEach(unsub => unsub());
    }, [block, debug]);

    // Only show timer if there are active or completed time spans (it's a time tracker)
    const hasTime = timeSpans.length > 0;

    /** Render a visibility-tagged section of metrics rows */
    const renderFragmentSection = (
        rows: MetricContainer[],
        visibility: MetricVisibility,
        showBadge: boolean,
        isLeaf: boolean
    ) => {
        if (rows.length === 0) return null;
        return (
            <div className="flex flex-col gap-0.5">
                {showBadge && <VisibilityBadge visibility={visibility} />}
                {rows.map((row, rowIdx) => (
                    <MetricSourceRow
                        key={`${visibility}-${rowIdx}`}
                        metrics={row}
                        size={isLeaf ? "normal" : "compact"}
                        isLeaf={isLeaf}
                    />
                ))}
            </div>
        );
    };

    // Counts-first labels: a round level reads "Round 2 / 3", every other
    // level keeps its plain label (session root always block.label).
    const isRoundLevel = !isLeaf && !isRoot && block.blockType !== 'SessionRoot' && roundDisplay != null;

    // Leaf metric chips grouped per display statement row — prototype .mt-chip:
    // small mono chips tinted by the metric hue (themed presentation tokens carry
    // the metric-* classes). Tokens repeating the leaf label (e.g. the effort
    // naming the exercise) are dropped when the label is already shown as the card title.
    const leafStatementRows = useMemo(() => {
        const label = block.label?.trim();
        return displayRows
            .map(row => {
                const tokens = presentThemedGroup([...row], 'runtime-badge').filter(t => t.visible);
                return label ? tokens.filter(t => t.label.trim() !== label) : tokens;
            })
            .filter(tokens => tokens.length > 0);
    }, [displayRows, block.label]);
    const isGroupedStatements = leafStatementRows.length > 1;

    // Debug inspect button — available on every block
    const inspectButton = debug && (
        <button
            onClick={() => setDebugDialogOpen(true)}
            className="h-7 w-7 rounded-md flex items-center justify-center hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shrink-0"
            title="Inspect block"
        >
            <Table2 className="h-4 w-4" />
        </button>
    );

    const extraDisplayRows: MetricContainer[] = isRoundLevel
        ? displayRows
              .map((row) =>
                  MetricContainer.from(
                      [...row].filter((m) => m.type !== MetricType.Rounds),
                      row.id,
                  ),
              )
              .filter((row) => row.length > 0)
        : displayRows;
    const roundCurrent = roundDisplay?.current ?? 0;
    const roundTotal = roundDisplay?.total;

    return (
        <div
            className={cn(
                "relative w-full",
                isLeaf ? "animate-in fade-in slide-in-from-left-1 duration-300" : ""
            )}
        >
            <div className={cn(
                "rounded-md border text-sm overflow-hidden transition-all",
                isLeaf
                    ? "bg-card shadow-sm border-primary/40 ring-1 ring-primary/15"
                    : "bg-muted/35 border-border/55 text-muted-foreground hover:bg-muted/45"
            )}>
                {isLeaf ? (
                    /* Active leaf card — prototype .stk-leaf: bold label on top,
                       metric chips + live timer chip in one wrapping row below. */
                    <div className="p-3">
                        <div className="flex items-center gap-2 min-w-0">
                            {block.label && (
                                <span className="text-[13.5px] font-bold tracking-tight text-foreground leading-tight">
                                    {block.label}
                                </span>
                            )}
                            {block.blockType && debug && (
                                <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-primary/5 text-primary/70 font-bold tracking-wider">
                                    {block.blockType}
                                </span>
                            )}
                            {inspectButton}
                        </div>

                        <div className="flex items-start gap-3 mt-2 min-w-0">
                            <div className="flex flex-col flex-1 min-w-0 divide-y divide-border/55">
                                {leafStatementRows.map((rowTokens, rowIdx) => (
                                    <div
                                        key={rowIdx}
                                        className="flex items-center flex-wrap gap-1 py-0.5 first:pt-0 last:pb-0 min-w-0"
                                    >
                                        {isGroupedStatements && (
                                            <span
                                                className="w-3.5 text-center font-mono text-[11px] font-bold text-muted-foreground/45 select-none shrink-0"
                                                aria-hidden="true"
                                            >
                                                {rowIdx === 0 ? '·' : '+'}
                                            </span>
                                        )}
                                        {rowTokens.map((token, idx) => token.renderKind === 'comment' ? (
                                            <span key={idx} className="text-[11.5px] italic text-muted-foreground select-text">
                                                {token.label}
                                            </span>
                                        ) : (
                                            <span
                                                key={idx}
                                                className={cn(
                                                    "inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[11.5px] font-bold tabular-nums transition-colors",
                                                    token.colorClasses
                                                )}
                                            >
                                                {token.icon && <span className="text-[11px] leading-none">{token.icon}</span>}
                                                {token.label}
                                            </span>
                                        ))}
                                    </div>
                                ))}
                            </div>

                            {hasTime && (
                                <div className={cn(
                                    "flex items-center gap-1.5 px-2 py-1 rounded-md font-mono text-[11.5px] font-bold tabular-nums shrink-0",
                                    isRunning
                                        ? "bg-primary/10 text-primary animate-pulse"
                                        : "bg-muted text-muted-foreground"
                                )}>
                                    <Timer className="h-3 w-3" />
                                    {formatTimeMMSS(elapsed)}
                                </div>
                            )}
                        </div>

                        {/* Block key — debug only */}
                        {debug && (
                            <div className="text-[10px] font-mono text-muted-foreground/60 truncate max-w-[200px] mt-1">
                                {block.key.toString()}
                            </div>
                        )}
                    </div>
                ) : (
                    <>
                        {/* Ledger row — compact header + segmented round progress bar */}
                        <div className="flex items-center justify-between gap-3 px-3 py-2">
                            <div className="flex items-baseline gap-2 min-w-0">
                                <span className="text-xs font-medium tracking-tight text-muted-foreground truncate">
                                    {isRoundLevel ? 'Round' : block.label}
                                </span>
                                {isRoundLevel && roundDisplay && (
                                    <span className="font-mono text-[14px] font-bold tracking-tight text-foreground tabular-nums leading-none">
                                        {roundDisplay.current}
                                        {roundDisplay.total !== undefined && (
                                            <span className="text-[11px] font-medium text-muted-foreground"> / {roundDisplay.total}</span>
                                        )}
                                    </span>
                                )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                                {hasTime && (
                                    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums text-foreground">
                                        <Timer className="h-3 w-3 shrink-0" />
                                        {formatTimeMMSS(elapsed)}
                                    </span>
                                )}
                                {inspectButton}
                            </div>
                        </div>

                        {extraDisplayRows.length > 0 && (
                            <div className="flex flex-col gap-1 px-3 pb-1.5">
                                {renderFragmentSection(extraDisplayRows, 'display', debug, isLeaf)}
                            </div>
                        )}

                        {isRoundLevel && roundTotal !== undefined && roundTotal > 0 && (
                            <div className="flex items-center gap-0.5 px-3 pb-1.5" aria-hidden="true">
                                {Array.from({ length: Math.min(roundTotal, 16) }, (_, i) => {
                                    const r = i + 1;
                                    const isDone = r < roundCurrent;
                                    const isCurrent = r === roundCurrent;
                                    return (
                                        <span
                                            key={r}
                                            className={cn(
                                                "h-1 flex-1 rounded-full transition-colors",
                                                isDone
                                                    ? "bg-metric-rounds/75"
                                                    : isCurrent
                                                        ? "bg-primary"
                                                        : "bg-border/70"
                                            )}
                                        />
                                    );
                                })}
                            </div>
                        )}
                    </>
                )}

                {/* Debug tiers — promote & private (always below header) */}
                {debug && (promoteRows.length > 0 || privateRows.length > 0) && (
                    <div className="flex flex-col gap-1 px-3 pb-2">
                        {renderFragmentSection(promoteRows, 'promote', true, isLeaf)}
                        {renderFragmentSection(privateRows, 'private', true, isLeaf)}
                    </div>
                )}
            </div>

            {/* Debug dialog */}
            {debug && (
                <BlockDebugDialog
                    open={debugDialogOpen}
                    onOpenChange={setDebugDialogOpen}
                    block={block}
                    runtime={runtime}
                />
            )}
        </div>
    );
};

/**
 * Determine which completed segment outputs should appear as history
 * underneath a given visible block in the RuntimeStackView.
 *
 * Each output is assigned to the closest visible ancestor still on the
 * stack. This ensures that when intermediate blocks are popped, deeper
 * descendant outputs "bubble up" and remain visible rather than being
 * orphaned.
 *
 * @param outputs     All output statements
 * @param blockIndex  Index of the visible block (0 = root)
 * @param totalVisible Total number of blocks currently visible
 */
export function getOutputsForHistoryBlock(
    outputs: IOutputStatement[],
    blockIndex: number,
    totalVisible: number
): IOutputStatement[] {
    return outputs.filter(o => {
        if (!isCompletedWorkSegment(o)) return false;
        // The output's parent was at depth stackLevel - 1. If that parent is
        // no longer on the stack, the closest visible ancestor is the deepest
        // block still visible (totalVisible - 1).
        const closestAncestorDepth = Math.min(o.stackLevel - 1, totalVisible - 1);
        return blockIndex === closestAncestorDepth;
    });
}

export const RuntimeStackView: React.FC<{
    runtime: IScriptRuntime;
    outputs: IOutputStatement[];
    debug?: boolean;
}> = ({ runtime, outputs, debug = false }) => {
    const blocks = runtime.stack.blocks; // Stack is usually Leaf -> Root. We want Root (Top) -> Leaf (Bottom).
    const visibleBlocks = [...blocks].reverse();
    const rootBlock = visibleBlocks[0];
    const isSessionRoot = Boolean(
        rootBlock &&
        (rootBlock.blockType === 'SessionRoot' || rootBlock.blockType === 'Root' || visibleBlocks.length > 1)
    );
    const isWaitingToStart = visibleBlocks[visibleBlocks.length - 1]?.blockType === 'WaitingToStart';
    const rootTimer = useTimerElapsed(isSessionRoot && rootBlock ? rootBlock.key.toString() : '');

    if (blocks.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center p-8 text-muted-foreground border-2 border-dashed rounded-lg bg-muted/10">
                <ListTree className="h-8 w-8 mb-2 opacity-20" />
                <span className="text-sm">No Active Blocks</span>
            </div>
        );
    }

    const formatDuration = (ms: number) => {
        const seconds = Math.floor(ms / 1000);
        const m = Math.floor(seconds / 60);
        const s = seconds % 60;
        return `${m}:${s.toString().padStart(2, '0')}`;
    };

    const describeOutput = (o: IOutputStatement) => {
        const effortText = formatEffortLabel(o.metrics.rawMetrics, { excludeStructural: true });
        const parts = [
            o.getMetric(MetricType.Rep)?.image ?? o.getMetric(MetricType.Rep)?.value,
            o.getMetric(MetricType.Distance)?.image,
            o.getMetric(MetricType.Resistance)?.image,
            effortText || (o.getMetric(MetricType.Effort)?.image ?? o.getMetric(MetricType.Effort)?.value),
        ]
            .filter((v): v is string | number => v !== undefined && v !== null && String(v).trim() !== '')
            .map(String);
        const elapsedMs =
            (o.getMetric(MetricType.Elapsed)?.value as number | undefined) ??
            (o.timeSpan.ended !== undefined ? o.timeSpan.ended - o.timeSpan.started : 0);
        return {
            id: o.id,
            label: parts.length > 0 ? parts.join(' ') : 'Completed set',
            elapsedMs,
        };
    };

    const readRound = (b: IRuntimeBlock) => {
        const loc = b.getMemoryByTag('round')[0];
        const raw = loc?.metrics[0] as unknown as
            | { current?: number; total?: number; value?: { current?: number; total?: number } }
            | undefined;
        const v = typeof raw?.current === 'number' ? raw : raw?.value;
        return v && typeof v.current === 'number' ? v : null;
    };

    const partitionByRound = (items: IOutputStatement[], currentRound?: number) => {
        const described = items.map((o) => {
            const rawR = o.getMetric(MetricType.Rounds)?.value;
            const rNum =
                typeof rawR === 'number'
                    ? rawR
                    : rawR && typeof rawR === 'object' && 'current' in rawR
                        ? Number((rawR as { current?: number }).current)
                        : undefined;
            return { ...describeOutput(o), round: Number.isFinite(rNum) ? rNum : undefined };
        });

        if (!currentRound || currentRound <= 1) {
            return {
                completedRounds: [] as Array<{ round: number; count: number; elapsedMs: number }>,
                currentItems: described,
            };
        }

        const hasExplicitRounds = described.some((d) => d.round !== undefined);
        if (hasExplicitRounds) {
            const byRound = new Map<number, { count: number; elapsedMs: number }>();
            const currentItems: typeof described = [];
            for (const d of described) {
                if (d.round !== undefined && d.round < currentRound) {
                    const prev = byRound.get(d.round) ?? { count: 0, elapsedMs: 0 };
                    byRound.set(d.round, { count: prev.count + 1, elapsedMs: prev.elapsedMs + d.elapsedMs });
                } else {
                    currentItems.push(d);
                }
            }
            return {
                completedRounds: [...byRound.entries()]
                    .sort((a, b) => a[0] - b[0])
                    .map(([round, v]) => ({ round, ...v })),
                currentItems,
            };
        }

        // Fallback when outputs don't carry MetricType.Round: split cycles by repeated first label.
        const firstLabel = described[0]?.label;
        const starts: number[] = [];
        if (firstLabel) {
            described.forEach((d, idx) => {
                if (d.label === firstLabel) starts.push(idx);
            });
        }
        const completedCount = currentRound - 1;
        if (starts.length >= completedCount) {
            const completedRounds: Array<{ round: number; count: number; elapsedMs: number }> = [];
            for (let r = 0; r < completedCount; r++) {
                const start = starts[r];
                const end = starts[r + 1] ?? described.length;
                const slice = described.slice(start, end);
                completedRounds.push({
                    round: r + 1,
                    count: slice.length,
                    elapsedMs: slice.reduce((acc, s) => acc + s.elapsedMs, 0),
                });
            }
            const tailStart = starts[completedCount] ?? described.length;
            return { completedRounds, currentItems: described.slice(tailStart) };
        }

        return {
            completedRounds: Array.from({ length: completedCount }, (_, i) => ({
                round: i + 1,
                count: Math.floor(described.length / completedCount),
                elapsedMs: 0,
            })),
            currentItems: [] as typeof described,
        };
    };

    // Correct Order: Root (Top) -> Leaf (Bottom)
    const allCompleted = outputs.filter(isCompletedWorkSegment);
    const sessionRootOutputs = getOutputsForHistoryBlock(outputs, 0, visibleBlocks.length);
    const completedOutputSessionMs = allCompleted.reduce(
        (acc, curr) => acc + ((curr.getMetric(MetricType.Elapsed)?.value as number) ?? 0),
        0,
    );
    const totalSessionMs = Math.max(completedOutputSessionMs, isWaitingToStart ? 0 : rootTimer.elapsed);
    const childBlocks = isSessionRoot ? visibleBlocks.slice(1) : visibleBlocks;
    const activeRoundsInfo = childBlocks.map(readRound).find(Boolean);
    const completedGroupsCount =
        sessionRootOutputs.length > 0
            ? sessionRootOutputs.length
            : activeRoundsInfo && activeRoundsInfo.current && activeRoundsInfo.current > 1
                ? activeRoundsInfo.current - 1
                : 0;

    const branchClassName = "ml-2.5 pl-3 border-l-[1.5px] border-border/70 flex flex-col gap-1.5";

    return (
        <div className="flex flex-col gap-1.5 relative">
            {isSessionRoot && (
                <div className="rounded-md border border-border/60 bg-muted/35 px-3 py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-muted-foreground">
                            Session
                        </span>
                        {rootBlock.label && rootBlock.label !== 'Round' && rootBlock.label !== 'Session' && (
                            <span className="text-xs font-semibold text-foreground truncate">{rootBlock.label}</span>
                        )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-muted-foreground shrink-0">
                        <span className="inline-flex items-center gap-1 rounded bg-background/70 border border-border/50 px-1.5 py-0.5 font-mono tabular-nums">
                            <span className="font-semibold text-foreground">{completedGroupsCount}</span> groups
                        </span>
                        <span className="inline-flex items-center gap-1 rounded bg-background/70 border border-border/50 px-1.5 py-0.5 font-mono tabular-nums">
                            <span className="font-semibold text-foreground">{allCompleted.length}</span> efforts
                        </span>
                        {totalSessionMs > 0 && (
                            <span className="font-mono font-semibold tabular-nums text-metric-time">
                                {formatDuration(totalSessionMs)}
                            </span>
                        )}
                    </div>
                </div>
            )}

            <div className={isSessionRoot ? branchClassName : 'flex flex-col gap-1.5'}>
                {childBlocks.map((block, idx) => {
                    const originalIndex = isSessionRoot ? idx + 1 : idx;
                    const isLeaf = originalIndex === visibleBlocks.length - 1;
                    const roundInfo = !isLeaf ? readRound(block) : null;
                    const levelOutputs = getOutputsForHistoryBlock(outputs, originalIndex, visibleBlocks.length);
                    const { currentItems } = partitionByRound(levelOutputs, roundInfo?.current);

                    return (
                        <div key={block.key.toString()} className={idx > 0 && !isLeaf ? branchClassName : 'flex flex-col gap-1.5'}>
                            <StackBlockItem
                                block={block}
                                isLeaf={isLeaf}
                                isRoot={originalIndex === 0 || block.blockType === 'SessionRoot'}
                                debug={debug}
                            />

                            {!isLeaf && currentItems.length > 0 && (
                                <div className={branchClassName}>
                                    <div className="rounded-md border border-border/55 bg-muted/25 px-2.5 py-1.5 flex flex-col gap-0.5 text-[11.5px]">
                                        {currentItems.map((item) => (
                                            <div key={item.id} className="flex items-center justify-between gap-3 min-w-0">
                                                <span className="inline-flex items-center gap-1.5 truncate text-foreground/85">
                                                    <CheckCircle2 className="h-3 w-3 shrink-0 text-muted-foreground/70" />
                                                    <span className="truncate">{item.label}</span>
                                                </span>
                                                <span className="font-mono tabular-nums text-muted-foreground shrink-0">
                                                    {formatDuration(item.elapsedMs)}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

// ============================================================================
// Lookahead View
// ============================================================================

export const LookaheadView: React.FC<{
    runtime: IScriptRuntime;
}> = () => {
    const preview = useNextPreview();

    if (!preview) {
        return (
            <div className="flex items-center gap-3 text-sm p-3 border border-dashed rounded-lg text-muted-foreground bg-muted/10">
                <CheckCircle2 className="h-4 w-4" />
                <span className="italic">End of section</span>
            </div>
        );
    }

    return (
        <div className="rounded-[10px] border border-dashed border-border/90 bg-muted/30 p-2.5 transition-all">
            {/* Next child metrics — rendered like a workout block card */}
            <MetricSourceRow
                metrics={preview.metrics}
                size="compact"
                isLeaf={false}
            />
        </div>
    );
};
