/**
 * useLibraryList — resolves subscribed notebooks and their notes for
 * Chromecast remote browsing.
 *
 * Joins subscribed feed notebooks (`buildNotebookCatalog` + `isNotebookSubscribed`),
 * user-created notebooks (`NotebookService` / `storageService`), and local
 * `Note` rows so both the top-level notebook grid and drilled-in notebook
 * queries stay reactive without exceeding Cast's message size ceiling.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { isNotebookLanding, type Note } from '@bitcobblers/wod-wiki-core';
import { notebookOfItem, notebooksOfItem } from '@bitcobblers/wod-wiki-wql';
import { useSeedContent } from '@/services/content/seedContent';
import { listNotebooks } from '@/services/feed/feedSources';
import { isNotebookSubscribed, subscribeFeedSubscriptions } from '@/services/feed/feedSubscriptions';
import { subscribeNotebooks } from '@/services/NotebookService';
import { storageService } from '@/services/storage';
import { buildGroupings, type Grouping } from '@/repositories/groupings';
import { extractNoteCastSummary, type CastLibraryNoteInput } from '@/services/cast/rpc/castLibraryModel';
import type { RpcLibraryEntry } from '@/services/cast/rpc/RpcMessages';
import {
    buildNotebookCatalog,
    sortNotebooks,
    type NotebookSummary,
} from '../../app/views/notebook-gallery/notebookGalleryModel';
import { toEntry } from '../../app/lib/entryMapper';
import { entryOpenHref } from '../../app/lib/entryActions';
import { formatDateKey } from '../../app/services/dateUtils';
import { extractHeadingTitle, normalizeNoteTitle } from '@/lib/noteTitle';

const REFERENCE_CORE_SLUGS = new Set(['dashboards', 'efforts', 'equipment']);

function deriveGroupingMap(files: Record<string, string> | null): Map<string, Grouping> {
    const map = new Map<string, Grouping>();
    if (!files) return map;
    for (const grouping of buildGroupings('notebooks', files)) {
        map.set(grouping.id, grouping);
    }
    return map;
}

function groupingItemHref(slug: string, item: Grouping['items'][number]): string {
    if (item.date) {
        return `/notebook/${encodeURIComponent(slug)}/${encodeURIComponent(item.date)}/${encodeURIComponent(item.id)}`;
    }
    return `/notebook/${encodeURIComponent(slug)}/${encodeURIComponent(item.id)}`;
}

function noteToCastInput(note: Note): CastLibraryNoteInput {
    const entry = toEntry(note);
    const href = entryOpenHref(entry);
    const rawDate =
        entry.date ??
        (typeof note.date === 'number' && note.date > 0
            ? formatDateKey(new Date(note.date))
            : typeof note.createdAt === 'number' && note.createdAt > 0 && entry.sourceNotebook === 'journal'
                ? formatDateKey(new Date(note.createdAt))
                : undefined);
    const title =
        entry.title?.trim() ||
        normalizeNoteTitle(note.title) ||
        extractHeadingTitle(note.rawContent) ||
        'Untitled note';

    return {
        id: note.id,
        title,
        href,
        rawContent: note.rawContent,
        date: rawDate,
        createdAt: note.createdAt ?? 0,
        tags: entry.tags ?? note.tags ?? [],
    };
}

function isCastBrowseNote(note: Note): boolean {
    if (isNotebookLanding(note)) return false;
    if (note.type === 'effort' || note.type === 'equipment' || note.type === 'dashboard' || note.type === 'tag' || note.type === 'feed') {
        return false;
    }
    return true;
}

function isSubscribableSummary(summary: NotebookSummary): boolean {
    if (REFERENCE_CORE_SLUGS.has(summary.slug)) return false;
    return summary.subscribed !== false;
}

/**
 * Pure mapping from the subscribed notebook catalog + optional local notes
 * to Cast `RpcLibraryEntry[]`. Exported for tests.
 */
