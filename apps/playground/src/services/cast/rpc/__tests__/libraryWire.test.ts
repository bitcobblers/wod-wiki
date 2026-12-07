/**
 * libraryWire.test.ts — cast-boundary validation for the library channel.
 *
 * `parseOpenNotebookPayload` is the only gate between a cast device and the
 * browser's router; `isRpcLibraryState` is the gate between the browser and
 * the receiver's UI. A malformed or hostile payload must be dropped, never
 * guessed into a default.
 */

import { describe, expect, it } from 'bun:test';
import {
    isRpcLibraryState,
    parseLibraryBrowsePayload,
    parseOpenNotebookPayload,
    type RpcLibraryState,
} from '../RpcMessages';

const validLibrary: RpcLibraryState = {
    type: 'rpc-library-state',
    entries: [{ notebookId: 'crossfit-programming', title: 'CrossFit Programming', href: '/collections/crossfit-programming', itemCount: 12 }],
    view: 'notebook',
    activeNotebook: {
        notebookId: 'crossfit-programming',
        title: 'CrossFit Programming',
        href: '/notebook/crossfit-programming',
        sort: 'newest',
        filter: { runnableOnly: true, tag: 'metcon' },
        availableTags: [{ tag: 'metcon', count: 8 }],
        jumpBuckets: [{ key: '2026', label: '2026', count: 8, firstIndex: 0 }],
        totalCount: 12,
        filteredCount: 8,
        offset: 0,
        limit: 24,
        items: [
            {
                noteId: 'n-1',
                title: 'Fran',
                href: '/notebook/crossfit-programming/fran',
                blockCount: 1,
                runnableCount: 1,
            },
        ],
    },
};

describe('parseOpenNotebookPayload', () => {
    it('accepts a sender-relative route', () => {
        expect(parseOpenNotebookPayload({ href: '/collections/girls' })).toEqual({ href: '/collections/girls' });
    });

    it('drops absolute URLs, protocol-relative hrefs, and non-strings', () => {
        expect(parseOpenNotebookPayload({ href: 'https://evil.example' })).toBeNull();
        expect(parseOpenNotebookPayload({ href: '//evil.example' })).toBeNull();
        expect(parseOpenNotebookPayload({ href: 'javascript:alert(1)' })).toBeNull();
        expect(parseOpenNotebookPayload({ href: '' })).toBeNull();
        expect(parseOpenNotebookPayload({ href: 42 })).toBeNull();
        expect(parseOpenNotebookPayload({})).toBeNull();
        expect(parseOpenNotebookPayload(null)).toBeNull();
        expect(parseOpenNotebookPayload('naked-string')).toBeNull();
    });
});

describe('isRpcLibraryState', () => {
    it('accepts a well-formed catalog', () => {
        expect(isRpcLibraryState(validLibrary)).toBe(true);
        expect(isRpcLibraryState({ type: 'rpc-library-state', entries: [] })).toBe(true);
    });

    it('rejects wrong type, missing entries, and malformed rows', () => {
        const wire = (data: unknown) => isRpcLibraryState(data as RpcMessage);
        expect(wire({ type: 'rpc-workbench-update' })).toBe(false);
        expect(wire({ type: 'rpc-library-state' })).toBe(false);
        expect(wire({ type: 'rpc-library-state', entries: 'all' })).toBe(false);
        expect(wire({ type: 'rpc-library-state', entries: [{ notebookId: 'x', title: 7, href: '/c', itemCount: 0 }] })).toBe(false);
        expect(wire({ type: 'rpc-library-state', entries: [], view: 'unknown' })).toBe(false);
        expect(wire({
            type: 'rpc-library-state',
            entries: [],
            view: 'notebook',
            activeNotebook: { ...validLibrary.activeNotebook, href: 'https://evil.example' },
        })).toBe(false);
        expect(wire({ type: 'rpc-library-state', entries: [null] })).toBe(false);
        expect(wire(null)).toBe(false);
        expect(wire('rpc-library-state')).toBe(false);
    });
});

describe('parseLibraryBrowsePayload', () => {
    it('accepts valid browse actions, sort keys, filters, and sender-relative hrefs', () => {
        expect(parseLibraryBrowsePayload({ action: 'list-notebooks' })).toEqual({ action: 'list-notebooks' });
        expect(parseLibraryBrowsePayload({ action: 'open-notebook', notebookId: 'girls', href: '/notebook/girls' })).toEqual({
            action: 'open-notebook',
            notebookId: 'girls',
            href: '/notebook/girls',
        });
        expect(parseLibraryBrowsePayload({
            action: 'set-query',
            notebookId: 'girls',
            sort: 'title-asc',
            filter: { runnableOnly: true, tag: 'metcon', jump: 'F' },
            offset: 24,
        })).toEqual({
            action: 'set-query',
            notebookId: 'girls',
            sort: 'title-asc',
            filter: { runnableOnly: true, tag: 'metcon', jump: 'F' },
            offset: 24,
        });
        expect(parseLibraryBrowsePayload({ action: 'open-note', href: '/notebook/girls/fran' })).toEqual({
            action: 'open-note',
            href: '/notebook/girls/fran',
        });
        expect(parseLibraryBrowsePayload({ action: 'back' })).toEqual({ action: 'back' });
    });

    it('drops unknown actions, off-origin hrefs, bad sorts, and negative offsets', () => {
        expect(parseLibraryBrowsePayload({ action: 'drop-table' })).toBeNull();
        expect(parseLibraryBrowsePayload({ action: 'open-note', href: 'https://evil.example' })).toBeNull();
        expect(parseLibraryBrowsePayload({ action: 'open-note' })).toBeNull();
        expect(parseLibraryBrowsePayload({ action: 'open-notebook' })).toBeNull();
        expect(parseLibraryBrowsePayload({ action: 'set-query', sort: 'random' })).toBeNull();
        expect(parseLibraryBrowsePayload({ action: 'set-query', offset: -1 })).toBeNull();
        expect(parseLibraryBrowsePayload({ action: 'set-query', offset: 1.5 })).toBeNull();
        expect(parseLibraryBrowsePayload(null)).toBeNull();
    });
});
