/**
 * ChromecastSdk.ts
 *
 * Loads the Google Cast Application Framework (CAF) sender SDK and exposes a
 * thin, promise-based wrapper around device discovery and session management.
 *
 * Lifecycle
 * ---------
 * 1. `index.html` preloads `cast_sender.js?loadCastFramework=1` with a safe
 *    early `__onGCastApiAvailable` hook so availability is captured even if
 *    the SDK finishes loading before app code boots.
 * 2. Call `ChromecastSdk.load(appId)` once (idempotent).
 * 3. Await the returned promise — resolves immediately if `window.cast.framework`
 *    is already present, or once `window.__onGCastApiAvailable` fires and the
 *    SDK has been initialised with `appId`.
 * 4. Call `ChromecastSdk.requestSession()` synchronously from a user gesture
 *    to open the native device picker.
 * 5. Listen to `ChromecastSdk.on(event, handler)` for state changes.
 */
import type {
    CastContextLike,
    CastSessionStateChangedEvent,
    SenderCastSessionLike,
} from '@/types/cast/sdk';
import { rpcError, rpcLog, rpcWarn } from './rpc/rpcLogger';

const CAST_SENDER_SCRIPT_SRC =
    'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';

declare global {
    interface Window {
        __onGCastApiAvailable?: (isAvailable: boolean, error?: unknown) => void;
        __wodCastApiAvailableResult?: { isAvailable: boolean; error?: unknown };
        __wodCastApiAvailableListener?: (isAvailable: boolean, error?: unknown) => void;
        __wodCastScriptError?: boolean;
        cast?: {
            framework?: {
                CastContext: { getInstance(): CastContextLike };
                CastContextEventType: { SESSION_STATE_CHANGED: string };
                SessionState?: {
                    SESSION_STARTED: string;
                    SESSION_RESUMED: string;
                    SESSION_ENDED: string;
                    NO_SESSION: string;
                };
            };
        };
        chrome?: {
            cast?: {
                AutoJoinPolicy?: { ORIGIN_SCOPED?: string };
            };
        };
    }
}

export type CastSdkState =
    | 'not-loaded'
    | 'loading'
    | 'unavailable'   // SDK loaded but Cast not supported in this browser
    | 'ready'         // SDK ready, no active session
    | 'session-active';

type SdkEventName = 'state-changed' | 'session-started' | 'session-ended';
type SdkListener = (...args: unknown[]) => void;

export class ChromecastSdkClass {
    private state: CastSdkState = 'not-loaded';
    private readonly listeners: Map<SdkEventName, SdkListener[]> = new Map();
    private loadPromise: Promise<void> | null = null;
    private appId: string | null = null;
    private boundContext: CastContextLike | null = null;

    // ── Event bus ────────────────────────────────────────────────────────────
    on(event: SdkEventName, listener: SdkListener) {
        if (!this.listeners.has(event)) this.listeners.set(event, []);
        this.listeners.get(event)!.push(listener);
        return () => this.off(event, listener);
    }

    off(event: SdkEventName, listener: SdkListener) {
        const arr = this.listeners.get(event) ?? [];
        this.listeners.set(event, arr.filter(l => l !== listener));
    }

    private emit(event: SdkEventName, ...args: unknown[]) {
        this.listeners.get(event)?.forEach(l => l(...args));
    }

    // ── State ────────────────────────────────────────────────────────────────
    getState(): CastSdkState { return this.state; }

    private setState(next: CastSdkState) {
        if (this.state !== next) {
            this.state = next;
            this.emit('state-changed', next);
        }
    }

    // ── Load ─────────────────────────────────────────────────────────────────
    /**
     * Load the Cast sender SDK and initialise with `appId`.
     * Safe to call multiple times — subsequent calls return the same promise.
     */
    load(appId: string): Promise<void> {
        if (this.loadPromise && this.appId === appId) return this.loadPromise;
        this.appId = appId;
        this.loadPromise = this._load(appId).catch((err) => {
            // A failed load must not poison later retries (e.g. a transient
            // network failure): drop the memo so the next load() re-attempts.
            if (this.appId === appId) {
                this.loadPromise = null;
                this.appId = null;
            }
            throw err;
        });
        return this.loadPromise;
    }

