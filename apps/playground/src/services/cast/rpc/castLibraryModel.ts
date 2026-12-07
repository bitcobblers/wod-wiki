/**
 * castLibraryModel — pure sender-side sorting, filtering, tag facet aggregation,
 * jump-bucket indexing, and windowing for Chromecast remote library browsing.
 *
 * Keeps every `RpcLibraryState` payload bounded (`limit = 24` items) so even
 * 500+ note notebooks stay well below Chromecast's 64 KB message ceiling.
 */

import type {
    RpcLibraryEntry,
    RpcLibraryFilter,
    RpcLibraryJumpBucket,
    RpcLibrarySort,
    RpcLibraryTagFacet,
    RpcNotebookBrowseState,
    RpcNotebookNoteSummary,
} from './RpcMessages';

export const CAST_LIBRARY_PAGE_SIZE = 24;
export const CAST_LIBRARY_MAX_TAGS = 5;
export const CAST_LIBRARY_JUMP_THRESHOLD = 12;

export interface CastLibraryNoteInput {
    id: string;
    title: string;
    href: string;
    rawContent?: string;
    date?: string | null;
    createdAt?: number;
    tags?: ReadonlyArray<string>;
}

export interface CastLibraryQuery {
    sort: RpcLibrarySort;
    filter: RpcLibraryFilter;
    offset?: number;
    limit?: number;
}

export type ExtractedCastNote = RpcNotebookNoteSummary & {
    createdAt: number;
};

