/**
 * receiver-rpc.test.tsx — Cross-mode focus transition tests for the Chromecast receiver.
 *
 * Verifies that spatial navigation is reset cleanly when the receiver transitions
 * between preview, active, and review modes (WOD-662).
 */

import React, { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, act } from '@testing-library/react';
import { useSpatialNavigation } from './hooks/useSpatialNavigation';
import { ReceiverApp } from '../app/receiver-rpc';
import { setClockKeyMode } from './clock/clockCommands';
import { TEST_IDS } from './lib/testIds';
import { CAST_NAMESPACE } from './types/cast/messages';
import { DEFAULT_SENDER_STALE_TIMEOUT_MS } from './services/cast/rpc/ReceiverSessionManager';
import type {
    CastReceiverContextLike,
    CastReceiverEventListener,
    CastReceiverMessageListener,
} from './types/cast/sdk';

// ── JSDOM polyfill ─────────────────────────────────────────────────────────
// JSDOM does not implement scrollIntoView; the hook calls it on focus changes.
if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
}

// ── Test harness: simulate mode-driven ReceiverApp focus behaviour ─────────

/**
 * Minimal harness that exercises the same focus-reset logic as ReceiverApp
 * without pulling in the full Cast SDK initialization.
 */
const FocusTransitionHarness: React.FC<{
    mode: 'idle' | 'preview' | 'active' | 'review';
    previewBlocks?: Array<{ id: string; title: string }>;
}> = ({ mode, previewBlocks = [] }) => {
    const [currentMode, setCurrentMode] = useState(mode);

    const { getFocusProps, reset, focusedId } = useSpatialNavigation({
        enabled: true,
        initialFocusId: currentMode === 'preview'
            ? 'preview-block-0'
            : currentMode === 'review'
                ? 'btn-dismiss'
                : 'btn-next',
    });

    // Cross-mode focus reset strategy (mirrors receiver-rpc.tsx WOD-662)
    useEffect(() => {
        if (currentMode === 'preview') {
            const targetId = previewBlocks.length > 0 ? 'preview-block-0' : null;
            reset(targetId);
        } else if (currentMode === 'active') {
            reset('btn-next');
        } else if (currentMode === 'review') {
            reset('btn-dismiss');
        } else {
            reset(null);
        }
    }, [currentMode, previewBlocks.length, reset]);

    return (
        <div>
            <div data-testid="focused-id">{focusedId ?? 'null'}</div>
            <button data-testid="set-preview" onClick={() => setCurrentMode('preview')}>Preview</button>
            <button data-testid="set-active" onClick={() => setCurrentMode('active')}>Active</button>
            <button data-testid="set-review" onClick={() => setCurrentMode('review')}>Review</button>
            <button data-testid="set-idle" onClick={() => setCurrentMode('idle')}>Idle</button>

            {currentMode === 'preview' && (
                <div key="preview">
                    {previewBlocks.map((block, index) => (
                        <button key={block.id} {...getFocusProps(`preview-block-${index}`)} data-testid={`preview-block-${index}`}>
                            {block.title}
                        </button>
                    ))}
                </div>
            )}

            {currentMode === 'active' && (
                <div key="active">
                    <button {...getFocusProps('btn-next')} data-testid="btn-next">Next</button>
                    <button {...getFocusProps('btn-stop')} data-testid="btn-stop">Stop</button>
                </div>
            )}

            {currentMode === 'review' && (
                <div key="review">
                    <button {...getFocusProps('btn-dismiss')} data-testid="btn-dismiss">Dismiss</button>
                </div>
            )}
        </div>
    );
};

