/**
 * CastButton — sender-side cast control.
 *
 * The button does not know which Chromecast device it will target. It asks
 * `getCastBackend()` for
 * the build's `ICastBackend`, calls `startSession()` from a user gesture,
 * and gets back a connected `IRpcTransport`. The transport is then handed
 * to a `CastSessionManager` (which owns subscription / event provider /
 * clock sync on top of the transport).
 *
 * The active transport is exposed to the rest of the page via
 * `CastTransportContext` (see `CastButtonRpc` return value). The bridge
 * components (`WorkbenchCastBridge`, `EditorCastBridge`) consume it from
 * context rather than the workbench sync store.
 *
 * This is the single seam for "is the cast going to a TV or a popup tab".
 * The chromecast adapter drives the native device picker; the local
 * adapter opens a popup and uses BroadcastChannel + MessageChannel. The
 * rest of the cast stack (subscription, event wiring, workbench sync) is
 * identical for both.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { TvMinimal, Cast, Copy, Check } from 'lucide-react';
import {
    Button,
    Dialog,
    DialogBackdrop,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@bitcobblers/wod-wiki-ui/primitives";
import { toast } from '@/hooks/use-toast';
import { useActiveRunStore } from '@/stores/activeRunStore';
import {
    sharedCastSessionManager,
    type CastSessionHandle,
    getCastBackend,
    setActiveCastTransport,
    type ICastBackend,
    type ICastBackendState,
    type IRpcTransport,
} from '@/hooks/useCastSignaling';
import { clockCommandForLegacyEvent, parseClockCommandPayload } from '@/hooks/useCastSignaling';
import { dispatchClockCommand, getClockSnapshot, subscribeClock } from '@/clock/clockCommands';
import type { ICastSubscription } from '@/hooks/useRuntimeTimer';
import { cn } from '@/lib/utils';
import { TEST_IDS } from '@/lib/testIds';
import { CastTransportProvider } from '@/contexts/CastTransportContext';
import { ProjectionSyncProvider } from '@/contexts/ProjectionSyncContext';
import { workbenchModeResolver } from '@/app/cast/workbenchModeResolver';
import { useCastWakeLock } from '@/hooks/useCastWakeLock';
import {
    diagnoseCastEnvironment,
    formatCastDiagnosticsReport,
    readBrowserCastEnvironment,
} from './castDiagnostics';

/**
 * CAF and the Cast RPC transport reject with different shapes: Error instances,
 * `{ code, description }` objects (chrome.cast.Error), and plain objects.
 * Logging them raw prints "[object Object]" and loses the failure code — the
 * thing you need when diagnosing a cast failure from console logs.
 */
export function describeCastError(err: unknown): string {
    if (err instanceof Error) return err.message;
    if (typeof err === 'object' && err !== null) {
        const { code, description } = err as { code?: unknown; description?: unknown };
        if (code !== undefined || description !== undefined) {
            return [code !== undefined ? String(code) : null, description ? String(description) : null]
                .filter((part): part is string => part !== null)
                .join(': ') || 'unknown';
        }
        try {
            return JSON.stringify(err);
        } catch {
            return String(err);
        }
    }
    return String(err);
}

// Module-scope coordination: several CastButtonRpc mounts share one cast
// session (e.g. mobile header + desktop PageActions + FullscreenTimer).
// Dedupe snapshot pushes, session adoption, and visibilitychange wake resyncs
// so they fire once per session instead of once per mounted button.
let lastPushedFingerprint = '';
let lastPushedTransport: IRpcTransport | null = null;
let sharedAdoptPromise: Promise<void> | null = null;
const mountedVisibilityHandlers = new Set<() => void>();

function onSharedVisibilityChange(): void {
    const first = mountedVisibilityHandlers.values().next().value;
    if (first) first();
}