const FENCE_OPEN_RE = /^(`{3,})(time|wod|whiteboard|log)(?::[\w-]+)?\s*$/i;
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const SORT_CYCLE: readonly RpcLibrarySort[] = ['newest', 'oldest', 'title-asc', 'title-desc'];

export function nextLibrarySort(current: RpcLibrarySort): RpcLibrarySort {
    const idx = SORT_CYCLE.indexOf(current);
    return SORT_CYCLE[(idx + 1) % SORT_CYCLE.length] ?? 'newest';
}

export function librarySortLabel(sort: RpcLibrarySort): string {
    switch (sort) {
        case 'newest':
            return 'Newest';
        case 'oldest':
            return 'Oldest';
        case 'title-asc':
            return 'A–Z';
        case 'title-desc':
            return 'Z–A';
    }
}

/**
 * Pick the natural default sort for a notebook: dated streams default to
 * `newest`; undated reference/benchmark notebooks (like The Girls) default to `A–Z`.
 */
export function defaultLibrarySortForNotes(notes: ReadonlyArray<CastLibraryNoteInput>): RpcLibrarySort {
    if (notes.length === 0) return 'newest';
    const datedCount = notes.filter((n) => Boolean(n.date && /^\d{4}-\d{2}-\d{2}/.test(n.date))).length;
    return datedCount * 2 >= notes.length ? 'newest' : 'title-asc';
}

function isClosingFence(line: string, minTicks: number): boolean {
    const trimmed = line.trim();
    if (trimmed.length < minTicks) return false;
    for (let i = 0; i < trimmed.length; i += 1) {
        if (trimmed.charCodeAt(i) !== 96) return false;
    }
    return true;
}

function extractTimerHint(blockBody: string): string | undefined {
    const mmss = blockBody.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\b/m);
    if (mmss?.[1]) return mmss[1];
    const emomAmrap = blockBody.match(/\b(EMOM|AMRAP|TABATA)\s+(\d{1,3}(?::\d{2})?)/i);
    if (emomAmrap?.[1] && emomAmrap[2]) {
        return `${emomAmrap[1].toUpperCase()} ${emomAmrap[2]}`;
    }
    const forTimeCap = blockBody.match(/\b(\d{1,2})\s*min(?:ute)?s?\b/i);
    if (forTimeCap?.[1]) {
        return `${forTimeCap[1]}:00`;
    }
    return undefined;
}

/**
 * Extract compact multi-line block preview text, preserving relative
 * indentation while removing uniform leading fence padding.
 */
export function formatCastPreviewLines(
    body: string,
    maxLines = 6,
    maxChars = 80,
): string | undefined {
    const rawLines = body
        .split('\n')
        .map((line) => line.replace(/\s+$/, ''))
        .filter((line) => line.trim().length > 0)
        .slice(0, maxLines);
    if (rawLines.length === 0) return undefined;

    const minIndent = Math.min(
        ...rawLines.map((line) => {
            const match = /^ */.exec(line);
            return match ? match[0].length : 0;
        }),
    );

    const lines = rawLines.map((line) => {
        const dedented = minIndent > 0 ? line.slice(minIndent) : line;
        return dedented.length > maxChars ? `${dedented.slice(0, maxChars - 1)}…` : dedented;
    });
    return lines.join('\n');
}

/**
 * Extract block counts, timer hint, and compact TV script preview from a note.
 */
export function extractNoteCastSummary(note: CastLibraryNoteInput): ExtractedCastNote {
    const raw = note.rawContent ?? '';
    const lines = raw.split('\n');
    let blockCount = 0;
    let runnableCount = 0;
    let firstRunnableBody: string | undefined;
    let firstAnyBody: string | undefined;

    let i = 0;
    while (i < lines.length) {
        const line = lines[i] ?? '';
        const match = FENCE_OPEN_RE.exec(line.trim());
        if (!match) {
            i += 1;
            continue;
        }
        const tickCount = match[1]?.length ?? 3;
        const fenceTag = (match[2] ?? '').toLowerCase();
        const bodyLines: string[] = [];
        i += 1;
        while (i < lines.length && !isClosingFence(lines[i] ?? '', tickCount)) {
            bodyLines.push(lines[i] ?? '');
            i += 1;
        }
        if (i < lines.length) i += 1;

        const body = bodyLines.join('\n');
        blockCount += 1;
        if (firstAnyBody === undefined) firstAnyBody = body;
        if (fenceTag !== 'log') {
            runnableCount += 1;
            if (firstRunnableBody === undefined) firstRunnableBody = body;
        }
    }

    const previewSource = firstRunnableBody ?? firstAnyBody;
    const contentPreview = previewSource
        ? formatCastPreviewLines(previewSource)
        : formatCastPreviewLines(
            raw.replace(/^---[\s\S]*?---\s*/, '').replace(/^#\s+.*$/m, ''),
            3,
            80,
        );
    const timerHint = firstRunnableBody ? extractTimerHint(firstRunnableBody) : undefined;
    const cleanDate = note.date && /^\d{4}-\d{2}-\d{2}/.test(note.date) ? note.date.slice(0, 10) : undefined;
    const cleanTags = (note.tags ?? [])
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0)
        .slice(0, 6);

    return {
        noteId: note.id,
        title: note.title.trim() || 'Untitled note',
        href: note.href,
        ...(cleanDate ? { date: cleanDate } : {}),
        ...(cleanTags.length > 0 ? { tags: cleanTags } : {}),
        blockCount,
        runnableCount,
        ...(timerHint ? { timerHint } : {}),
        ...(contentPreview ? { contentPreview } : {}),
        createdAt: note.createdAt ?? 0,
    };
}

function compareTitlesAsc(a: string, b: string): number {
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function sortCastNotes(notes: ExtractedCastNote[], sort: RpcLibrarySort): ExtractedCastNote[] {
    const copy = [...notes];
    copy.sort((a, b) => {
        if (sort === 'title-asc') return compareTitlesAsc(a.title, b.title);
        if (sort === 'title-desc') return compareTitlesAsc(b.title, a.title);

        const aDate = a.date ?? '';
        const bDate = b.date ?? '';
        if (aDate && bDate && aDate !== bDate) {
            return sort === 'newest' ? bDate.localeCompare(aDate) : aDate.localeCompare(bDate);
        }
        if (aDate && !bDate) return -1;
        if (!aDate && bDate) return 1;

        if (a.createdAt !== b.createdAt) {
            return sort === 'newest' ? b.createdAt - a.createdAt : a.createdAt - b.createdAt;
        }
        return compareTitlesAsc(a.title, b.title);
    });
    return copy;
}

function buildAvailableTags(notes: ReadonlyArray<ExtractedCastNote>): RpcLibraryTagFacet[] {
    const counts = new Map<string, { display: string; count: number }>();
    for (const note of notes) {
        const seenInNote = new Set<string>();
        for (const tag of note.tags ?? []) {
            const norm = tag.toLowerCase();
            if (seenInNote.has(norm)) continue;
            seenInNote.add(norm);
            const prev = counts.get(norm);
            if (prev) {
                prev.count += 1;
            } else {
                counts.set(norm, { display: tag, count: 1 });
            }
        }
    }
    return [...counts.values()]
        .sort((a, b) => (b.count - a.count) || compareTitlesAsc(a.display, b.display))
        .slice(0, CAST_LIBRARY_MAX_TAGS)
        .map((entry) => ({ tag: entry.display, count: entry.count }));
}

function buildJumpBuckets(
    sorted: ReadonlyArray<ExtractedCastNote>,
    sort: RpcLibrarySort,
): RpcLibraryJumpBucket[] {
    if (sorted.length < CAST_LIBRARY_JUMP_THRESHOLD) return [];

    const datedNotes = sorted.filter((n) => Boolean(n.date));
    const useDateBuckets =
        (sort === 'newest' || sort === 'oldest') && datedNotes.length * 2 >= sorted.length;

    if (useDateBuckets) {
        const years = new Set(datedNotes.map((n) => n.date!.slice(0, 4)));
        const byYear = years.size > 1;
        const buckets = new Map<string, RpcLibraryJumpBucket>();

        sorted.forEach((note, index) => {
            let key = 'undated';
            let label = 'Other';
            if (note.date) {
                if (byYear) {
                    key = note.date.slice(0, 4);
                    label = key;
                } else {
                    key = note.date.slice(0, 7);
                    const monthIdx = Number.parseInt(note.date.slice(5, 7), 10) - 1;
                    label = SHORT_MONTHS[monthIdx] ?? key;
                }
            }
            const existing = buckets.get(key);
            if (existing) {
                existing.count += 1;
            } else {
                buckets.set(key, { key, label, count: 1, firstIndex: index });
            }
        });
        return [...buckets.values()];
    }

    const buckets = new Map<string, RpcLibraryJumpBucket>();
    sorted.forEach((note, index) => {
        const firstChar = note.title.trim().charAt(0).toUpperCase();
        const key = /^[A-Z]$/.test(firstChar) ? firstChar : '#';
        const existing = buckets.get(key);
        if (existing) {
            existing.count += 1;
        } else {
            buckets.set(key, { key, label: key, count: 1, firstIndex: index });
        }
    });
    return [...buckets.values()];
}

function stripCreatedAt(note: ExtractedCastNote): RpcNotebookNoteSummary {
    const { createdAt: _createdAt, ...summary } = note;
    return summary;
}

/**
 * Build the windowed `RpcNotebookBrowseState` for a drilled-in notebook.
 */
export function buildNotebookBrowseState(input: {
    notebook: Pick<RpcLibraryEntry, 'notebookId' | 'title' | 'description' | 'sourceLabel' | 'href'>;
    notes: ReadonlyArray<CastLibraryNoteInput>;
    query: CastLibraryQuery;
}): RpcNotebookBrowseState {
    const sort: RpcLibrarySort = input.query.sort ?? 'newest';
    const filter: RpcLibraryFilter = input.query.filter ?? {};
    const limit = Math.max(1, Math.min(CAST_LIBRARY_PAGE_SIZE, input.query.limit ?? CAST_LIBRARY_PAGE_SIZE));

    const extracted = input.notes.map(extractNoteCastSummary);
    const runnableFiltered = filter.runnableOnly
        ? extracted.filter((note) => note.runnableCount > 0)
        : extracted;

    const availableTags = buildAvailableTags(runnableFiltered);
    const normalizedTag = filter.tag ? filter.tag.trim().toLowerCase() : null;
    const tagFiltered = normalizedTag
        ? runnableFiltered.filter((note) =>
            (note.tags ?? []).some((t) => t.toLowerCase() === normalizedTag),
        )
        : runnableFiltered;

    const sorted = sortCastNotes(tagFiltered, sort);
    const jumpBuckets = buildJumpBuckets(sorted, sort);

    let offset = 0;
    if (sorted.length > 0) {
        if (typeof input.query.offset === 'number' && Number.isFinite(input.query.offset)) {
            offset = Math.max(0, Math.min(Math.floor(input.query.offset), sorted.length - 1));
        } else if (filter.jump) {
            const targetBucket = jumpBuckets.find((b) => b.key === filter.jump);
            if (targetBucket) {
                offset = targetBucket.firstIndex;
            }
        }
    }

    const items = sorted.slice(offset, offset + limit).map(stripCreatedAt);

    return {
        notebookId: input.notebook.notebookId,
        title: input.notebook.title,
        ...(input.notebook.description ? { description: input.notebook.description } : {}),
        ...(input.notebook.sourceLabel ? { sourceLabel: input.notebook.sourceLabel } : {}),
        href: input.notebook.href,
        sort,
        filter: {
            ...(filter.runnableOnly ? { runnableOnly: true } : {}),
            ...(filter.tag ? { tag: filter.tag } : {}),
            ...(filter.jump ? { jump: filter.jump } : {}),
        },
        availableTags,
        jumpBuckets,
        totalCount: extracted.length,
        filteredCount: sorted.length,
        offset,
        limit,
        items,
    };
}

/**
 * Resolve the active notebook slug when the connected browser is on a notebook
 * stream route (`/notebook/:slug` or `/journal`). Returns `null` on note routes
 * or non-notebook routes.
 */
export function resolveRouteNotebookSlug(pathname: string): string | null {
    const clean = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    if (clean === '/journal') return 'journal';
    const match = /^\/notebook\/([^/]+)$/.exec(clean);
    if (!match?.[1]) return null;
    try {
        return decodeURIComponent(match[1]);
    } catch {
        return match[1];
    }
}

/**
 * Resolve the parent notebook slug from a note/date sub-route so pressing Back
 * on the TV remote returns directly to that notebook stream.
 */
export function resolveRouteParentNotebookSlug(pathname: string): string | null {
    const clean = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    if (clean === '/journal' || clean.startsWith('/journal/') || clean.startsWith('/day/')) {
        return 'journal';
    }
    const match = /^\/notebook\/([^/]+)(?:\/.+)?$/.exec(clean);
    if (!match?.[1]) return null;
    try {
        return decodeURIComponent(match[1]);
    } catch {
        return match[1];
    }
}