describe('Cross-Mode Focus Transitions (WOD-662)', () => {
    afterEach(() => {
        cleanup();
    });

    it('should reset focus to preview-block-0 when entering preview mode', () => {
        const { getByTestId } = render(
            <FocusTransitionHarness mode="idle" previewBlocks={[{ id: 'b1', title: 'Fran' }]} />,
        );

        act(() => {
            getByTestId('set-preview').click();
        });

        expect(getByTestId('focused-id').textContent).toBe('preview-block-0');
        expect(getByTestId('preview-block-0').getAttribute('data-nav-focused')).toBe('true');
    });

    it('should reset focus to btn-next when entering active mode', () => {
        const { getByTestId } = render(
            <FocusTransitionHarness mode="preview" previewBlocks={[{ id: 'b1', title: 'Fran' }]} />,
        );

        act(() => {
            getByTestId('set-active').click();
        });

        expect(getByTestId('focused-id').textContent).toBe('btn-next');
        expect(getByTestId('btn-next').getAttribute('data-nav-focused')).toBe('true');
    });

    it('should reset focus to btn-dismiss when entering review mode', () => {
        const { getByTestId } = render(
            <FocusTransitionHarness mode="active" previewBlocks={[]} />,
        );

        act(() => {
            getByTestId('set-review').click();
        });

        expect(getByTestId('focused-id').textContent).toBe('btn-dismiss');
        expect(getByTestId('btn-dismiss').getAttribute('data-nav-focused')).toBe('true');
    });

    it('should clear all focus when entering idle mode', () => {
        const { getByTestId, queryByTestId } = render(
            <FocusTransitionHarness mode="active" previewBlocks={[]} />,
        );

        act(() => {
            getByTestId('set-idle').click();
        });

        expect(getByTestId('focused-id').textContent).toBe('null');
        expect(queryByTestId('btn-next')).toBeNull();
    });

    it('should remove focus class from old elements on mode transition', () => {
        const { getByTestId, queryByTestId } = render(
            <FocusTransitionHarness mode="preview" previewBlocks={[{ id: 'b1', title: 'Fran' }]} />,
        );

        act(() => {
            getByTestId('set-active').click();
        });

        // Old preview element should be unmounted (key change forces remount)
        expect(queryByTestId('preview-block-0')).toBeNull();

        // New active element should be focused
        expect(getByTestId('btn-next').getAttribute('data-nav-focused')).toBe('true');
    });

    it('should handle preview mode with no blocks by clearing focus', () => {
        const { getByTestId } = render(
            <FocusTransitionHarness mode="idle" previewBlocks={[]} />,
        );

        act(() => {
            getByTestId('set-preview').click();
        });

        expect(getByTestId('focused-id').textContent).toBe('null');
    });
});

// ── ReceiverApp CastNamespaceRpcTransport & stale heartbeat badge tests ───────

function createFakeReceiverCastEnv() {
    const msgListeners = new Set<CastReceiverMessageListener>();
    const sysListeners = new Map<string, Set<CastReceiverEventListener>>();
    const sent: Array<{ namespace: string; senderId: string | undefined; message: unknown }> = [];
    const startCalls: unknown[] = [];
    const stopCalls: number[] = [];

    const context: CastReceiverContextLike = {
        start: (opts) => {
            startCalls.push(opts);
        },
        stop: () => {
            stopCalls.push(Date.now());
        },
        addEventListener: (type, handler) => {
            const list = Array.isArray(type) ? type : [type];
            for (const t of list) {
                if (!sysListeners.has(t)) sysListeners.set(t, new Set());
                sysListeners.get(t)!.add(handler);
            }
        },
        removeEventListener: (type, handler) => {
            const list = Array.isArray(type) ? type : [type];
            for (const t of list) {
                sysListeners.get(t)?.delete(handler);
            }
        },
        addCustomMessageListener: (_ns, listener) => {
            msgListeners.add(listener);
        },
        removeCustomMessageListener: (_ns, listener) => {
            msgListeners.delete(listener);
        },
        sendCustomMessage: (namespace, senderId, message) => {
            sent.push({ namespace, senderId, message });
        },
    };

    (window as unknown as Record<string, unknown>).cast = {
        framework: {
            CastReceiverContext: {
                getInstance: () => context,
            },
            system: {
                EventType: {
                    READY: 'ready',
                    SENDER_CONNECTED: 'senderconnected',
                    SENDER_DISCONNECTED: 'senderdisconnected',
                },
            },
        },
    };

    return {
        sent,
        startCalls,
        stopCalls,
        emitSystem: (type: string, senderId?: string) => {
            for (const h of [...(sysListeners.get(type) ?? [])]) {
                h({ type, senderId });
            }
        },
        deliverMessage: (data: unknown, senderId = 'sender-1') => {
            for (const l of [...msgListeners]) {
                l({ senderId, data });
            }
        },
        cleanup: () => {
            delete (window as unknown as Record<string, unknown>).cast;
        },
    };
}

