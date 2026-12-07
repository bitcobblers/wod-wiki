/**
 * preview-panel-chromecast.tsx — Chromecast receiver preview panel.
 * Shown when a note is loaded but no runtime is active.
 * Displays the workout title and aligned block cards for the user to browse.
 */

import React from 'react';
import type { WorkbenchDisplayState } from '@/services/cast/rpc/RpcMessages';
import type { FocusProps } from '@/hooks/useSpatialNavigation';
import { ArrowLeft } from 'lucide-react';
import { WodWikiWordmark } from '@/components/atoms/WodWikiBrand';
import { WodBlockCard } from '@/components/molecules/WodBlockCard';

export const ReceiverPreviewPanel: React.FC<{
    previewData: NonNullable<WorkbenchDisplayState['previewData']>;
    getFocusProps?: (id: string) => FocusProps;
    /** Called when user selects a workout block (click or D-Pad Select). */
    onBlockSelect?: (blockId: string, index: number) => void;
    /** Optional Back handler returning to the active notebook or library. */
    onBack?: () => void;
    /** Label for the back button (e.g. notebook title or 'Library'). */
    backLabel?: string;
}> = ({ previewData, getFocusProps, onBlockSelect, onBack, backLabel }) => {
    return (
        <div className="h-full w-full flex flex-col items-center bg-background overflow-hidden">
            {/* Header — optional back button + logo + title (fixed, does not scroll) */}
            <div className="relative w-full shrink-0 flex flex-col items-center gap-3 pt-8 pb-5 px-10">
                {onBack && (
                    <button
                        type="button"
                        {...(getFocusProps ? getFocusProps('preview-back') : {})}
                        onClick={onBack}
                        className="tv-focusable absolute left-10 top-8 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/60"
                    >
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                        <span>{backLabel ?? 'Library'}</span>
                    </button>
                )}
                <WodWikiWordmark size="md" />
                <div className="text-center max-w-2xl">
                    <h1 className="text-3xl font-bold text-foreground leading-tight">
                        {previewData.title}
                    </h1>
                    <p className="mt-1.5 text-muted-foreground text-base">Select a workout block to start</p>
                </div>
            </div>

            {/* Workout list — scrollable when content overflows */}
            <div className="flex-1 min-h-0 w-full max-w-3xl overflow-y-auto px-12">
                {previewData.blocks.length > 0 && (
                    <div className="flex flex-col gap-3.5 p-2.5 pb-4">
                        {previewData.blocks.map((block, index) => (
                            <WodBlockCard
                                key={block.id}
                                size="tv"
                                dialect={block.dialect === 'log' ? 'log' : 'time'}
                                title={block.title}
                                timerHint={block.timerHint}
                                statementCount={block.statementCount}
                                content={block.contentPreview}
                                maxLines={6}
                                focusProps={getFocusProps ? getFocusProps(`preview-block-${index}`) : undefined}
                                onClick={() => onBlockSelect?.(block.id, index)}
                            />
                        ))}
                    </div>
                )}
            </div>

            {/* Footer — status text (fixed, does not scroll) */}
            <div className="shrink-0 pb-8 px-12">
                <p className="text-xs text-muted-foreground/40 font-mono uppercase tracking-widest">
                    Ready
                </p>
            </div>
        </div>
    );
};