function registerVisibilityHandler(handler: () => void): () => void {
    if (mountedVisibilityHandlers.size === 0) {
        document.addEventListener('visibilitychange', onSharedVisibilityChange);
    }
    mountedVisibilityHandlers.add(handler);
    return () => {
        mountedVisibilityHandlers.delete(handler);
        if (mountedVisibilityHandlers.size === 0) {
            document.removeEventListener('visibilitychange', onSharedVisibilityChange);
        }
    };
}

export const CastButtonRpc: React.FC = () => {
    const backend: ICastBackend = getCastBackend();
    const [backendState, setBackendState] = useState<ICastBackendState>(backend.state);
    const [isCasting, setIsCasting] = useState(false);
    // Casting must outlast display sleep: the browser keeps receiving
    // receiver events (workout control from the couch) only while awake.
    useCastWakeLock(isCasting);
    const [isDisconnecting, setIsDisconnecting] = useState(false);
    const [sessionSubscription, setSessionSubscription] = useState<ICastSubscription | null>(null);
    const [sessionHandle, setSessionHandle] = useState<CastSessionHandle | null>(null);
    const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
    const [lastError, setLastError] = useState<string | null>(null);
    const [copiedDiagnostics, setCopiedDiagnostics] = useState(false);

    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // One manager per button lifetime. The manager is the source of
    // truth for the active session — refs would defeat the point.
    const sessionManager = sharedCastSessionManager;
    const handleRef = useRef<CastSessionHandle | null>(sessionManager.getActiveHandle());
    const connectingRef = useRef(false);

    const backendStateRef = useRef(backendState);
    backendStateRef.current = backendState;
    const isCastingRef = useRef(isCasting);
    isCastingRef.current = isCasting;
    const isDisconnectingRef = useRef(isDisconnecting);
    isDisconnectingRef.current = isDisconnecting;
    const lastErrorRef = useRef(lastError);
    lastErrorRef.current = lastError;

    useEffect(() => {
        return () => {
            if (copiedTimerRef.current !== null) {
                clearTimeout(copiedTimerRef.current);
            }
        };
    }, []);

    const pushWorkbenchState = useCallback((handle: CastSessionHandle) => {
        const active = useActiveRunStore.getState();
        const message = workbenchModeResolver.resolve({
            viewMode: active.runtime ? 'track' : 'plan',
            executionStatus: active.execution.status,
            runtime: active.runtime,
            analyticsSegments: [],
            selectedBlock: null,
            documentItems: [],
        });
        handle.pushInitialWorkbench(message);
    }, []);

    const cleanupCast = useCallback((notifyRemote: boolean) => {
        const handle = handleRef.current;
        handleRef.current = null;
        if (handle) {
            sessionManager.dispose(notifyRemote);
        }
        setActiveCastTransport(null);
        setSessionHandle(null);
        setSessionSubscription(null);
        setIsCasting(false);
    }, [sessionManager]);

    const connectSession = useCallback(async (transport: IRpcTransport) => {
        if (connectingRef.current) return;
        connectingRef.current = true;
        try {
            // Read the registry once at connect time — we don't want
            // this callback to invalidate on every store update.
            const registry = useActiveRunStore.getState().subscriptionManager;
            const handle = sessionManager.connect(transport, registry);
            handleRef.current = handle;
            setSessionHandle(handle);
            setSessionSubscription(handle.subscription);
            setIsCasting(true);
            setLastError(null);
            // Publish the transport so runtimes created outside the workbench
            // session (the /run inline timer) can mirror to the receiver — the
            // context provider below only wraps this button. (#704)
            setActiveCastTransport(handle.transport);

            // Receiver events reach the browser through one gated path: the
            // clock-command channel carries validated {runId, command}
            // payloads straight to dispatchClockCommand; legacy D-Pad event
            // names are translated to the same commands so an old receiver
            // cannot bypass the paused/completed authority gates. There is
            // deliberately no direct-handle fallback — a rejected command
            // stays rejected (the receiver's UI already shows the gated
            // availability from the snapshot).
            handle.eventProvider.onEvent((event) => {
                if (event.name === 'receiver-disconnect') {
                    cleanupCast(false);
                    backend.endSession();
                    toast({
                        title: 'Cast session ended',
                        description: 'Disconnected from the TV.',
                    });
                    return;
                }
                if (event.name === 'clock-command') {
                    const payload = parseClockCommandPayload(event.data);
                    if (!payload) {
                        console.warn('[CastButtonRpc] Dropped malformed clock-command payload');
                        return;
                    }
                    if (!dispatchClockCommand(payload.runId, payload.command)) {
                        console.warn('[CastButtonRpc] Clock command rejected by authority:', payload.command.kind);
                    }
                    return;
                }
                const snapshot = getClockSnapshot();
                const command = clockCommandForLegacyEvent(event.name, snapshot);
                if (command && snapshot && !dispatchClockCommand(snapshot.runId, command)) {
                    console.warn('[CastButtonRpc] Legacy receiver event rejected by authority:', event.name);
                }
            });

            // Push the current active run mode immediately so the
            // receiver doesn't sit on the waiting screen on connect.
            pushWorkbenchState(handle);
        } finally {
            connectingRef.current = false;
        }
    }, [backend, cleanupCast, sessionManager, pushWorkbenchState]);

    // Adopt a platform session that outlived this mount (SPA navigation or
    // page reload): the CAF session is still running, so rebuild the local
    // transport against it rather than showing a dead "connected" button.
    // `connectSession` bails while `connectingRef` is set, so adoption tracks
    // its own in-flight flag.
    const adoptingRef = useRef(false);
    const adoptSession = useCallback(async () => {
        if (sessionManager.isConnected && sessionManager.getActiveHandle()) {
            const handle = sessionManager.getActiveHandle()!;
            handleRef.current = handle;
            setSessionHandle(handle);
            setSessionSubscription(handle.subscription);
            setIsCasting(true);
            return;
        }
        if (handleRef.current || adoptingRef.current) return;
        if (typeof backend.resumeSession !== 'function') return;
        if (sharedAdoptPromise) {
            await sharedAdoptPromise;
            const adopted = sessionManager.getActiveHandle();
            if (adopted) {
                handleRef.current = adopted;
                setSessionHandle(adopted);
                setSessionSubscription(adopted.subscription);
                setIsCasting(true);
            }
            return;
        }
        adoptingRef.current = true;
        const adoptWork = (async () => {
            try {
                const transport = await backend.resumeSession!();
                await connectSession(transport);
            } catch (err) {
                console.warn('[CastButtonRpc] Session resume failed:', describeCastError(err));
                cleanupCast(false);
                backend.endSession();
            }
        })().finally(() => {
            adoptingRef.current = false;
            if (sharedAdoptPromise === adoptWork) {
                sharedAdoptPromise = null;
            }
        });
        sharedAdoptPromise = adoptWork;
        await adoptWork;
    }, [backend, connectSession, cleanupCast, sessionManager]);

    // Subscribe to backend state changes.
    useEffect(() => {
        const unsub = backend.onStateChanged((s) => {
            setBackendState(s);
            if (s === 'session-active') {
                setIsCasting(true);
                // The platform session may have outlived this mount (SPA
                // navigation or page reload) — rebuild the local transport
                // against it instead of leaving a dead "connected" button.
                void adoptSession();
            } else if (
                s === 'ready' ||
                s === 'unavailable' ||
                s === 'loading'
            ) {
                setIsCasting(false);
            } else if (s === 'session-ended') {
                cleanupCast(false);
            }
        });
        return unsub;
    }, [backend, cleanupCast, adoptSession]);

    // Mount: if the platform session was already active before this component
    // existed (route remount after SPA navigation, or a reload where CAF
    // resumed before React subscribed), no state CHANGE will ever arrive —
    // adopt directly from the current state.
    useEffect(() => {
        if (sessionManager.isConnected && sessionManager.getActiveHandle()) {
            const handle = sessionManager.getActiveHandle()!;
            handleRef.current = handle;
            setSessionHandle(handle);
            setSessionSubscription(handle.subscription);
            setIsCasting(true);
        } else if (backend.state === 'session-active') {
            void adoptSession();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only by design; adoptSession reads live refs
    }, [backend, sessionManager]);

    // Push the sender's clock snapshot to the receiver, bound to the active
    // session's transport lifetime: one immediate publication on connect (the
    // run may already be live before the receiver attaches), then one push per
    // authoritative snapshot change via subscribeClock. Several button mounts
    // share one session, so the dedupe lives at module scope: a publication is
    // sent once per (snapshot, transport) pair. No replay queue — a send that
    // fails is dropped; the next snapshot or reconnect resyncs.
    useEffect(() => {
        const transport = sessionHandle?.transport;
        if (!transport) return;
        const push = () => {
            const snap = getClockSnapshot();
            const fingerprint = JSON.stringify(snap);
            if (fingerprint === lastPushedFingerprint && transport === lastPushedTransport) return;
            lastPushedFingerprint = fingerprint;
            lastPushedTransport = transport;
            try {
                transport.send({ type: 'rpc-clock-snapshot', snapshot: snap });
            } catch {
                // Transport dropped between the connected check and send —
                // the receiver resets on its own onDisconnected handler.
            }
        };
        push();
        return subscribeClock(push);
    }, [sessionHandle]);

    // Mobile lifecycle hardening (Bug B6): we intentionally do NOT send
    // `rpc-dispose` on `window.pagehide` — locking a phone or switching apps
    // fires `pagehide` and must NOT tear down the live TV workout. Explicit
    // Disconnect still calls `cleanupCast(true)`.
    //
    // On mobile resume (`visibilitychange` -> `'visible'`), verify transport
    // health (re-adopting the live CAF session if the local transport dropped),
    // clear snapshot dedupe fingerprints, re-push clock + workbench state, and
    // trigger `sessionManager.requestResync()` so projectors/bridges and
    // ClockSync immediately refresh the receiver.
    useEffect(() => {
        const onVisibilityChange = () => {
            if (document.visibilityState !== 'visible') return;
            const castingNow =
                isCastingRef.current ||
                backendStateRef.current === 'session-active' ||
                sessionManager.isConnected;
            if (!castingNow) return;

            const handle = sessionManager.getActiveHandle() ?? handleRef.current;
            if (!handle || !handle.transport.connected) {
                if (backendStateRef.current === 'session-active' || backend.state === 'session-active') {
                    if (handle && !handle.transport.connected) {
                        sessionManager.dispose(false);
                        handleRef.current = null;
                    }
                    void adoptSession();
                }
                return;
            }

            lastPushedFingerprint = '';
            lastPushedTransport = null;
            const snap = getClockSnapshot();
            lastPushedFingerprint = JSON.stringify(snap);
            lastPushedTransport = handle.transport;
            try {
                handle.transport.send({ type: 'rpc-clock-snapshot', snapshot: snap });
            } catch {
                // Transport dropped mid-resume; disconnect handler cleans up.
            }

            pushWorkbenchState(handle);
            sessionManager.requestResync?.();
        };

        return registerVisibilityHandler(onVisibilityChange);
    }, [backend, sessionManager, adoptSession, pushWorkbenchState]);

    const isLoading = backendState === 'loading';
    const isUnavailable = backendState === 'unavailable';
    const isAvailable = backendState === 'ready';
    const isConnected = backendState === 'session-active';
    const isConnecting = backendState === 'connecting';
    const isCastActive = isCasting && isConnected;
    const isCurrentlyConnecting = isConnecting;
    const isCurrentlyBusy = isCurrentlyConnecting || isDisconnecting || isLoading;
    const canInteract = isAvailable || isConnected;

    useEffect(() => {
        const btn = buttonRef.current;
        if (!btn) return;

        const onNativeClick = async () => {
            if (backendStateRef.current === 'loading') {
                return;
            }

            if (backendStateRef.current === 'session-active') {
                if (isDisconnectingRef.current) return;

                setIsDisconnecting(true);
                try {
                    cleanupCast(true);
                    backend.endSession();
                } finally {
                    setTimeout(() => setIsDisconnecting(false), 2000);
                }
                return;
            }

            try {
                const transport = await backend.startSession();
                setIsCasting(true);
                await connectSession(transport);
            } catch (err) {
                const message = describeCastError(err);
                const lower = message.toLowerCase();
                if (lower === 'cancel' || lower.includes('cancel')) {
                    console.log('[CastButtonRpc] Cast request canceled or gesture expired');
                } else if (
                    lower.includes('receiver_unavailable') ||
                    lower.includes('no_devices') ||
                    lower.includes('not supported') ||
                    lower.includes('not configured')
                ) {
                    console.warn('[CastButtonRpc] No Cast receiver available:', message);
                    setLastError(message);
                    const env = readBrowserCastEnvironment({
                        backendState: backendStateRef.current,
                        isCasting: false,
                        lastError: message,
                    });
                    const diag = diagnoseCastEnvironment(env);
                    toast({
                        title: 'No Cast receiver available',
                        description: diag.summary,
                    });
                    setDiagnosticsOpen(true);
                } else {
                    console.error('[CastButtonRpc] Cast failed:', message);
                    setLastError(message);
                    toast({
                        title: 'Cast failed',
                        description: `Unable to start Cast session: ${message}`,
                        variant: 'destructive',
                    });
                    setDiagnosticsOpen(true);
                }
                cleanupCast(false);
            }
        };

        const handleNativeClick = () => {
            void onNativeClick();
        };

        btn.addEventListener('click', handleNativeClick);
        return () => btn.removeEventListener('click', handleNativeClick);
    }, [backend, connectSession, cleanupCast, isUnavailable]);

    const handleUnavailableClick = useCallback(() => {
        const env = readBrowserCastEnvironment({
            backendState: backendStateRef.current,
            isCasting: false,
            lastError: lastErrorRef.current,
        });
        const diag = diagnoseCastEnvironment(env);
        toast({
            title: 'Cast unavailable',
            description: diag.summary,
        });
        setDiagnosticsOpen(true);
    }, []);

    const handleCopyDiagnostics = useCallback(async () => {
        const env = readBrowserCastEnvironment({
            backendState: backendStateRef.current,
            isCasting: isCastingRef.current,
            lastError: lastErrorRef.current,
        });
        const report = formatCastDiagnosticsReport(env);
        try {
            if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(report);
                setCopiedDiagnostics(true);
                if (copiedTimerRef.current !== null) {
                    clearTimeout(copiedTimerRef.current);
                }
                copiedTimerRef.current = setTimeout(() => {
                    setCopiedDiagnostics(false);
                    copiedTimerRef.current = null;
                }, 2000);
                return;
            }
        } catch {
            // Fall through to error toast
        }
        toast({
            title: 'Could not copy diagnostics',
            description: 'Clipboard access was blocked. Select and copy the diagnostics text manually.',
        });
    }, []);

    const diagnosticsEnv = diagnosticsOpen
        ? readBrowserCastEnvironment({
            backendState,
            isCasting,
            lastError,
        })
        : null;
    const diagnosis = diagnosticsEnv ? diagnoseCastEnvironment(diagnosticsEnv) : null;
    const diagnosticsReport = diagnosticsEnv && diagnosis
        ? formatCastDiagnosticsReport(diagnosticsEnv, diagnosis)
        : '';

    const diagnosticsModal = (
        <Dialog open={diagnosticsOpen} onOpenChange={setDiagnosticsOpen}>
            <DialogBackdrop className="z-[70]" />
            <DialogContent
                data-testid={TEST_IDS.CAST_DIAGNOSTICS_DIALOG}
                className="z-[71] max-w-md bg-popover text-popover-foreground border border-border"
            >
                <DialogHeader>
                    <DialogTitle className="text-foreground">
                        {diagnosis?.title ?? 'Cast diagnostics'}
                    </DialogTitle>
                    <DialogDescription>
                        {diagnosis?.summary ?? 'Review Cast status and environment details.'}
                    </DialogDescription>
                </DialogHeader>

                {diagnosis && diagnosis.guidance.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-foreground/90">
                        {diagnosis.guidance.map((step) => (
                            <li key={step}>{step}</li>
                        ))}
                    </ul>
                )}

                {diagnosticsReport && (
                    <pre className="mt-3 max-h-48 overflow-auto rounded-md bg-muted/60 p-3 text-xs font-mono text-foreground/90 whitespace-pre-wrap break-all select-all">
                        {diagnosticsReport}
                    </pre>
                )}

                <DialogFooter className="mt-4 flex items-center justify-end gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="max-lg:min-h-11"
                        onClick={() => void handleCopyDiagnostics()}
                    >
                        {copiedDiagnostics ? (
                            <>
                                <Check className="mr-1.5 h-4 w-4" aria-hidden="true" />
                                Copied diagnostics
                            </>
                        ) : (
                            <>
                                <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />
                                Copy diagnostics
                            </>
                        )}
                    </Button>
                    <Button
                        type="button"
                        variant="default"
                        size="sm"
                        className="max-lg:min-h-11"
                        onClick={() => setDiagnosticsOpen(false)}
                    >
                        Close
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );

    if (isUnavailable) {
        return (
            <>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    data-testid={TEST_IDS.CAST_BUTTON}
                    aria-description="Opens Cast troubleshooting diagnostics"
                    className="min-h-11 min-w-11 opacity-40"
                    aria-label="Cast to TV (unavailable)"
                    title="Cast to TV (unavailable — click for diagnostics)"
                    onClick={handleUnavailableClick}
                >
                    <Cast className="h-5 w-5" aria-hidden="true" />
                    <span className="sr-only">Cast to TV (unavailable)</span>
                </Button>
                {diagnosticsModal}
            </>
        );
    }

    const buttonAriaLabel = isCastActive
        ? 'Stop casting'
        : isLoading
            ? 'Cast to TV (loading)'
            : 'Cast to TV';
    const buttonTitle = isCastActive
        ? 'Stop casting'
        : isLoading
            ? 'Loading Cast...'
            : isCurrentlyConnecting
                ? 'Connecting...'
                : 'Cast to TV';

    return (
        <CastTransportProvider transport={sessionHandle?.transport ?? null}>
            <ProjectionSyncProvider chromecastSubscription={sessionSubscription}>
                <Button
                    ref={buttonRef}
                    type="button"
                    variant="ghost"
                    size="icon"
                    data-testid={TEST_IDS.CAST_BUTTON}
                    disabled={isCurrentlyBusy}
                    focusableWhenDisabled={isLoading}
                    aria-busy={isLoading || isCurrentlyConnecting ? 'true' : undefined}
                    onClick={() => { /* listener attached imperatively */ }}
                    className={cn(
                        'min-h-11 min-w-11 transition-all',
                        isCastActive && 'text-signal-positive ring-2 ring-signal-positive/30',
                        (isCurrentlyConnecting || isLoading) && 'animate-pulse',
                        isCurrentlyConnecting && 'text-signal-caution',
                        isLoading && 'opacity-60',
                        !canInteract && !isLoading && 'opacity-50',
                    )}
                    aria-label={buttonAriaLabel}
                    title={buttonTitle}
                >
                    {isCastActive ? <TvMinimal className="h-5 w-5" aria-hidden="true" /> : <Cast className="h-5 w-5" aria-hidden="true" />}
                    <span className="sr-only">{buttonAriaLabel}</span>
                </Button>
                {diagnosticsModal}
            </ProjectionSyncProvider>
        </CastTransportProvider>
    );
};