    private _load(appId: string): Promise<void> {
        // Fast path: `cast_sender.js` already finished loading and populated
        // `window.cast.framework` before `ChromecastSdk.load()` was called.
        if (window.cast?.framework) {
            delete window.__wodCastApiAvailableResult;
            delete window.__wodCastScriptError;
            try {
                this._initFramework(appId);
                return Promise.resolve();
            } catch (err) {
                this.setState('unavailable');
                return Promise.reject(err);
            }
        }

        // Fast path: index.html's early `__onGCastApiAvailable` already fired.
        if (window.__wodCastApiAvailableResult) {
            const early = window.__wodCastApiAvailableResult;
            delete window.__wodCastApiAvailableResult;
            if (!early.isAvailable) {
                rpcWarn('Cast SDK', 'Not available:', early.error);
                this.setState('unavailable');
                return Promise.reject(new Error('Cast SDK unavailable'));
            }
            try {
                this._initFramework(appId);
                return Promise.resolve();
            } catch (err) {
                this.setState('unavailable');
                return Promise.reject(err);
            }
        }

        // Fast path: preloaded script tag already failed before `load()` ran.
        if (window.__wodCastScriptError) {
            delete window.__wodCastScriptError;
            const failedTag = document.querySelector(`script[src="${CAST_SENDER_SCRIPT_SRC}"]`);
            failedTag?.remove();
            this.setState('unavailable');
            return Promise.reject(new Error('Failed to load cast_sender.js'));
        }

        this.setState('loading');

        return new Promise((resolve, reject) => {
            let settled = false;

            const handleAvailable = (isAvailable: boolean, error?: unknown) => {
                if (settled) return;
                settled = true;
                delete window.__wodCastApiAvailableListener;
                delete window.__wodCastApiAvailableResult;

                if (!isAvailable) {
                    rpcWarn('Cast SDK', 'Not available:', error);
                    this.setState('unavailable');
                    reject(
                        error instanceof Error
                            ? error
                            : new Error(typeof error === 'string' && error ? error : 'Cast SDK unavailable'),
                    );
                    return;
                }

                try {
                    this._initFramework(appId);
                    resolve();
                } catch (err) {
                    this.setState('unavailable');
                    reject(err);
                }
            };

            // Register callback BEFORE injecting the script (and hook into any
            // early wrapper installed by index.html).
            window.__wodCastApiAvailableListener = handleAvailable;
            window.__onGCastApiAvailable = handleAvailable;

            const existingScript = document.querySelector<HTMLScriptElement>(
                `script[src="${CAST_SENDER_SCRIPT_SRC}"]`,
            );
            if (!existingScript) {
                const script = document.createElement('script');
                script.async = true;
                script.src = CAST_SENDER_SCRIPT_SRC;
                script.onerror = () => {
                    script.remove();
                    handleAvailable(false, 'Failed to load cast_sender.js');
                };
                document.head.appendChild(script);
            } else {
                existingScript.addEventListener(
                    'error',
                    () => {
                        existingScript.remove();
                        handleAvailable(false, 'Failed to load cast_sender.js');
                    },
                    { once: true },
                );
            }
        });
    }

    private _initFramework(appId: string) {
        const { cast, chrome } = window;
        if (!cast?.framework) throw new Error('cast.framework not found after SDK load');

        const ctx = cast.framework.CastContext.getInstance();
        ctx.setOptions({
            receiverApplicationId: appId,
            autoJoinPolicy: chrome?.cast?.AutoJoinPolicy?.ORIGIN_SCOPED ?? 'origin_scoped',
            resumeSavedSession: true,
        });

        // Listen for session state changes (guard against duplicate bindings on the same context)
        if (this.boundContext !== ctx) {
            this.boundContext = ctx;
            ctx.addEventListener(
                cast.framework.CastContextEventType.SESSION_STATE_CHANGED,
                (event: CastSessionStateChangedEvent) => {
                    const SS = window.cast?.framework?.SessionState;
                    if (!SS) return;
                    switch (event.sessionState) {
                        case SS.SESSION_STARTED:
                        case SS.SESSION_RESUMED:
                            this.setState('session-active');
                            this.emit('session-started', ctx.getCurrentSession());
                            break;
                        case SS.SESSION_ENDED:
                        case SS.NO_SESSION:
                            this.setState('ready');
                            this.emit('session-ended');
                            break;
                    }
                },
            );
        }

        const existingSession = ctx.getCurrentSession();
        if (existingSession) {
            this.setState('session-active');
            this.emit('session-started', existingSession);
        } else {
            this.setState('ready');
        }
        rpcLog('Cast SDK', 'Initialised with App ID:', appId);
    }

    // ── Control ──────────────────────────────────────────────────────────────
    /**
     * Open the native Chromecast device picker.
     * Invokes `ctx.requestSession()` synchronously on the caller's turn (zero
     * extra microtask overhead) so Chrome's transient user activation is never
     * lost on mobile or desktop.
     */
    requestSession(): Promise<void> {
        const { cast } = window;
        if (!cast?.framework) {
            return Promise.reject(new Error('Cast SDK not loaded'));
        }

        const ctx = cast.framework.CastContext.getInstance();

        let pending: Promise<unknown>;
        try {
            pending = ctx.requestSession();
        } catch (err) {
            return Promise.reject(err);
        }

        return Promise.resolve(pending).then((err) => {
            if (err) {
                if (err === 'cancel') throw new Error('cancel');
                rpcError('Cast SDK', 'requestSession() error code:', err);
                throw new Error(`Cast session request failed: ${String(err)}`);
            }

            const session = ctx.getCurrentSession();
            rpcLog('Cast SDK', 'requestSession() succeeded — sessionId:', session?.getSessionId?.());
        });
    }

    /** End the current cast session. */
    endSession() {
        window.cast?.framework?.CastContext.getInstance()
            ?.getCurrentSession()
            ?.endSession?.(true);
    }

    isSessionActive(): boolean {
        return this.state === 'session-active';
    }

    /**
     * Return the current Cast session, or null if none is active.
     * Used by `ChromecastBackend` to build a `CastNamespaceRpcTransport`.
     */
    getSession(): SenderCastSessionLike | null {
        return window.cast?.framework?.CastContext.getInstance()
            ?.getCurrentSession() ?? null;
    }
}

export const ChromecastSdk = new ChromecastSdkClass();
