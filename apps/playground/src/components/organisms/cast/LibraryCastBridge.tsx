/**
 * LibraryCastBridge — renderless component that pushes the notebook library
 * to the Chromecast receiver and routes the browser when the receiver picks
 * an entry.
 *
 * Placement: inside Workbench, alongside WorkbenchCastBridge. While a cast
 * session is active the receiver shows this listing whenever the workbench
 * has nothing workout-shaped to display (idle, or a preview with no blocks)
 * — the "cast and walk away" entry point: pick a notebook from the couch,
 * the browser routes to it, and the existing block-selection / timer flow
 * takes over.
 *
 * The list mirrors the home gallery exactly: same `buildFeedCatalog`
 * inputs, same default sort. Only installed feeds with local rows are
 * offered — a couch cannot import a package.
 */

import { useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCastTransport } from '@/contexts/CastTransportContext';
import { useLibraryList } from '@/hooks/useLibraryList';
import { parseOpenNotebookPayload, sharedCastSessionManager } from '@/hooks/useCastSignaling';
import type { RpcLibraryState, RpcMessage } from '@/services/cast/rpc/RpcMessages';

export const LibraryCastBridge: React.FC = () => {
    const castTransport = useCastTransport();
    const navigate = useNavigate();
    const entries = useLibraryList();

    // Fingerprint of the last pushed list — avoids redundant sends, and
    // resets on disconnect or resync so reconnect/wake re-pushes the list.
    const lastFingerprintRef = useRef('');

    const pushLibrary = useCallback((force = false) => {
        if (!castTransport?.connected) {
            lastFingerprintRef.current = '';
            return;
        }
        const message: RpcLibraryState = { type: 'rpc-library-state', entries };
        const fingerprint = JSON.stringify(message);
        if (!force && fingerprint === lastFingerprintRef.current) return;
        lastFingerprintRef.current = fingerprint;
        try {
            castTransport.send(message);
        } catch (err) {
            console.warn('[LibraryCastBridge] Failed to send library state:', err);
        }
    }, [castTransport, entries]);

    useEffect(() => {
        pushLibrary(false);
    }, [pushLibrary]);

    useEffect(() => {
        return sharedCastSessionManager.onResyncRequested(() => {
            pushLibrary(true);
        });
    }, [pushLibrary]);

    // Receiver picked an entry from the couch: route the browser to it.
    // Payload is validated at the cast boundary — only sender-relative
    // routes pass, so a hostile payload cannot navigate off-app.
    useEffect(() => {
        if (!castTransport?.connected) return;
        const unsub = castTransport.onMessage((message: RpcMessage) => {
            if (message.type !== 'rpc-event' || message.name !== 'open-notebook') return;
            const payload = parseOpenNotebookPayload(message.data);
            if (!payload) {
                console.warn('[LibraryCastBridge] Dropped malformed open-notebook payload');
                return;
            }
            void navigate(payload.href);
        });
        return unsub;
    }, [castTransport, navigate]);

    return null;
};
