import React from 'react';
import {
    useNextPreview,
    useOutputStatements,
    useScriptRuntime,
} from '@bitcobblers/wod-wiki-engine/react';
import { RuntimeStackView, LookaheadView } from '@/components/atoms/VisualStateComponents';
import { useDebugMode } from '@/contexts/DebugModeContext';
import { usePanelSize } from '@/panels/panel-system/PanelSizeContext';
import { cn } from '@/lib/utils';

export const VisualStatePanel: React.FC<{ showLookahead?: boolean }> = ({ showLookahead = true }) => {
    const runtime = useScriptRuntime();
    const { outputs } = useOutputStatements(runtime);
    const preview = useNextPreview();
    const { isDebugMode } = useDebugMode();
    const { isCompact } = usePanelSize();
    if (!runtime) return null;

    const visibleBlocks = [...runtime.stack.blocks].reverse();
    const ownerIndex = preview
        ? visibleBlocks.findIndex((b) => b.key.toString() === preview.block.key.toString())
        : -1;
    const ownerBlock = ownerIndex >= 0 ? visibleBlocks[ownerIndex] : undefined;
    const ownerRoundRaw = ownerBlock?.getMemoryByTag('round')[0]?.metrics[0] as unknown as
        | { current?: number; total?: number; value?: { current?: number; total?: number } }
        | undefined;
    const ownerRound = typeof ownerRoundRaw?.current === 'number' ? ownerRoundRaw : ownerRoundRaw?.value;
    const activeLeaf = visibleBlocks[visibleBlocks.length - 1];
    const isNextRound = Boolean(
        preview &&
        ownerRound?.current &&
        (ownerRound.total === undefined || ownerRound.current < ownerRound.total) &&
        (activeLeaf?.blockType === 'Rest' || (activeLeaf?.label?.toLowerCase().includes('rest') ?? false))
    );
    const nextRoundNumber = isNextRound && ownerRound?.current ? ownerRound.current + 1 : undefined;
    const nextRoundTotal = ownerRound?.total;
    const nextDepth = ownerIndex < 0 ? 1 : ownerIndex + 1;

    const wrapIndent = (depth: number, railClass: string, node: React.ReactNode): React.ReactNode => {
        let content = node;
        for (let i = 0; i < depth; i++) {
            content = <div className={railClass}>{content}</div>;
        }
        return content;
    };

    const dashedRailClassName =
        "ml-2.5 pl-3 border-l-[1.5px] border-dashed border-border/70 flex flex-col gap-1.5";

    return (
        <div className={cn(
            "h-full flex flex-col overflow-hidden bg-slate-50/50 dark:bg-slate-900/50",
            isCompact ? "p-2" : "p-4"
        )}>
            <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto">
                <RuntimeStackView runtime={runtime} outputs={outputs} debug={isDebugMode} />

                {showLookahead && preview && (
                    isNextRound && nextRoundNumber !== undefined ? (
                        wrapIndent(
                            Math.max(1, nextDepth - 1),
                            dashedRailClassName,
                            <div className="flex flex-col gap-1.5">
                                <div className="rounded-md border border-dashed border-border/70 bg-muted/25 px-3 py-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                    <span className="font-medium">
                                        Round <span className="font-mono font-bold text-foreground/80">{nextRoundNumber}</span>
                                        {nextRoundTotal !== undefined && <span className="font-mono"> / {nextRoundTotal}</span>}
                                    </span>
                                    <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground/80">
                                        Up next
                                    </span>
                                </div>
                                <div className={dashedRailClassName}>
                                    <LookaheadView runtime={runtime} />
                                </div>
                            </div>
                        )
                    ) : (
                        wrapIndent(
                            nextDepth,
                            dashedRailClassName,
                            <div className="flex flex-col gap-1">
                                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                                    Up Next
                                </span>
                                <LookaheadView runtime={runtime} />
                            </div>
                        )
                    )
                )}
            </div>
        </div>
    );
};

