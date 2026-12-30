/**
 * ReceiverLibraryPanel — 10-foot TV library browser for Chromecast.
 *
 * Level 1 (`notebooks`): Subscribed notebooks grid + live focus inspector.
 * Level 2 (`notebook`): Drilled-in notebook list with D-pad sort cycle,
 * runnable-only & tag filters, pagination, live script preview pane, and
 * contextual Year/Month/A–Z jump rail.
 */

import React from 'react';
import {
    ArrowLeft,
    ArrowUpDown,
    BookOpen,
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    Clock,
    FileText,
    Play,
    Rss,
    X,
} from 'lucide-react';
import { WodWikiWordmark } from '@/components/atoms/WodWikiBrand';
import { WodBlockCard } from '@/components/molecules/WodBlockCard';
import { TvMenuButton } from '@/components/organisms/cast/TvSideMenu';
import type { FocusProps } from '@/hooks/useSpatialNavigation';
import { librarySortLabel, nextLibrarySort } from '@/services/cast/rpc/castLibraryModel';
import type {
    LibraryBrowseEventPayload,
    RpcLibraryEntry,
    RpcLibraryState,
    RpcNotebookBrowseState,
} from '@/services/cast/rpc/RpcMessages';

export interface ReceiverLibraryPanelProps {
    library: RpcLibraryState | null;
    /** Currently focused D-pad element id (`useSpatialNavigation().focusedId`). */
    focusedId?: string | null;
    /** Legacy callback to open a notebook route on the connected browser. */
    onOpenNotebook: (href: string) => void;
    /** Structured library browse RPC event dispatcher (`open-notebook`, `set-query`, `open-note`, `list-notebooks`). */
    onLibraryBrowse?: (payload: LibraryBrowseEventPayload) => void;
    /** Spatial-navigation focus prop factory from `useSpatialNavigation`. */
    getFocusProps?: (id: string) => FocusProps;
    /** Opens the TV side menu (settings, Back to Library, Disconnect). */
    onOpenMenu?: () => void;
}

function notebookOriginIcon(entry: RpcLibraryEntry) {
    if (entry.notebookId === 'journal' || entry.origin === 'user') {
        return <CalendarDays className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />;
    }
    if (entry.origin === 'core') {
        return <BookOpen className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />;
    }
    return <Rss className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />;
}

function parseFocusedIndex(focusedId: string | null | undefined, prefix: string): number {
    if (!focusedId || !focusedId.startsWith(prefix)) return 0;
    const idx = Number.parseInt(focusedId.slice(prefix.length), 10);
    return Number.isInteger(idx) && idx >= 0 ? idx : 0;
}

function formatDateSpan(firstDate?: string, latestDate?: string): string | null {
    if (firstDate && latestDate && firstDate !== latestDate) {
        return `${firstDate} – ${latestDate}`;
    }
    return latestDate ?? firstDate ?? null;
}