export function toLibraryEntries(
    files: Record<string, string> | null,
    notes: ReadonlyArray<Note> = [],
): RpcLibraryEntry[] {
    const groupings = deriveGroupingMap(files);
    const catalog = sortNotebooks(
        buildNotebookCatalog(listNotebooks(), files, isNotebookSubscribed),
        'updated',
    ).filter(isSubscribableSummary);

    const storageBySlug = new Map<string, Note[]>();
    const userLandings = new Map<string, Note>();

    for (const note of notes) {
        if (isNotebookLanding(note)) {
            const slug = note.id.replace(/^notebook\//, '');
            if (slug && !REFERENCE_CORE_SLUGS.has(slug)) {
                userLandings.set(slug, note);
            }
            continue;
        }
        if (!isCastBrowseNote(note)) continue;

        const memberships = new Set<string>();
        for (const nbId of notebooksOfItem(note)) {
            if (nbId.startsWith('notebook/')) {
                memberships.add(nbId.slice('notebook/'.length));
            }
        }
        const primaryNb = notebookOfItem(note);
        if (primaryNb?.startsWith('notebook/')) {
            memberships.add(primaryNb.slice('notebook/'.length));
        }
        if (memberships.size === 0 && note.type === 'journal') {
            memberships.add('journal');
        }
        for (const slug of memberships) {
            if (REFERENCE_CORE_SLUGS.has(slug)) continue;
            const list = storageBySlug.get(slug) ?? [];
            list.push(note);
            storageBySlug.set(slug, list);
        }
    }

    const entries: RpcLibraryEntry[] = [];
    const seenSlugs = new Set<string>();

    for (const summary of catalog) {
        const grouping = groupings.get(summary.slug);
        const localNotes = storageBySlug.get(summary.slug) ?? [];
        const itemCount = Math.max(summary.itemCount, localNotes.length);
        if (!summary.installed && localNotes.length === 0) continue;
        if (itemCount === 0) continue;

        seenSlugs.add(summary.slug);
        const noteInputs: CastLibraryNoteInput[] = localNotes.length > 0
            ? localNotes.map(noteToCastInput)
            : (grouping?.items ?? []).map((item) => ({
                id: `${summary.slug}/${item.id}`,
                title: item.name,
                href: groupingItemHref(summary.slug, item),
                rawContent: item.content,
                date: item.date,
            }));

        const summarized = noteInputs.map(extractNoteCastSummary);
        const runnableCount = summarized.filter((n) => n.runnableCount > 0).length;
        const previewTitles = summarized.slice(0, 4).map((n) => n.title);
        const origin: RpcLibraryEntry['origin'] =
            summary.feedId === 'core' ? 'core' : summary.feedId ? 'feed' : 'user';

        entries.push({
            notebookId: summary.slug,
            title: summary.label,
            href: summary.href,
            itemCount,
            ...(summary.description ? { description: summary.description } : {}),
            sourceLabel: summary.sourceLabel,
            origin,
            runnableCount,
            ...(summary.latestDate ? { latestDate: summary.latestDate } : {}),
            ...(summary.firstDate ? { firstDate: summary.firstDate } : {}),
            ...(summary.categories.length > 0 ? { categories: summary.categories.slice(0, 3) } : {}),
            ...(previewTitles.length > 0 ? { previewTitles } : {}),
        });
    }

    // Add user notebooks / Journal if they contain notes locally
    for (const [slug, localNotes] of storageBySlug.entries()) {
        if (seenSlugs.has(slug) || localNotes.length === 0) continue;
        const landing = userLandings.get(slug);
        const summarized = localNotes.map((n) => extractNoteCastSummary(noteToCastInput(n)));
        const dates = summarized
            .map((n) => n.date)
            .filter((d): d is string => Boolean(d))
            .sort();
        const title =
            slug === 'journal'
                ? 'Journal'
                : landing?.title?.trim() || slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

        entries.push({
            notebookId: slug,
            title,
            href: slug === 'journal' ? '/journal' : `/notebook/${encodeURIComponent(slug)}`,
            itemCount: localNotes.length,
            sourceLabel: 'Personal',
            origin: 'user',
            runnableCount: summarized.filter((n) => n.runnableCount > 0).length,
            ...(dates.length > 0 ? { firstDate: dates[0], latestDate: dates[dates.length - 1] } : {}),
            previewTitles: summarized.slice(0, 4).map((n) => n.title),
        });
    }

    return entries;
}

/**
 * Resolve all notes belonging to a notebook slug for Cast drill-down browsing.
 */
function resolveCastNotebookNotes(
    slug: string,
    files: Record<string, string> | null,
    notes: ReadonlyArray<Note> = [],
): CastLibraryNoteInput[] {
    const wanted = `notebook/${slug}`;
    const matching = notes.filter((note) => {
        if (!isCastBrowseNote(note)) return false;
        if (slug === 'journal' && note.type === 'journal') return true;
        if (note.notebookId === wanted) return true;
        return (notebooksOfItem(note) as readonly string[]).includes(wanted);
    });

    if (matching.length > 0) {
        return matching.map(noteToCastInput);
    }

    const grouping = deriveGroupingMap(files).get(slug);
    if (!grouping) return [];
    return grouping.items.map((item) => ({
        id: `${slug}/${item.id}`,
        title: item.name,
        href: groupingItemHref(slug, item),
        rawContent: item.content,
        date: item.date,
    }));
}

interface SubscribedCastLibraryState {
    entries: RpcLibraryEntry[];
    getNotesForNotebook: (slug: string) => CastLibraryNoteInput[];
}

const EMPTY_ENTRIES: RpcLibraryEntry[] = [];
const EMPTY_GET_NOTES = (): CastLibraryNoteInput[] => [];

export function useSubscribedCastLibrary(enabled = true): SubscribedCastLibraryState {
    const files = useSeedContent(enabled);
    const [notes, setNotes] = useState<Note[]>([]);
    const [version, setVersion] = useState(0);

    useEffect(() => {
        if (!enabled) return;
        const bump = () => setVersion((v) => v + 1);
        const unsubSub = subscribeFeedSubscriptions(bump);
        const unsubNb = subscribeNotebooks(bump);
        return () => {
            unsubSub();
            unsubNb();
        };
    }, [enabled]);

    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        void storageService
            .getAllNotes()
            .then((all) => {
                if (!cancelled) setNotes(all);
            })
            .catch(() => {
                // Storage may be uninitialized in headless tests; seed files still populate entries.
            });
        return () => {
            cancelled = true;
        };
    }, [enabled, version, files]);

    const entries = useMemo(() => {
        if (!enabled) return EMPTY_ENTRIES;
        void version;
        return toLibraryEntries(files, notes);
    }, [enabled, files, notes, version]);

    const getNotesForNotebook = useCallback(
        (slug: string) => (enabled ? resolveCastNotebookNotes(slug, files, notes) : []),
        [enabled, files, notes],
    );

    return useMemo(
        () =>
            enabled
                ? { entries, getNotesForNotebook }
                : { entries: EMPTY_ENTRIES, getNotesForNotebook: EMPTY_GET_NOTES },
        [enabled, entries, getNotesForNotebook],
    );
}

export function useLibraryList(): RpcLibraryEntry[] {
    return useSubscribedCastLibrary().entries;
}
