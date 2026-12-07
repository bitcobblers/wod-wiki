import { describe, expect, it } from 'vitest';
import {
    buildNotebookBrowseState,
    extractNoteCastSummary,
    nextLibrarySort,
    resolveRouteNotebookSlug,
    resolveRouteParentNotebookSlug,
    type CastLibraryNoteInput,
} from '../castLibraryModel';

const SAMPLE_ENTRY = {
    notebookId: 'crossfit-programming',
    title: 'CrossFit Programming',
    href: '/notebook/crossfit-programming',
    sourceLabel: 'CrossFit Feed',
};

function makeDatedNote(index: number, date: string, runnable = true, tags: string[] = ['metcon']): CastLibraryNoteInput {
    return {
        id: `n-${index}`,
        title: `Session ${String(index).padStart(3, '0')}`,
        href: `/notebook/crossfit-programming/${date}/session-${index}`,
        date,
        tags,
        rawContent: runnable
            ? `# Session ${index}\n\n\`\`\`wod\n15:00 AMRAP\n10 Thrusters\n10 Pull-Ups\n\`\`\``
            : `# Rest Note ${index}\n\n\`\`\`log\n20 min walk\n\`\`\``,
    };
}

describe('castLibraryModel', () => {
    it('extractNoteCastSummary distinguishes runnable wod/time blocks from log blocks', () => {
        const runnable = extractNoteCastSummary(makeDatedNote(1, '2026-12-01', true, ['metcon']));
        expect(runnable.blockCount).toBe(1);
        expect(runnable.runnableCount).toBe(1);
        expect(runnable.timerHint).toBe('15:00');
        expect(runnable.contentPreview).toContain('10 Thrusters');

        const logOnly = extractNoteCastSummary(makeDatedNote(2, '2026-12-01', false, ['recovery']));
        expect(logOnly.blockCount).toBe(1);
        expect(logOnly.runnableCount).toBe(0);
        expect(logOnly.timerHint).toBeUndefined();
    });

    it('sorts newest, oldest, title-asc, and title-desc and filters runnableOnly + tag', () => {
        const notes: CastLibraryNoteInput[] = [
            makeDatedNote(1, '2025-03-01', true, ['strength']),
            makeDatedNote(2, '2026-11-10', false, ['recovery']),
            makeDatedNote(3, '2026-12-05', true, ['metcon', 'strength']),
            { id: 'n-4', title: 'Alpha Benchmark', href: '/notebook/crossfit-programming/alpha', rawContent: '```wod\n10:00 Cap\n```', tags: ['metcon'] },
        ];

        const newest = buildNotebookBrowseState({
            notebook: SAMPLE_ENTRY,
            notes,
            query: { sort: 'newest', filter: {} },
        });
        expect(newest.items.map((i) => i.noteId)).toEqual(['n-3', 'n-2', 'n-1', 'n-4']);

        const oldest = buildNotebookBrowseState({
            notebook: SAMPLE_ENTRY,
            notes,
            query: { sort: 'oldest', filter: {} },
        });
        expect(oldest.items.map((i) => i.noteId)).toEqual(['n-1', 'n-2', 'n-3', 'n-4']);

        const alphaAsc = buildNotebookBrowseState({
            notebook: SAMPLE_ENTRY,
            notes,
            query: { sort: 'title-asc', filter: {} },
        });
        expect(alphaAsc.items[0]?.title).toBe('Alpha Benchmark');

        const filtered = buildNotebookBrowseState({
            notebook: SAMPLE_ENTRY,
            notes,
            query: { sort: 'newest', filter: { runnableOnly: true, tag: 'strength' } },
        });
        expect(filtered.filteredCount).toBe(2);
        expect(filtered.items.map((i) => i.noteId)).toEqual(['n-3', 'n-1']);
    });

    it('builds Year jump buckets for multi-year dated notebooks, Month buckets for single-year, and A-Z for title sort', () => {
        const multiYear = Array.from({ length: 16 }, (_, i) =>
            makeDatedNote(i + 1, i < 8 ? `2026-0${(i % 8) + 1}-15` : `2025-0${(i % 8) + 1}-15`),
        );
        const yearBrowse = buildNotebookBrowseState({
            notebook: SAMPLE_ENTRY,
            notes: multiYear,
            query: { sort: 'newest', filter: {} },
        });
        expect(yearBrowse.jumpBuckets.map((b) => b.label)).toEqual(['2026', '2025']);
        expect(yearBrowse.jumpBuckets[1]?.firstIndex).toBe(8);

        const singleYear = Array.from({ length: 14 }, (_, i) =>
            makeDatedNote(i + 1, `2026-${String((i % 7) + 1).padStart(2, '0')}-10`),
        );
        const monthBrowse = buildNotebookBrowseState({
            notebook: SAMPLE_ENTRY,
            notes: singleYear,
            query: { sort: 'newest', filter: {} },
        });
        expect(monthBrowse.jumpBuckets.length).toBeGreaterThan(1);
        expect(monthBrowse.jumpBuckets[0]?.label).toBe('Jul');

        const alphaBrowse = buildNotebookBrowseState({
            notebook: SAMPLE_ENTRY,
            notes: multiYear,
            query: { sort: 'title-asc', filter: {} },
        });
        expect(alphaBrowse.jumpBuckets[0]?.label).toBe('S');
    });

    it('caps serialized RpcNotebookBrowseState well under 32 KB even for a 500-note notebook', () => {
        const largeNotes = Array.from({ length: 500 }, (_, i) =>
            makeDatedNote(i + 1, `2025-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`, true, ['metcon', 'barbell', 'emom']),
        );
        const state = buildNotebookBrowseState({
            notebook: SAMPLE_ENTRY,
            notes: largeNotes,
            query: { sort: 'newest', filter: {}, offset: 48 },
        });
        expect(state.totalCount).toBe(500);
        expect(state.items).toHaveLength(24);
        const wireBytes = new TextEncoder().encode(JSON.stringify({ type: 'rpc-library-state', entries: [SAMPLE_ENTRY], view: 'notebook', activeNotebook: state })).length;
        expect(wireBytes).toBeLessThan(32_768);
    });

    it('cycles sort order and resolves notebook route slugs cleanly', () => {
        expect(nextLibrarySort('newest')).toBe('oldest');
        expect(nextLibrarySort('oldest')).toBe('title-asc');
        expect(nextLibrarySort('title-asc')).toBe('title-desc');
        expect(nextLibrarySort('title-desc')).toBe('newest');

        expect(resolveRouteNotebookSlug('/notebook/crossfit-girls')).toBe('crossfit-girls');
        expect(resolveRouteNotebookSlug('/journal')).toBe('journal');
        expect(resolveRouteNotebookSlug('/notebook/crossfit-girls/fran')).toBeNull();
        expect(resolveRouteParentNotebookSlug('/notebook/crossfit-girls/fran')).toBe('crossfit-girls');
        expect(resolveRouteParentNotebookSlug('/day/2026-12-07')).toBe('journal');
    });
});
