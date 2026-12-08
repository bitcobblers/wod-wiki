/**
 * LibraryCastBridge — renderless component that pushes the subscribed notebook
 * library and drilled-in notebook query state to the Chromecast receiver and
 * keeps the connected browser live-synced with TV remote navigation.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useCastTransport } from '@/contexts/CastTransportContext';
import { useSubscribedCastLibrary } from '@/hooks/useLibraryList';
import {
    buildNotebookBrowseState,
    defaultLibrarySortForNotes,
    parseLibraryBrowsePayload,
    parseOpenNotebookPayload,
    resolveRouteNotebookSlug,
    resolveRouteParentNotebookSlug,
    sharedCastSessionManager,
    type CastLibraryQuery,
} from '@/hooks/useCastSignaling';
import type { RpcLibraryState, RpcMessage } from '@/services/cast/rpc/RpcMessages';
import { useActiveRunStore } from '@/stores/activeRunStore';

function isNoteLikePathname(pathname: string): boolean {
    if (resolveRouteNotebookSlug(pathname) !== null) return false;
    if (resolveRouteParentNotebookSlug(pathname) !== null) return true;
    return (
        pathname.startsWith('/note/') ||
        pathname.startsWith('/playground/') ||
        pathname.startsWith('/page/') ||
        pathname.startsWith('/day/')
    );
}

export const LibraryCastBridge: React.FC = () => {
    const castTransport = useCastTransport();
    const navigate = useNavigate();
    const location = useLocation();
    const { entries, getNotesForNotebook } = useSubscribedCastLibrary();

    const [queriesByNotebook, setQueriesByNotebook] = useState<Record<string, CastLibraryQuery>>({});
    const lastNotebookSlugRef = useRef<string | null>(null);
    const prevPathnameRef = useRef<string | null>(null);
    const lastFingerprintRef = useRef('');

    const activeSlug = resolveRouteNotebookSlug(location.pathname);
    const parentSlug = resolveRouteParentNotebookSlug(location.pathname);
    const isNoteRoute = isNoteLikePathname(location.pathname);
    if (activeSlug) {
        lastNotebookSlugRef.current = activeSlug;
    } else if (parentSlug) {
        lastNotebookSlugRef.current = parentSlug;
    }
    const contextNotebookSlug =
        activeSlug ?? (isNoteRoute ? (parentSlug ?? lastNotebookSlugRef.current) : null);

    const buildLibraryState = useCallback((): RpcLibraryState => {
        if (!contextNotebookSlug) {
            return {
                type: 'rpc-library-state',
                entries,
                view: 'notebooks',
                activeNotebook: null,
            };
        }

        const notes = getNotesForNotebook(contextNotebookSlug);
        const entry = entries.find((item) => item.notebookId === contextNotebookSlug) ?? {
            notebookId: contextNotebookSlug,
            title:
                contextNotebookSlug === 'journal'
                    ? 'Journal'
                    : contextNotebookSlug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
            href:
                contextNotebookSlug === 'journal'
                    ? '/journal'
                    : `/notebook/${encodeURIComponent(contextNotebookSlug)}`,
            itemCount: notes.length,
        };
        const query = queriesByNotebook[contextNotebookSlug] ?? {
            sort: defaultLibrarySortForNotes(notes),
            filter: {},
        };

        return {
            type: 'rpc-library-state',
            entries,
            view: 'notebook',
            activeNotebook: buildNotebookBrowseState({
                notebook: entry,
                notes,
                query,
            }),
        };
    }, [contextNotebookSlug, entries, getNotesForNotebook, queriesByNotebook]);

    const pushLibrary = useCallback((force = false) => {
        if (!castTransport?.connected) {
            lastFingerprintRef.current = '';
            return;
        }
        const message = buildLibraryState();
        const fingerprint = JSON.stringify(message);
        if (!force && fingerprint === lastFingerprintRef.current) return;
        lastFingerprintRef.current = fingerprint;
        try {
            castTransport.send(message);
        } catch (err) {
            console.warn('[LibraryCastBridge] Failed to send library state:', err);
        }
    }, [castTransport, buildLibraryState]);

    useEffect(() => {
        const isNote = isNoteLikePathname(location.pathname);
        const prevPathname = prevPathnameRef.current;
        const routeChanged = prevPathname !== null && prevPathname !== location.pathname;
        if (
            routeChanged &&
            !isNote &&
            castTransport?.connected &&
            !useActiveRunStore.getState().runtime
        ) {
            try {
                castTransport.send({ type: 'rpc-workbench-update', mode: 'idle' });
            } catch {
                // Ignore transient disconnect
            }
        }
        prevPathnameRef.current = location.pathname;
    }, [location.pathname, castTransport]);

    useEffect(() => {
        pushLibrary(false);
    }, [pushLibrary]);

    useEffect(() => {
        return sharedCastSessionManager.onResyncRequested(() => {
            pushLibrary(true);
        });
    }, [pushLibrary]);

    useEffect(() => {
        if (!castTransport?.connected) return;
        const unsub = castTransport.onMessage((message: RpcMessage) => {
            if (message.type !== 'rpc-event') return;

            if (message.name === 'open-notebook') {
                const payload = parseOpenNotebookPayload(message.data);
                if (!payload) {
                    console.warn('[LibraryCastBridge] Dropped malformed open-notebook payload');
                    return;
                }
                void navigate(payload.href);
                return;
            }

            if (message.name !== 'library-browse') return;
            const payload = parseLibraryBrowsePayload(message.data);
            if (!payload) {
                console.warn('[LibraryCastBridge] Dropped malformed library-browse payload');
                return;
            }

            switch (payload.action) {
                case 'list-notebooks': {
                    void navigate('/notebooks');
                    return;
                }
                case 'open-notebook': {
                    const targetHref =
                        payload.href ??
                        (payload.notebookId === 'journal'
                            ? '/journal'
                            : `/notebook/${encodeURIComponent(payload.notebookId!)}`);
                    const slug = payload.notebookId ?? resolveRouteNotebookSlug(targetHref);
                    if (slug) lastNotebookSlugRef.current = slug;
                    void navigate(targetHref);
                    return;
                }
                case 'set-query': {
                    const targetSlug = payload.notebookId ?? activeSlug ?? lastNotebookSlugRef.current;
                    if (!targetSlug) return;
                    setQueriesByNotebook((current) => {
                        const prev = current[targetSlug] ?? {
                            sort: defaultLibrarySortForNotes(getNotesForNotebook(targetSlug)),
                            filter: {},
                        };
                        return {
                            ...current,
                            [targetSlug]: {
                                sort: payload.sort ?? prev.sort,
                                filter: payload.filter ?? prev.filter,
                                offset: payload.offset,
                            },
                        };
                    });
                    return;
                }
                case 'open-note': {
                    if (activeSlug || parentSlug) {
                        lastNotebookSlugRef.current = activeSlug ?? parentSlug;
                    }
                    if (payload.href) {
                        void navigate(payload.href);
                    }
                    return;
                }
                case 'back': {
                    if (activeSlug) {
                        void navigate('/notebooks');
                        return;
                    }
                    const fallbackSlug = parentSlug ?? lastNotebookSlugRef.current;
                    if (fallbackSlug) {
                        void navigate(
                            fallbackSlug === 'journal'
                                ? '/journal'
                                : `/notebook/${encodeURIComponent(fallbackSlug)}`,
                        );
                    } else {
                        void navigate('/notebooks');
                    }
                    return;
                }
            }
        });
        return unsub;
    }, [castTransport, navigate, activeSlug, parentSlug, getNotesForNotebook]);

    return null;
};