describe('ReceiverApp over CastNamespaceRpcTransport', () => {
    afterEach(() => {
        setClockKeyMode('navigation');
        cleanup();
        vi.useRealTimers();
        delete (window as unknown as Record<string, unknown>).cast;
    });

    it('broadcasts cast-ready on READY and SENDER_CONNECTED, connects on cast-hello, and survives duplicate cast-hello without teardown', () => {
        const env = createFakeReceiverCastEnv();
        const { getByText, queryByText } = render(<ReceiverApp />);

        expect(env.startCalls).toHaveLength(1);

        // CAF READY broadcasts cast-ready with undefined senderId
        act(() => {
            env.emitSystem('ready');
        });
        expect(env.sent).toContainEqual({
            namespace: CAST_NAMESPACE,
            senderId: undefined,
            message: { type: 'cast-ready' },
        });

        // CAF SENDER_CONNECTED announces cast-ready to the joining sender
        act(() => {
            env.emitSystem('senderconnected', 'sender-1');
        });
        expect(env.sent).toContainEqual({
            namespace: CAST_NAMESPACE,
            senderId: 'sender-1',
            message: { type: 'cast-ready' },
        });

        // Sender initiates handshake and pushes preview workbench state
        act(() => {
            env.deliverMessage({ type: 'cast-hello' }, 'sender-1');
            env.deliverMessage({
                type: 'rpc-workbench-update',
                mode: 'preview',
                previewData: {
                    title: 'Morning Fran',
                    blocks: [{ id: 'b1', title: '21-15-9', statementCount: 3 }],
                },
            }, 'sender-1');
        });
        expect(getByText('Morning Fran')).toBeTruthy();

        // Duplicate cast-hello must NOT tear down the live session
        act(() => {
            env.deliverMessage({ type: 'cast-hello' }, 'sender-1');
        });
        expect(getByText('Morning Fran')).toBeTruthy();

        // CAF SENDER_DISCONNECTED returns receiver to waiting screen
        act(() => {
            env.emitSystem('senderdisconnected', 'sender-1');
        });
        expect(queryByText('Morning Fran')).toBeNull();
        expect(getByText(/Wod\.Wiki \/\/ disconnected/i)).toBeTruthy();

        // Subsequent sender can reconnect cleanly without reloading receiver page
        act(() => {
            env.deliverMessage({ type: 'cast-hello' }, 'sender-2');
            env.deliverMessage({
                type: 'rpc-workbench-update',
                mode: 'preview',
                previewData: {
                    title: 'Evening Cindy',
                    blocks: [{ id: 'b2', title: '20m AMRAP', statementCount: 4 }],
                },
            }, 'sender-2');
        });
        expect(getByText('Evening Cindy')).toBeTruthy();

        env.cleanup();
    });

    it('renders non-blocking "Phone asleep — timer still running" badge when sender heartbeat goes stale (>35s) and clears on incoming message', () => {
        vi.useFakeTimers();
        const env = createFakeReceiverCastEnv();
        const { getByTestId, queryByTestId } = render(<ReceiverApp />);

        act(() => {
            env.emitSystem('ready');
            env.deliverMessage({ type: 'cast-hello' }, 'sender-1');
            env.deliverMessage({
                type: 'rpc-workbench-update',
                mode: 'active',
                previewData: { title: 'Murph', blocks: [] },
            }, 'sender-1');
        });

        // Freshly connected: badge must not be shown
        expect(queryByTestId(TEST_IDS.RECEIVER_SENDER_STALE_BADGE)).toBeNull();

        // After 35s with no messages/heartbeats: stale badge renders
        act(() => {
            vi.advanceTimersByTime(DEFAULT_SENDER_STALE_TIMEOUT_MS);
        });
        const badge = getByTestId(TEST_IDS.RECEIVER_SENDER_STALE_BADGE);
        expect(badge.textContent).toContain('Phone asleep — timer still running');

        // Incoming heartbeat clears badge immediately
        act(() => {
            env.deliverMessage({ type: 'rpc-heartbeat', timestamp: Date.now() }, 'sender-1');
        });
        expect(queryByTestId(TEST_IDS.RECEIVER_SENDER_STALE_BADGE)).toBeNull();

        env.cleanup();
    });

    it('disposes the prior session handle on SENDER_DISCONNECTED so reconnect sends exactly 1 rpc-clock-sync-response', () => {
        const env = createFakeReceiverCastEnv();
        render(<ReceiverApp />);

        // First sender connects
        act(() => {
            env.emitSystem('ready');
            env.deliverMessage({ type: 'cast-hello' }, 'sender-1');
        });

        // First sender disconnects via CAF SENDER_DISCONNECTED
        act(() => {
            env.emitSystem('senderdisconnected', 'sender-1');
        });

        // Second sender connects on the same persistent CastNamespaceRpcTransport
        act(() => {
            env.deliverMessage({ type: 'cast-hello' }, 'sender-2');
        });

        const sentBefore = env.sent.length;
        act(() => {
            env.deliverMessage({ type: 'rpc-clock-sync-request', timestamp: 50_000 }, 'sender-2');
        });

        const syncResponses = env.sent
            .slice(sentBefore)
            .filter(
                (entry) =>
                    typeof entry.message === 'object' &&
                    entry.message !== null &&
                    (entry.message as { type?: string }).type === 'rpc-clock-sync-response',
            );
        expect(syncResponses).toHaveLength(1);
        expect(syncResponses[0]?.senderId).toBe('sender-2');

        env.cleanup();
    });

    it('survives Android Chrome Cast null-stripped rpc-clock-snapshot (entry/error/selectedOccurrenceId omitted) without throwing on entry.label and clears snapshot when snapshot: null is stripped', () => {
        const env = createFakeReceiverCastEnv();
        const { getByTestId, queryByTestId } = render(<ReceiverApp />);

        act(() => {
            env.emitSystem('ready');
            env.deliverMessage({ type: 'cast-hello' }, 'sender-1');
            env.deliverMessage({
                type: 'rpc-workbench-update',
                mode: 'active',
                previewData: { title: 'Welcome', blocks: [] },
            }, 'sender-1');
            // Simulate Android Chrome CastSession.sendMessage stripping null keys
            // (entry: null, error: null, selectedOccurrenceId: null omitted on the wire)
            env.deliverMessage({
                type: 'rpc-clock-snapshot',
                snapshot: {
                    runId: 'run-home-sample',
                    phase: 'live',
                    status: 'running',
                    canNext: true,
                    canStop: true,
                    stopRequested: false,
                    reps: [],
                    saving: false,
                },
            }, 'sender-1');
        });

        // ClockCommandBoard must mount cleanly without opening an entry overlay or crashing on entry.label
        expect(getByTestId('clock-command-board')).toBeTruthy();
        expect(queryByTestId('clock-entry-overlay')).toBeNull();
        expect(queryByTestId('receiver-controls-disabled')).toBeNull();

        // Simulate Android Chrome stripping `snapshot: null` -> `{ type: 'rpc-clock-snapshot' }`
        act(() => {
            env.deliverMessage({ type: 'rpc-clock-snapshot' }, 'sender-1');
        });
        expect(getByTestId('receiver-controls-disabled')).toBeTruthy();

        env.cleanup();
    });

    it('renders drilled-in notebook library state and dispatches library-browse back events from Preview and Notebook views', () => {
        const env = createFakeReceiverCastEnv();
        const { getByRole, getByText } = render(<ReceiverApp />);

        act(() => {
            env.emitSystem('ready');
            env.deliverMessage({ type: 'cast-hello' }, 'sender-1');
            env.deliverMessage({
                type: 'rpc-library-state',
                view: 'notebook',
                entries: [
                    {
                        notebookId: 'girls',
                        title: 'The Girls Benchmarks',
                        href: '/notebook/girls',
                        itemCount: 1,
                    },
                ],
                activeNotebook: {
                    notebookId: 'girls',
                    title: 'The Girls Benchmarks',
                    href: '/notebook/girls',
                    sort: 'title-asc',
                    filter: {},
                    availableTags: [],
                    jumpBuckets: [],
                    totalCount: 1,
                    filteredCount: 1,
                    offset: 0,
                    limit: 24,
                    items: [
                        {
                            noteId: 'fran',
                            title: 'Fran',
                            href: '/notebook/girls/fran',
                            blockCount: 1,
                            runnableCount: 1,
                        },
                    ],
                },
            }, 'sender-1');
        });

        expect(getByRole('heading', { name: 'The Girls Benchmarks' })).toBeTruthy();

        // Escape in drilled-in notebook asks browser to return to notebooks list
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        });
        expect(env.sent.some((s) => {
            const m = s.message as { type?: string; name?: string; data?: { action?: string } };
            return m.type === 'rpc-event' && m.name === 'library-browse' && m.data?.action === 'list-notebooks';
        })).toBe(true);

        // Entering preview mode renders back button and Escape dispatches action: 'back'
        act(() => {
            env.deliverMessage({
                type: 'rpc-workbench-update',
                mode: 'preview',
                previewData: {
                    title: 'Fran',
                    blocks: [{ id: 'b1', title: '21-15-9', statementCount: 3 }],
                },
            }, 'sender-1');
        });
        expect(getByText('21-15-9')).toBeTruthy();

        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        });
        expect(env.sent.some((s) => {
            const m = s.message as { type?: string; name?: string; data?: { action?: string } };
            return m.type === 'rpc-event' && m.name === 'library-browse' && m.data?.action === 'back';
        })).toBe(true);

        env.cleanup();
    });

    it('activates focused library, back, preview, and stop-confirm controls on Enter and NumpadEnter even in keypad mode', () => {
        setClockKeyMode('keypad');
        const env = createFakeReceiverCastEnv();
        const { getByRole } = render(<ReceiverApp />);

        act(() => {
            env.emitSystem('ready');
            env.deliverMessage({ type: 'cast-hello' }, 'sender-1');
            env.deliverMessage({
                type: 'rpc-library-state',
                view: 'notebooks',
                entries: [
                    {
                        notebookId: 'girls',
                        title: 'The Girls Benchmarks',
                        href: '/notebook/girls',
                        itemCount: 2,
                    },
                ],
                activeNotebook: null,
            }, 'sender-1');
        });

        // Level 1 notebook: Enter (Android TV DPAD_CENTER) activates focused notebook
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        });
        expect(env.sent.some((s) => {
            const m = s.message as { type?: string; name?: string; data?: { action?: string; notebookId?: string } };
            return m.type === 'rpc-event' && m.name === 'library-browse' && m.data?.action === 'open-notebook' && m.data?.notebookId === 'girls';
        })).toBe(true);

        // Level 2 notebook: focus on-screen Back button and press NumpadEnter
        act(() => {
            env.deliverMessage({
                type: 'rpc-library-state',
                view: 'notebook',
                entries: [
                    { notebookId: 'girls', title: 'The Girls Benchmarks', href: '/notebook/girls', itemCount: 1 },
                ],
                activeNotebook: {
                    notebookId: 'girls',
                    title: 'The Girls Benchmarks',
                    href: '/notebook/girls',
                    sort: 'title-asc',
                    filter: {},
                    availableTags: [],
                    jumpBuckets: [],
                    totalCount: 1,
                    filteredCount: 1,
                    offset: 0,
                    limit: 24,
                    items: [{ noteId: 'fran', title: 'Fran', href: '/notebook/girls/fran', blockCount: 1, runnableCount: 1 }],
                },
            }, 'sender-1');
        });
        act(() => {
            getByRole('button', { name: /Library/i }).focus();
        });
        const beforeBackCount = env.sent.length;
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'NumpadEnter', location: 3, bubbles: true, cancelable: true }));
        });
        expect(env.sent.slice(beforeBackCount).some((s) => {
            const m = s.message as { type?: string; name?: string; data?: { action?: string } };
            return m.type === 'rpc-event' && m.name === 'library-browse' && m.data?.action === 'list-notebooks';
        })).toBe(true);

        // Level 3 preview: Enter activates focused block, and focusing Back activates library-browse back
        act(() => {
            env.deliverMessage({
                type: 'rpc-workbench-update',
                mode: 'preview',
                previewData: {
                    title: 'Fran',
                    blocks: [{ id: 'b1', title: '21-15-9', statementCount: 3 }],
                },
            }, 'sender-1');
        });
        const beforeBlockSelect = env.sent.length;
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        });
        expect(env.sent.slice(beforeBlockSelect).some((s) => {
            const m = s.message as { type?: string; name?: string; data?: { blockId?: string } };
            return m.type === 'rpc-event' && m.name === 'select-block' && m.data?.blockId === 'b1';
        })).toBe(true);

        act(() => {
            getByRole('button', { name: /The Girls Benchmarks/i }).focus();
        });
        const beforePreviewBack = env.sent.length;
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        });
        expect(env.sent.slice(beforePreviewBack).some((s) => {
            const m = s.message as { type?: string; name?: string; data?: { action?: string } };
            return m.type === 'rpc-event' && m.name === 'library-browse' && m.data?.action === 'back';
        })).toBe(true);

        // Stop confirm dialog: default focus is "Keep going" — Enter must emit stop-cancel, NEVER stop-confirm
        act(() => {
            env.deliverMessage({ type: 'rpc-workbench-update', mode: 'active' }, 'sender-1');
            env.deliverMessage({
                type: 'rpc-clock-snapshot',
                snapshot: {
                    runId: 'run-stop-1',
                    phase: 'live',
                    status: 'running',
                    canNext: true,
                    canStop: true,
                    stopRequested: true,
                    reps: [],
                    selectedOccurrenceId: null,
                    entry: null,
                    error: null,
                    saving: false,
                },
            }, 'sender-1');
        });
        const beforeStopEnter = env.sent.length;
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        });
        const stopCommands = env.sent
            .slice(beforeStopEnter)
            .map((s) => s.message as { type?: string; name?: string; data?: { command?: { kind?: string } } })
            .filter((m) => m.type === 'rpc-event' && m.name === 'clock-command')
            .map((m) => m.data?.command?.kind);
        expect(stopCommands).toContain('stop-cancel');
        expect(stopCommands).not.toContain('stop-confirm');

        env.cleanup();
    });

    it('routes Back/Escape to dismiss on Ready-to-Start and Review, and list-notebooks on 0-block preview', () => {
        const env = createFakeReceiverCastEnv();
        render(<ReceiverApp />);

        act(() => {
            env.emitSystem('ready');
            env.deliverMessage({ type: 'cast-hello' }, 'sender-1');
            env.deliverMessage({
                type: 'rpc-library-state',
                view: 'notebook',
                entries: [{ notebookId: 'girls', title: 'Girls', href: '/notebook/girls', itemCount: 1 }],
                activeNotebook: {
                    notebookId: 'girls',
                    title: 'Girls',
                    href: '/notebook/girls',
                    sort: 'title-asc',
                    filter: {},
                    availableTags: [],
                    jumpBuckets: [],
                    totalCount: 1,
                    filteredCount: 1,
                    offset: 0,
                    limit: 24,
                    items: [{ noteId: 'empty', title: 'Empty', href: '/notebook/girls/empty', blockCount: 0, runnableCount: 0 }],
                },
            }, 'sender-1');
            // 0-block preview keeps libraryVisible === true
            env.deliverMessage({
                type: 'rpc-workbench-update',
                mode: 'preview',
                previewData: { title: 'Empty', blocks: [] },
            }, 'sender-1');
        });

        const beforeZeroBlockBack = env.sent.length;
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', bubbles: true, cancelable: true }));
        });
        expect(env.sent.slice(beforeZeroBlockBack).some((s) => {
            const m = s.message as { type?: string; name?: string; data?: { action?: string } };
            return m.type === 'rpc-event' && m.name === 'library-browse' && m.data?.action === 'list-notebooks';
        })).toBe(true);

        // Ready-to-Start phase: Back must send dismiss (not stop-request)
        act(() => {
            env.deliverMessage({ type: 'rpc-workbench-update', mode: 'active' }, 'sender-1');
            env.deliverMessage({
                type: 'rpc-clock-snapshot',
                snapshot: {
                    runId: 'run-ready-back',
                    phase: 'ready',
                    status: 'idle',
                    canNext: true,
                    canStop: false,
                    stopRequested: false,
                    reps: [],
                    selectedOccurrenceId: null,
                    entry: null,
                    error: null,
                    saving: false,
                },
            }, 'sender-1');
        });
        const beforeReadyBack = env.sent.length;
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'GoBack', bubbles: true, cancelable: true }));
        });
        expect(env.sent.slice(beforeReadyBack).some((s) => {
            const m = s.message as { type?: string; name?: string; data?: { command?: { kind?: string } } };
            return m.type === 'rpc-event' && m.name === 'clock-command' && m.data?.command?.kind === 'dismiss';
        })).toBe(true);

        // Review phase: Back must send dismiss (not stop-request)
        act(() => {
            env.deliverMessage({
                type: 'rpc-workbench-update',
                mode: 'review',
                reviewData: { totalDurationMs: 60_000, completedSegments: 2, rows: [] },
            }, 'sender-1');
            env.deliverMessage({
                type: 'rpc-clock-snapshot',
                snapshot: {
                    runId: 'run-ready-back',
                    phase: 'review',
                    status: 'completed',
                    canNext: false,
                    canStop: false,
                    stopRequested: false,
                    reps: [],
                    selectedOccurrenceId: null,
                    entry: null,
                    error: null,
                    saving: false,
                },
            }, 'sender-1');
        });
        const beforeReviewBack = env.sent.length;
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        });
        expect(env.sent.slice(beforeReviewBack).some((s) => {
            const m = s.message as { type?: string; name?: string; data?: { command?: { kind?: string } } };
            return m.type === 'rpc-event' && m.name === 'clock-command' && m.data?.command?.kind === 'dismiss';
        })).toBe(true);

        env.cleanup();
    });

    it('syncs light/dark theme from sender rpc-receiver-settings and supports TV side menu Back-to-Library, Appearance toggle, and Exit & Disconnect', () => {
        vi.useFakeTimers();
        const env = createFakeReceiverCastEnv();
        const { getByRole, queryByRole } = render(<ReceiverApp />);

        act(() => {
            env.emitSystem('ready');
            env.deliverMessage({ type: 'cast-hello' }, 'sender-1');
            env.deliverMessage({
                type: 'rpc-library-state',
                view: 'notebooks',
                entries: [
                    { notebookId: 'girls', title: 'Benchmark Girls', href: '/notebook/girls', itemCount: 10 },
                ],
                activeNotebook: null,
            }, 'sender-1');
            env.deliverMessage({
                type: 'rpc-workbench-update',
                mode: 'preview',
                previewData: {
                    title: 'Fran',
                    blocks: [{ id: 'b1', title: '21-15-9', statementCount: 3 }],
                },
            }, 'sender-1');
        });

        // Default is dark; sender pushing light switches documentElement to light mode
        expect(document.documentElement.classList.contains('dark')).toBe(true);
        act(() => {
            env.deliverMessage({ type: 'rpc-receiver-settings', theme: 'light' }, 'sender-1');
        });
        expect(document.documentElement.classList.contains('light')).toBe(true);
        expect(document.documentElement.classList.contains('dark')).toBe(false);

        // Open TV Side Menu via keyboard `m` shortcut -> focuses Back to Library
        act(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true, cancelable: true }));
        });
        expect(getByRole('dialog', { name: 'TV settings menu' })).toBeTruthy();

        // Toggle Appearance inside TV Side Menu -> switches back to dark
        act(() => {
            getByRole('button', { name: /Appearance/i }).click();
        });
        expect(document.documentElement.classList.contains('dark')).toBe(true);
        expect(document.documentElement.classList.contains('light')).toBe(false);

        // Escape / Back closes the side menu without touching underlying preview
        act(() => {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        });
        expect(queryByRole('dialog', { name: 'TV settings menu' })).toBeNull();

        // Re-open menu via Menu button and activate Back to Library -> sends list-notebooks & exits preview
        act(() => {
            getByRole('button', { name: 'TV settings menu' }).click();
        });
        const beforeHome = env.sent.length;
        act(() => {
            getByRole('button', { name: /Back to Library/i }).click();
        });
        expect(queryByRole('dialog', { name: 'TV settings menu' })).toBeNull();
        expect(env.sent.slice(beforeHome).some((s) => {
            const m = s.message as { type?: string; name?: string; data?: { action?: string } };
            return m.type === 'rpc-event' && m.name === 'library-browse' && m.data?.action === 'list-notebooks';
        })).toBe(true);

        // Open menu and activate Exit & Disconnect -> notifies sender and stops receiver context
        act(() => {
            getByRole('button', { name: 'TV settings menu' }).click();
        });
        const beforeDisconnect = env.sent.length;
        act(() => {
            getByRole('button', { name: /Exit & Disconnect/i }).click();
        });
        expect(env.sent.slice(beforeDisconnect).some((s) => {
            const m = s.message as { type?: string; name?: string; data?: { reason?: string } };
            return m.type === 'rpc-event' && m.name === 'receiver-disconnect' && m.data?.reason === 'user-exit';
        })).toBe(true);
        act(() => {
            vi.advanceTimersByTime(200);
        });
        expect(env.stopCalls.length).toBeGreaterThanOrEqual(1);

        env.cleanup();
    });

    it('WW-361: resets stale preview workbenchState when a new senderId handshakes with cast-hello so library renders before preview', () => {
        const env = createFakeReceiverCastEnv();
        const { getAllByText, getByText, queryByText } = render(<ReceiverApp />);

        // Sender 1 opens Fran preview and drops without SENDER_DISCONNECTED
        act(() => {
            env.emitSystem('ready');
            env.deliverMessage({ type: 'cast-hello' }, 'sender-1');
            env.deliverMessage({
                type: 'rpc-workbench-update',
                mode: 'preview',
                previewData: {
                    title: 'Fran',
                    blocks: [{ id: 'b1', title: 'Fran Main WOD', statementCount: 3 }],
                },
            }, 'sender-1');
        });
        expect(getByText('Fran Main WOD')).toBeTruthy();

        // Sender 2 connects with cast-hello and pushes library state
        act(() => {
            env.deliverMessage({ type: 'cast-hello' }, 'sender-2');
            env.deliverMessage({
                type: 'rpc-library-state',
                view: 'notebooks',
                entries: [
                    { notebookId: 'girls', title: 'Benchmark Girls', href: '/notebook/girls', itemCount: 10 },
                ],
                activeNotebook: null,
            }, 'sender-2');
        });

        // Receiver must display Library (not stale Fran preview from sender-1)
        expect(getAllByText('Benchmark Girls').length).toBeGreaterThan(0);
        expect(queryByText('Fran Main WOD')).toBeNull();

        // Now sender-2 pushes preview -> receiver transitions cleanly to Preview
        act(() => {
            env.deliverMessage({
                type: 'rpc-workbench-update',
                mode: 'preview',
                previewData: {
                    title: 'Fran',
                    blocks: [{ id: 'b1', title: 'Fran Main WOD', statementCount: 3 }],
                },
            }, 'sender-2');
        });
        expect(getByText('Fran Main WOD')).toBeTruthy();

        env.cleanup();
    });
});
