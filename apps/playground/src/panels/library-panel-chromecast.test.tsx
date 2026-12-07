import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ReceiverLibraryPanel } from './library-panel-chromecast';
import type { LibraryBrowseEventPayload, RpcLibraryState } from '@/services/cast/rpc/RpcMessages';

const NOTEBOOKS_STATE: RpcLibraryState = {
    type: 'rpc-library-state',
    view: 'notebooks',
    activeNotebook: null,
    entries: [
        {
            notebookId: 'girls',
            title: 'The Girls Benchmarks',
            href: '/notebook/girls',
            itemCount: 26,
            runnableCount: 26,
            sourceLabel: 'Core',
            origin: 'core',
            description: 'Classic named benchmark workouts.',
            previewTitles: ['Angie', 'Barbara', 'Chelsea', 'Cindy'],
        },
        {
            notebookId: 'crossfit-programming',
            title: 'CrossFit Daily Programming',
            href: '/notebook/crossfit-programming',
            itemCount: 240,
            runnableCount: 192,
            sourceLabel: 'CrossFit Feed',
            origin: 'feed',
            firstDate: '2024-01-01',
            latestDate: '2026-12-01',
            description: 'Daily sessions across 2024–2026.',
            previewTitles: ['Threshold Engine', 'Heavy Front Squat'],
        },
    ],
};

const DRILLED_STATE: RpcLibraryState = {
    type: 'rpc-library-state',
    view: 'notebook',
    entries: NOTEBOOKS_STATE.entries,
    activeNotebook: {
        notebookId: 'crossfit-programming',
        title: 'CrossFit Daily Programming',
        sourceLabel: 'CrossFit Feed',
        href: '/notebook/crossfit-programming',
        sort: 'newest',
        filter: { runnableOnly: false, tag: null, jump: null },
        availableTags: [
            { tag: 'metcon', count: 120 },
            { tag: 'strength', count: 72 },
        ],
        jumpBuckets: [
            { key: '2026', label: '2026', count: 80, firstIndex: 0 },
            { key: '2025', label: '2025', count: 80, firstIndex: 80 },
        ],
        totalCount: 240,
        filteredCount: 240,
        offset: 0,
        limit: 24,
        items: [
            {
                noteId: 'n-1',
                title: 'Threshold Engine #240',
                href: '/notebook/crossfit-programming/2026-12-01/session-240',
                date: '2026-12-01',
                tags: ['metcon', 'erg'],
                blockCount: 1,
                runnableCount: 1,
                timerHint: '20:00',
                contentPreview: '20:00 EMOM\n18/14 Cal Row',
            },
            {
                noteId: 'n-2',
                title: 'Heavy Front Squat #239',
                href: '/notebook/crossfit-programming/2026-11-27/session-239',
                date: '2026-11-27',
                tags: ['strength'],
                blockCount: 1,
                runnableCount: 1,
                timerHint: '12:00',
                contentPreview: '12:00 Cap\n5x3 Front Squat',
            },
        ],
    },
};

describe('ReceiverLibraryPanel', () => {
    afterEach(() => {
        cleanup();
    });

    it('renders subscribed notebooks and updates the focus inspector based on focusedId', () => {
        const onBrowse = vi.fn<(p: LibraryBrowseEventPayload) => void>();
        const { rerender } = render(
            <ReceiverLibraryPanel
                library={NOTEBOOKS_STATE}
                focusedId="library-0"
                onOpenNotebook={vi.fn()}
                onLibraryBrowse={onBrowse}
            />,
        );

        expect(screen.getByText('2 subscribed')).toBeTruthy();
        expect(screen.getByText('Classic named benchmark workouts.')).toBeTruthy();

        rerender(
            <ReceiverLibraryPanel
                library={NOTEBOOKS_STATE}
                focusedId="library-1"
                onOpenNotebook={vi.fn()}
                onLibraryBrowse={onBrowse}
            />,
        );

        expect(screen.getByText('Daily sessions across 2024–2026.')).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: /CrossFit Daily Programming/ }));
        expect(onBrowse).toHaveBeenCalledWith({
            action: 'open-notebook',
            notebookId: 'crossfit-programming',
            href: '/notebook/crossfit-programming',
        });
    });

    it('supports sort cycling, runnable toggle, tag filter, jump rail, and preview pane in notebook drill-down', () => {
        const onBrowse = vi.fn<(p: LibraryBrowseEventPayload) => void>();
        const { container } = render(
            <ReceiverLibraryPanel
                library={DRILLED_STATE}
                focusedId="lib-note-1"
                onOpenNotebook={vi.fn()}
                onLibraryBrowse={onBrowse}
            />,
        );

        // Focus inspector reflects second note (lib-note-1) with tokenized WodBlockCard
        expect(container.textContent).toContain('5x3 Front Squat');

        fireEvent.click(screen.getByText('Sort: Newest'));
        expect(onBrowse).toHaveBeenCalledWith({
            action: 'set-query',
            notebookId: 'crossfit-programming',
            sort: 'oldest',
            filter: { runnableOnly: false, tag: null, jump: null },
            offset: 0,
        });

        fireEvent.click(screen.getByText('Runnable only'));
        expect(onBrowse).toHaveBeenCalledWith({
            action: 'set-query',
            notebookId: 'crossfit-programming',
            sort: 'newest',
            filter: { runnableOnly: true, tag: null, jump: null },
            offset: 0,
        });

        fireEvent.click(screen.getByRole('button', { name: /#metcon\s*120/ }));
        expect(onBrowse).toHaveBeenCalledWith({
            action: 'set-query',
            notebookId: 'crossfit-programming',
            sort: 'newest',
            filter: { runnableOnly: false, tag: 'metcon', jump: null },
            offset: 0,
        });

        fireEvent.click(screen.getByText('2025'));
        expect(onBrowse).toHaveBeenCalledWith({
            action: 'set-query',
            notebookId: 'crossfit-programming',
            sort: 'newest',
            filter: { runnableOnly: false, tag: null, jump: '2025' },
            offset: 80,
        });

        fireEvent.click(screen.getByText('Library'));
        expect(onBrowse).toHaveBeenCalledWith({ action: 'list-notebooks' });
    });

    it('renders recovery action when active filters yield zero notes', () => {
        const onBrowse = vi.fn<(p: LibraryBrowseEventPayload) => void>();
        const emptyFiltered: RpcLibraryState = {
            ...DRILLED_STATE,
            activeNotebook: {
                ...DRILLED_STATE.activeNotebook!,
                filter: { runnableOnly: true, tag: 'metcon' },
                filteredCount: 0,
                items: [],
            },
        };
        render(
            <ReceiverLibraryPanel
                library={emptyFiltered}
                onOpenNotebook={vi.fn()}
                onLibraryBrowse={onBrowse}
            />,
        );

        fireEvent.click(screen.getByText('Clear filters'));
        expect(onBrowse).toHaveBeenCalledWith({
            action: 'set-query',
            notebookId: 'crossfit-programming',
            sort: 'newest',
            filter: { runnableOnly: false, tag: null, jump: null },
            offset: 0,
        });
    });
});
