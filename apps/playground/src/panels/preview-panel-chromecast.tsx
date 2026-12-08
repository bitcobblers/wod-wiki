/**
 * preview-panel-chromecast.tsx — Chromecast receiver block selector panel (Level 3).
 *
 * Uses the same 50/50 split layout as Level 1 (Notebooks) and Level 2 (Notes):
 *  - Left 50%: D-pad-navigable vertical list of workout blocks in the note
 *  - Right 50%: Live metric-highlighted `WodBlockCard` script preview for the focused block
 */

import React from 'react';
import type { WorkbenchDisplayState } from '@/services/cast/rpc/RpcMessages';
import type { FocusProps } from '@/hooks/useSpatialNavigation';
import { ArrowLeft, ChevronRight, Clock, Play } from 'lucide-react';
import { WodWikiWordmark } from '@/components/atoms/WodWikiBrand';
import { WodBlockCard } from '@/components/molecules/WodBlockCard';
import { TvMenuButton } from '@/components/organisms/cast/TvSideMenu';

function parseFocusedBlockIndex(focusedId: string | null | undefined, length: number): number {
    if (length <= 0 || !focusedId || !focusedId.startsWith('preview-block-')) return 0;
    const idx = Number.parseInt(focusedId.slice('preview-block-'.length), 10);
    if (!Number.isInteger(idx) || idx < 0) return 0;
    return Math.min(idx, length - 1);
}

export const ReceiverPreviewPanel: React.FC<{
    previewData: NonNullable<WorkbenchDisplayState['previewData']>;
    /** Currently focused D-pad element id (`useSpatialNavigation().focusedId`). */
    focusedId?: string | null;
    getFocusProps?: (id: string) => FocusProps;
    /** Called when user selects a workout block (click or D-Pad Select). */
    onBlockSelect?: (blockId: string, index: number) => void;
    /** Optional Back handler returning to the active notebook or library. */
    onBack?: () => void;
    /** Label for the back button (e.g. notebook title or 'Library'). */
    backLabel?: string;
    /** Opens the TV side menu (settings, Back to Library, Disconnect). */
    onOpenMenu?: () => void;
}> = ({ previewData, focusedId, getFocusProps, onBlockSelect, onBack, backLabel, onOpenMenu }) => {
    const blocks = previewData.blocks;
    const focusedIndex = parseFocusedBlockIndex(focusedId, blocks.length);
    const focusedBlock = blocks[focusedIndex] ?? null;

    return (
        <div
            data-nav-root="true"
            className="flex h-full w-full flex-col gap-4 overflow-hidden bg-background px-10 py-7 text-foreground"
        >
            {/* Header — matches Level 1/2 top bar */}
            <header className="flex shrink-0 items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-4">
                    {onBack && (
                        <button
                            type="button"
                            {...(getFocusProps ? getFocusProps('preview-back') : {})}
                            onClick={onBack}
                            className="tv-focusable inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/60"
                        >
                            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                            <span>{backLabel ?? 'Library'}</span>
                        </button>
                    )}
                    <h1 className="truncate text-2xl font-bold tracking-tight text-foreground">
                        {previewData.title}
                    </h1>
                    <span className="shrink-0 rounded-full bg-muted px-3 py-1 font-mono text-xs tabular-nums text-muted-foreground">
                        {blocks.length} {blocks.length === 1 ? 'block' : 'blocks'}
                    </span>
                </div>

                <div className="flex shrink-0 items-center gap-4 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                        <kbd className="rounded border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-foreground">
                            Select
                        </kbd>
                        Start timer
                    </span>
                    <span className="h-4 w-px bg-border" aria-hidden="true" />
                    <WodWikiWordmark size="sm" />
                    {onOpenMenu && (
                        <TvMenuButton onOpen={onOpenMenu} getFocusProps={getFocusProps} />
                    )}
                </div>
            </header>

            {blocks.length === 0 ? (
                <div className="flex min-h-0 flex-1 flex-col items-center justify-center">
                    <div className="flex max-w-lg flex-col items-center rounded-2xl border border-border bg-card px-10 py-8 text-center">
                        <p className="text-lg font-semibold text-foreground">
                            No runnable workout blocks in this note
                        </p>
                        <p className="mt-2 text-sm text-muted-foreground">
                            Press Back to pick another workout or open the note in the connected browser.
                        </p>
                    </div>
                </div>
            ) : (
                <div className="grid min-h-0 flex-1 grid-cols-2 gap-6">
                    {/* Left 50%: Selectable Block List */}
                    <div className="hide-scrollbar flex min-h-0 flex-col gap-2.5 overflow-y-auto p-2.5">
                        {blocks.map((block, index) => {
                            const isFocused = focusedIndex === index;
                            return (
                                <button
                                    key={block.id}
                                    type="button"
                                    {...(getFocusProps ? getFocusProps(`preview-block-${index}`) : {})}
                                    onClick={() => onBlockSelect?.(block.id, index)}
                                    className="tv-focusable flex w-full shrink-0 cursor-pointer items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3.5 text-left transition-colors"
                                >
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2.5">
                                            <Play
                                                className={`h-4 w-4 shrink-0 ${
                                                    isFocused ? 'text-primary' : 'text-muted-foreground'
                                                }`}
                                                aria-hidden="true"
                                            />
                                            <span className="truncate text-base font-semibold text-foreground">
                                                {block.title}
                                            </span>
                                        </div>

                                        {(block.timerHint || block.statementCount > 0) && (
                                            <div className="mt-1.5 flex items-center gap-2.5 pl-6 text-xs">
                                                {block.timerHint && (
                                                    <span className="inline-flex items-center gap-1 rounded bg-metric-time/15 px-2 py-0.5 font-mono tabular-nums text-metric-time">
                                                        <Clock className="h-3 w-3" aria-hidden="true" />
                                                        {block.timerHint}
                                                    </span>
                                                )}
                                                {block.statementCount > 0 && (
                                                    <span className="tabular-nums text-muted-foreground">
                                                        {block.statementCount} steps
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    <ChevronRight
                                        className={`h-5 w-5 shrink-0 transition-colors ${
                                            isFocused ? 'text-primary' : 'text-muted-foreground/50'
                                        }`}
                                        aria-hidden="true"
                                    />
                                </button>
                            );
                        })}
                    </div>

                    {/* Right 50%: Live Script Preview Pane */}
                    <aside className="flex min-h-0 flex-col justify-between overflow-hidden rounded-2xl border border-border bg-muted/60 p-6">
                        {focusedBlock ? (
                            <>
                                <div className="flex min-h-0 flex-1 flex-col">
                                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                        <span className="font-mono tabular-nums">
                                            Block {focusedIndex + 1} of {blocks.length}
                                        </span>
                                        <span>Select a workout block to start</span>
                                    </div>

                                    <WodBlockCard
                                        dialect={focusedBlock.dialect === 'log' ? 'log' : 'time'}
                                        content={focusedBlock.contentPreview}
                                        size="tv"
                                        maxLines={12}
                                        emptyMessage="Press Select to load this block onto the TV timer."
                                        className="mt-4 min-h-0 flex-1"
                                    />
                                </div>

                                <div className="mt-4 flex shrink-0 items-center justify-between border-t border-border pt-3 text-xs">
                                    <span className="font-mono uppercase tracking-widest text-muted-foreground">
                                        Ready
                                    </span>
                                    <span className="font-medium text-primary">
                                        Press Select to start timer
                                    </span>
                                </div>
                            </>
                        ) : null}
                    </aside>
                </div>
            )}
        </div>
    );
};