export const ReceiverLibraryPanel: React.FC<ReceiverLibraryPanelProps> = ({
    library,
    focusedId,
    onOpenNotebook,
    onLibraryBrowse,
    getFocusProps,
    onOpenMenu,
}) => {
    const emitBrowse = (payload: LibraryBrowseEventPayload) => {
        if (onLibraryBrowse) {
            onLibraryBrowse(payload);
            return;
        }
        if (payload.action === 'open-notebook' && payload.href) {
            onOpenNotebook(payload.href);
        }
    };

    const activeNotebook: RpcNotebookBrowseState | null =
        library?.view === 'notebook' ? (library.activeNotebook ?? null) : null;

    if (!library || (library.entries.length === 0 && !activeNotebook)) {
        return (
            <div className="flex h-full w-full flex-col items-center justify-center bg-background px-12 text-foreground">
                <div className="flex max-w-xl flex-col items-center rounded-2xl border border-border bg-card px-10 py-8 text-center">
                    <WodWikiWordmark size="md" />
                    <BookOpen className="mt-6 h-8 w-8 text-primary" aria-hidden="true" />
                    <h1 className="mt-4 text-2xl font-bold tracking-tight text-foreground">
                        No subscribed notebooks yet
                    </h1>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        Subscribe to a feed or add notes to a notebook in the connected browser to browse and launch workouts from your TV.
                    </p>
                </div>
            </div>
        );
    }

    if (activeNotebook) {
        const focusedNoteIdx = Math.min(
            parseFocusedIndex(focusedId, 'lib-note-'),
            Math.max(0, activeNotebook.items.length - 1),
        );
        const focusedNote = activeNotebook.items[focusedNoteIdx] ?? null;
        const hasFilter = Boolean(
            activeNotebook.filter.runnableOnly ||
            activeNotebook.filter.tag ||
            activeNotebook.filter.jump,
        );
        const totalPages = Math.max(1, Math.ceil(activeNotebook.filteredCount / activeNotebook.limit));
        const currentPage = Math.floor(activeNotebook.offset / activeNotebook.limit) + 1;
        const hasPrev = activeNotebook.offset > 0;
        const hasNext = activeNotebook.offset + activeNotebook.items.length < activeNotebook.filteredCount;

        return (
            <div
                data-nav-root="true"
                className="flex h-full w-full flex-col gap-4 overflow-hidden bg-background px-10 py-7 text-foreground"
            >
                {/* Header */}
                <header className="flex shrink-0 items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-4">
                        <button
                            type="button"
                            {...(getFocusProps ? getFocusProps('lib-back') : {})}
                            onClick={() => emitBrowse({ action: 'list-notebooks' })}
                            className="tv-focusable inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:border-primary/60"
                        >
                            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                            <span>Library</span>
                        </button>
                        <h1 className="truncate text-2xl font-bold tracking-tight text-foreground">
                            {activeNotebook.title}
                        </h1>
                        {activeNotebook.sourceLabel && (
                            <span className="shrink-0 rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
                                {activeNotebook.sourceLabel}
                            </span>
                        )}
                    </div>
                    <div className="flex shrink-0 items-center gap-4">
                        <span className="font-mono text-xs tabular-nums text-muted-foreground">
                            {activeNotebook.filteredCount === 0
                                ? `0 of ${activeNotebook.totalCount} notes`
                                : `Showing ${activeNotebook.offset + 1}–${activeNotebook.offset + activeNotebook.items.length} of ${activeNotebook.filteredCount}`}
                        </span>
                        {onOpenMenu && (
                            <TvMenuButton onOpen={onOpenMenu} getFocusProps={getFocusProps} />
                        )}
                    </div>
                </header>

                {/* Sort & Filter Toolbar */}
                <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                    <button
                        type="button"
                        {...(getFocusProps ? getFocusProps('lib-sort') : {})}
                        onClick={() =>
                            emitBrowse({
                                action: 'set-query',
                                notebookId: activeNotebook.notebookId,
                                sort: nextLibrarySort(activeNotebook.sort),
                                filter: activeNotebook.filter,
                                offset: 0,
                            })
                        }
                        className="tv-focusable inline-flex cursor-pointer items-center gap-2 inline-flex min-h-11 items-center rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground transition-colors"
                    >
                        <ArrowUpDown className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        <span>Sort: {librarySortLabel(activeNotebook.sort)}</span>
                    </button>

                    <button
                        type="button"
                        {...(getFocusProps ? getFocusProps('lib-filter-runnable') : {})}
                        aria-pressed={Boolean(activeNotebook.filter.runnableOnly)}
                        onClick={() =>
                            emitBrowse({
                                action: 'set-query',
                                notebookId: activeNotebook.notebookId,
                                sort: activeNotebook.sort,
                                filter: {
                                    ...activeNotebook.filter,
                                    runnableOnly: !activeNotebook.filter.runnableOnly,
                                    jump: null,
                                },
                                offset: 0,
                            })
                        }
                        className={`tv-focusable inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors ${
                            activeNotebook.filter.runnableOnly
                                ? 'border-primary bg-primary/15 text-primary'
                                : 'border-border bg-card text-foreground'
                        }`}
                    >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Runnable only</span>
                    </button>

                    {activeNotebook.availableTags.map((facet, idx) => {
                        const isActive =
                            activeNotebook.filter.tag?.toLowerCase() === facet.tag.toLowerCase();
                        return (
                            <button
                                key={facet.tag}
                                type="button"
                                {...(getFocusProps ? getFocusProps(`lib-tag-${idx}`) : {})}
                                aria-pressed={isActive}
                                onClick={() =>
                                    emitBrowse({
                                        action: 'set-query',
                                        notebookId: activeNotebook.notebookId,
                                        sort: activeNotebook.sort,
                                        filter: {
                                            ...activeNotebook.filter,
                                            tag: isActive ? null : facet.tag,
                                            jump: null,
                                        },
                                        offset: 0,
                                    })
                                }
                                className={`tv-focusable inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                                    isActive
                                        ? 'border-primary bg-primary/15 text-primary'
                                        : 'border-border bg-card text-muted-foreground'
                                }`}
                            >
                                <span>#{facet.tag}</span>
                                <span className="font-mono tabular-nums opacity-75">{facet.count}</span>
                            </button>
                        );
                    })}

                    {hasFilter && (
                        <button
                            type="button"
                            {...(getFocusProps ? getFocusProps('lib-filter-clear') : {})}
                            onClick={() =>
                                emitBrowse({
                                    action: 'set-query',
                                    notebookId: activeNotebook.notebookId,
                                    sort: activeNotebook.sort,
                                    filter: { runnableOnly: false, tag: null, jump: null },
                                    offset: 0,
                                })
                            }
                            className="tv-focusable inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-muted px-3 py-2 text-xs font-medium text-foreground transition-colors"
                        >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Clear</span>
                        </button>
                    )}
                </div>

                {/* Main Stage: 50/50 Split — Note List | Live Script Preview (+ Contextual Jump Rail) */}
                <div
                    className={`grid min-h-0 flex-1 gap-5 ${
                        activeNotebook.jumpBuckets.length > 1
                            ? 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]'
                            : 'grid-cols-2'
                    }`}
                >
                    {/* Left: Note List */}
                    <div className="flex min-h-0 flex-col">
                        {activeNotebook.items.length === 0 ? (
                            <div className="flex flex-col items-start gap-4 rounded-2xl border border-border bg-card p-7">
                                <p className="text-base font-medium text-foreground">
                                    No notes match the active filters.
                                </p>
                                <p className="text-sm text-muted-foreground">
                                    Clear the active tag or runnable filter to restore all {activeNotebook.totalCount} notes in {activeNotebook.title}.
                                </p>
                                <button
                                    type="button"
                                    {...(getFocusProps ? getFocusProps('lib-empty-clear') : {})}
                                    onClick={() =>
                                        emitBrowse({
                                            action: 'set-query',
                                            notebookId: activeNotebook.notebookId,
                                            sort: activeNotebook.sort,
                                            filter: { runnableOnly: false, tag: null, jump: null },
                                            offset: 0,
                                        })
                                    }
                                    className="tv-focusable cursor-pointer rounded-xl border border-primary bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
                                >
                                    Clear filters
                                </button>
                            </div>
                        ) : (
                            <>
                                <div className="hide-scrollbar flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2.5 py-2">
                                    {activeNotebook.items.map((note, idx) => (
                                        <button
                                            key={note.noteId}
                                            type="button"
                                            {...(getFocusProps ? getFocusProps(`lib-note-${idx}`) : {})}
                                            onClick={() =>
                                                emitBrowse({
                                                    action: 'open-note',
                                                    notebookId: activeNotebook.notebookId,
                                                    href: note.href,
                                                })
                                            }
                                            className="tv-focusable flex w-full shrink-0 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-2.5 text-left transition-colors"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center justify-between gap-3">
                                                    <span className="truncate text-base font-semibold text-foreground">
                                                        {note.title}
                                                    </span>
                                                    <div className="flex shrink-0 items-center gap-2">
                                                        {note.timerHint && (
                                                            <span className="inline-flex items-center gap-1 rounded bg-metric-time/15 px-2 py-0.5 font-mono text-xs tabular-nums text-metric-time">
                                                                <Clock className="h-3 w-3" aria-hidden="true" />
                                                                {note.timerHint}
                                                            </span>
                                                        )}
                                                        {note.date && (
                                                            <span className="font-mono text-xs tabular-nums text-muted-foreground">
                                                                {note.date}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="mt-1.5 flex items-center gap-2.5 text-xs">
                                                    {note.runnableCount > 0 ? (
                                                        <span className="inline-flex items-center gap-1 font-medium tabular-nums text-primary">
                                                            <Play className="h-3 w-3" aria-hidden="true" />
                                                            {note.runnableCount} {note.runnableCount === 1 ? 'workout' : 'workouts'}
                                                        </span>
                                                    ) : (
                                                        <span className="inline-flex items-center gap-1 text-muted-foreground">
                                                            <FileText className="h-3 w-3" aria-hidden="true" />
                                                            Reference note
                                                        </span>
                                                    )}
                                                    {(note.tags ?? []).slice(0, 3).map((tag) => (
                                                        <span key={tag} className="text-muted-foreground">
                                                            #{tag}
                                                        </span>
                                                    ))}
                                                </div>
                                            </div>
                                            <ChevronRight
                                                className={`h-4 w-4 shrink-0 transition-colors ${
                                                    focusedNoteIdx === idx ? 'text-primary' : 'text-muted-foreground/50'
                                                }`}
                                                aria-hidden="true"
                                            />
                                        </button>
                                    ))}
                                </div>

                                {activeNotebook.filteredCount > activeNotebook.limit && (
                                    <div className="flex shrink-0 items-center justify-between gap-3 pt-3">
                                        {hasPrev ? (
                                            <button
                                                type="button"
                                                {...(getFocusProps ? getFocusProps('lib-page-prev') : {})}
                                                onClick={() =>
                                                    emitBrowse({
                                                        action: 'set-query',
                                                        notebookId: activeNotebook.notebookId,
                                                        sort: activeNotebook.sort,
                                                        filter: activeNotebook.filter,
                                                        offset: Math.max(0, activeNotebook.offset - activeNotebook.limit),
                                                    })
                                                }
                                                className="tv-focusable inline-flex cursor-pointer items-center gap-1.5 inline-flex min-h-11 items-center rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground"
                                            >
                                                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                                                <span>Previous {activeNotebook.limit}</span>
                                            </button>
                                        ) : (
                                            <span />
                                        )}

                                        <span className="font-mono text-xs tabular-nums text-muted-foreground">
                                            Page {currentPage} of {totalPages}
                                        </span>

                                        {hasNext ? (
                                            <button
                                                type="button"
                                                {...(getFocusProps ? getFocusProps('lib-page-next') : {})}
                                                onClick={() =>
                                                    emitBrowse({
                                                        action: 'set-query',
                                                        notebookId: activeNotebook.notebookId,
                                                        sort: activeNotebook.sort,
                                                        filter: activeNotebook.filter,
                                                        offset: activeNotebook.offset + activeNotebook.limit,
                                                    })
                                                }
                                                className="tv-focusable inline-flex cursor-pointer items-center gap-1.5 inline-flex min-h-11 items-center rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground"
                                            >
                                                <span>Next {activeNotebook.limit}</span>
                                                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                                            </button>
                                        ) : (
                                            <span />
                                        )}
                                    </div>
                                )}
                            </>
                        )}
                    </div>

                    {/* Center-Right: Live Workout Preview Pane */}
                    <aside className="flex min-h-0 flex-col justify-between overflow-hidden rounded-2xl border border-border bg-muted/60 p-6">
                        {focusedNote ? (
                            <>
                                <div className="min-h-0 flex flex-1 flex-col">
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                        {focusedNote.date ? (
                                            <span className="font-mono tabular-nums text-muted-foreground">
                                                {focusedNote.date}
                                            </span>
                                        ) : (
                                            <span className="text-muted-foreground">{activeNotebook.title}</span>
                                        )}
                                        {!focusedNote.contentPreview && focusedNote.timerHint && (
                                            <span className="inline-flex items-center gap-1 rounded bg-metric-time/15 px-2 py-0.5 font-mono tabular-nums text-metric-time">
                                                <Clock className="h-3 w-3" aria-hidden="true" />
                                                {focusedNote.timerHint}
                                            </span>
                                        )}
                                    </div>

                                    <h2 className="mt-2.5 break-words text-xl font-bold leading-snug text-foreground">
                                        {focusedNote.title}
                                    </h2>

                                    {(focusedNote.tags?.length ?? 0) > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-1.5">
                                            {focusedNote.tags!.slice(0, 4).map((tag) => (
                                                <span
                                                    key={tag}
                                                    className="rounded-full bg-card px-2.5 py-0.5 text-xs text-muted-foreground"
                                                >
                                                    #{tag}
                                                </span>
                                            ))}
                                        </div>
                                    )}

                                    <WodBlockCard
                                        dialect={focusedNote.runnableCount > 0 ? 'time' : 'log'}
                                        timerHint={focusedNote.timerHint}
                                        content={focusedNote.contentPreview}
                                        size="tv"
                                        maxLines={8}
                                        emptyMessage="Open note on browser to view full contents."
                                        className="mt-4 min-h-0 flex-1"
                                    />
                                </div>

                                <div className="mt-4 flex shrink-0 items-center justify-between border-t border-border pt-3 text-xs">
                                    <span className="tabular-nums text-muted-foreground">
                                        {focusedNote.blockCount} {focusedNote.blockCount === 1 ? 'block' : 'blocks'} · {focusedNote.runnableCount} runnable
                                    </span>
                                    <span className="font-medium text-primary">
                                        {focusedNote.runnableCount > 0 ? 'Press Select to view blocks' : 'Press Select to open'}
                                    </span>
                                </div>
                            </>
                        ) : (
                            <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
                                Highlight a note to preview its workout script.
                            </div>
                        )}
                    </aside>

                    {/* Far-Right: Contextual Jump Rail */}
                    {activeNotebook.jumpBuckets.length > 1 && (
                        <nav
                            aria-label="Quick jump"
                            className={`hide-scrollbar shrink-0 overflow-y-auto p-1.5 ${
                                activeNotebook.jumpBuckets.length > 9
                                    ? 'grid grid-cols-2 content-start gap-1.5'
                                    : 'flex flex-col gap-1.5'
                            }`}
                        >
                            {activeNotebook.jumpBuckets.map((bucket, idx) => {
                                const nextBucket = activeNotebook.jumpBuckets[idx + 1];
                                const isCurrent =
                                    activeNotebook.offset >= bucket.firstIndex &&
                                    (nextBucket ? activeNotebook.offset < nextBucket.firstIndex : true);
                                return (
                                    <button
                                        key={bucket.key}
                                        type="button"
                                        {...(getFocusProps ? getFocusProps(`lib-jump-${idx}`) : {})}
                                        aria-current={isCurrent ? 'true' : undefined}
                                        onClick={() =>
                                            emitBrowse({
                                                action: 'set-query',
                                                notebookId: activeNotebook.notebookId,
                                                sort: activeNotebook.sort,
                                                filter: {
                                                    ...activeNotebook.filter,
                                                    jump: bucket.key,
                                                },
                                                offset: bucket.firstIndex,
                                            })
                                        }
                                        className={`tv-focusable cursor-pointer rounded-lg border py-1.5 text-center font-mono text-xs font-semibold tabular-nums transition-colors ${
                                            activeNotebook.jumpBuckets.length > 9
                                                ? 'min-w-[2.4rem] px-2'
                                                : 'min-w-[3.5rem] px-2.5'
                                        } ${
                                            isCurrent
                                                ? 'border-primary bg-primary/15 text-primary'
                                                : 'border-border bg-card text-muted-foreground'
                                        }`}
                                    >
                                        {bucket.label}
                                    </button>
                                );
                            })}
                        </nav>
                    )}
                </div>
            </div>
        );
    }

    // Level 1: Subscribed Notebooks + Focus Inspector
    const focusedIndex = Math.min(
        parseFocusedIndex(focusedId, 'library-'),
        Math.max(0, library.entries.length - 1),
    );
    const focusedNotebook = library.entries[focusedIndex] ?? library.entries[0];
    const dateSpan = focusedNotebook
        ? formatDateSpan(focusedNotebook.firstDate, focusedNotebook.latestDate)
        : null;

    return (
        <div
            data-nav-root="true"
            className="flex h-full w-full flex-col gap-5 overflow-hidden bg-background px-10 py-7 text-foreground"
        >
            <header className="flex shrink-0 items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                    <WodWikiWordmark size="md" />
                    <span className="h-5 w-px bg-border" aria-hidden="true" />
                    <h1 className="text-2xl font-bold tracking-tight text-foreground">
                        Library
                    </h1>
                    <span className="rounded-full bg-muted px-3 py-1 font-mono text-xs tabular-nums text-muted-foreground">
                        {library.entries.length} subscribed
                    </span>
                </div>

                <div className="flex items-center gap-4 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                        <kbd className="rounded border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-foreground">D-Pad</kbd>
                        Move
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <kbd className="rounded border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-foreground">Select</kbd>
                        Open
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                        <kbd className="rounded border border-border bg-card px-2 py-0.5 font-mono text-[11px] text-foreground">Back</kbd>
                        Up
                    </span>
                    {onOpenMenu && (
                        <TvMenuButton onOpen={onOpenMenu} getFocusProps={getFocusProps} />
                    )}
                </div>
            </header>

            <div className="grid min-h-0 flex-1 grid-cols-2 gap-6">
                {/* Left: 50% Subscribed Notebooks List */}
                <div className="hide-scrollbar flex min-h-0 flex-col gap-2.5 overflow-y-auto p-2.5">
                    {library.entries.map((entry, index) => {
                        const runnable = entry.runnableCount ?? entry.itemCount;
                        return (
                            <button
                                key={entry.notebookId}
                                type="button"
                                {...(getFocusProps ? getFocusProps(`library-${index}`) : {})}
                                onClick={() =>
                                    emitBrowse({
                                        action: 'open-notebook',
                                        notebookId: entry.notebookId,
                                        href: entry.href,
                                    })
                                }
                                className="tv-focusable flex w-full shrink-0 cursor-pointer items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3.5 text-left transition-colors"
                            >
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="inline-flex min-w-0 items-center gap-2 text-base font-semibold text-foreground">
                                            {notebookOriginIcon(entry)}
                                            <span className="truncate">{entry.title}</span>
                                        </span>
                                        {entry.latestDate && (
                                            <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                                                {entry.latestDate}
                                            </span>
                                        )}
                                    </div>

                                    <div className="mt-1.5 flex items-center gap-2.5 text-xs">
                                        <span className="text-muted-foreground">{entry.sourceLabel ?? 'Notebook'}</span>
                                        <span className="text-muted-foreground/50">·</span>
                                        <span className="whitespace-nowrap tabular-nums">
                                            <span className="font-medium text-primary">
                                                {runnable}
                                            </span>
                                            {runnable === entry.itemCount ? (
                                                <span className="font-medium text-primary">
                                                    {' '}{runnable === 1 ? 'workout' : 'workouts'}
                                                </span>
                                            ) : (
                                                <span className="text-muted-foreground">
                                                    {' '}/ {entry.itemCount} runnable
                                                </span>
                                            )}
                                        </span>
                                        {(entry.categories?.length ?? 0) > 0 && (
                                            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 capitalize text-muted-foreground">
                                                {entry.categories![0]}
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <ChevronRight
                                    className={`h-5 w-5 shrink-0 transition-colors ${
                                        focusedIndex === index ? 'text-primary' : 'text-muted-foreground/50'
                                    }`}
                                    aria-hidden="true"
                                />
                            </button>
                        );
                    })}
                </div>

                {/* Right: Live Focus Inspector */}
                {focusedNotebook && (
                    <aside className="flex min-h-0 flex-col justify-between overflow-hidden rounded-2xl border border-border bg-muted/60 p-6">
                        <div className="min-h-0 flex flex-1 flex-col">
                            <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 font-medium text-primary">
                                    {notebookOriginIcon(focusedNotebook)}
                                    <span>{focusedNotebook.sourceLabel ?? 'Subscribed'}</span>
                                </span>
                                {dateSpan && (
                                    <span className="font-mono tabular-nums text-muted-foreground">
                                        {dateSpan}
                                    </span>
                                )}
                            </div>

                            <h2 className="mt-4 break-words text-2xl font-bold tracking-tight text-foreground">
                                {focusedNotebook.title}
                            </h2>

                            <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
                                {focusedNotebook.description ||
                                    'Open this notebook to browse, sort, and launch its workouts on your TV clock.'}
                            </p>

                            {(focusedNotebook.previewTitles?.length ?? 0) > 0 && (
                                <div className="mt-5 min-h-0 flex-1 overflow-hidden">
                                    <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                        Included notes
                                    </div>
                                    <div className="divide-y divide-border/70 border-y border-border/70">
                                        {focusedNotebook.previewTitles!.slice(0, 6).map((title) => (
                                            <div
                                                key={title}
                                                className="truncate py-2.5 text-sm text-foreground"
                                            >
                                                {title}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="mt-4 flex shrink-0 items-center justify-between border-t border-border pt-3 text-xs">
                            <span className="tabular-nums text-muted-foreground">
                                {focusedNotebook.itemCount} notes · {focusedNotebook.runnableCount ?? focusedNotebook.itemCount} runnable
                            </span>
                            <span className="font-medium text-primary">
                                Press Select to browse
                            </span>
                        </div>
                    </aside>
                )}
            </div>
        </div>
    );
};
