import { describe, it, expect, vi, afterEach } from 'vitest';
import { CAST_NAMESPACE } from '@/types/cast/messages';
import type {
    CastMessageListener,
    CastReceiverContextLike,
    CastReceiverEventListener,
    CastReceiverMessageListener,
    SenderCastSessionLike,
} from '@/types/cast/sdk';
import {
    CastNamespaceRpcTransport,
    type CastChunkEnvelope,
    DEFAULT_CAST_CHUNK_BYTES,
} from '../CastNamespaceRpcTransport';
import type { RpcMessage } from '../RpcMessages';

// ── In-memory Cast namespace harness ─────────────────────────────────────────

interface FakeCastBus {
    senderSession: SenderCastSessionLike;
    receiverContext: CastReceiverContextLike;
    senderSent: Array<{ namespace: string; message: unknown }>;
    receiverSent: Array<{ namespace: string; senderId: string | undefined; message: unknown }>;
    emitReceiverSystemEvent: (type: string, event?: { senderId?: string }) => void;
    deliverToSender: (raw: unknown) => void;
    deliverToReceiver: (raw: unknown, senderId?: string) => void;
    senderListenerCount: () => number;
    receiverMessageListenerCount: () => number;
    receiverEventListenerCount: (type: string) => number;
}

function createFakeCastBus(options: { autoDeliver?: boolean; senderId?: string } = {}): FakeCastBus {
    const autoDeliver = options.autoDeliver ?? true;
    const defaultSenderId = options.senderId ?? 'sender-1';

    const senderListeners = new Set<CastMessageListener>();
    const receiverMsgListeners = new Set<CastReceiverMessageListener>();
    const receiverSysListeners = new Map<string, Set<CastReceiverEventListener>>();

    const senderSent: Array<{ namespace: string; message: unknown }> = [];
    const receiverSent: Array<{ namespace: string; senderId: string | undefined; message: unknown }> = [];

    const deliverToSender = (raw: unknown) => {
        const wire = typeof raw === 'string' ? raw : JSON.stringify(raw);
        for (const listener of [...senderListeners]) {
            listener(CAST_NAMESPACE, wire);
        }
    };

    const deliverToReceiver = (raw: unknown, senderId = defaultSenderId) => {
        const wire = typeof raw === 'string' ? raw : JSON.parse(JSON.stringify(raw));
        for (const listener of [...receiverMsgListeners]) {
            listener({ senderId, data: wire });
        }
    };

    const senderSession: SenderCastSessionLike = {
        addMessageListener: (_ns, listener) => {
            senderListeners.add(listener);
        },
        removeMessageListener: (_ns, listener) => {
            senderListeners.delete(listener);
        },
        sendMessage: async (namespace, message) => {
            senderSent.push({ namespace, message });
            if (autoDeliver) {
                deliverToReceiver(message, defaultSenderId);
            }
        },
    };

    const receiverContext: CastReceiverContextLike = {
        addEventListener: (type, handler) => {
            const types = Array.isArray(type) ? type : [type];
            for (const t of types) {
                if (!receiverSysListeners.has(t)) receiverSysListeners.set(t, new Set());
                receiverSysListeners.get(t)!.add(handler);
            }
        },
        removeEventListener: (type, handler) => {
            const types = Array.isArray(type) ? type : [type];
            for (const t of types) {
                receiverSysListeners.get(t)?.delete(handler);
            }
        },
        addCustomMessageListener: (_ns, listener) => {
            receiverMsgListeners.add(listener);
        },
        removeCustomMessageListener: (_ns, listener) => {
            receiverMsgListeners.delete(listener);
        },
        sendCustomMessage: (namespace, senderId, message) => {
            receiverSent.push({ namespace, senderId, message });
            if (autoDeliver) {
                deliverToSender(message);
            }
        },
    };

    return {
        senderSession,
        receiverContext,
        senderSent,
        receiverSent,
        emitReceiverSystemEvent: (type, event = {}) => {
            for (const handler of [...(receiverSysListeners.get(type) ?? [])]) {
                handler({ type, ...event });
            }
        },
        deliverToSender,
        deliverToReceiver,
        senderListenerCount: () => senderListeners.size,
        receiverMessageListenerCount: () => receiverMsgListeners.size,
        receiverEventListenerCount: (type) => receiverSysListeners.get(type)?.size ?? 0,
    };
}

describe('CastNamespaceRpcTransport', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('declares needsClockSync = true', () => {
        const bus = createFakeCastBus();
        const sender = new CastNamespaceRpcTransport('sender', bus.senderSession);
        const receiver = new CastNamespaceRpcTransport('receiver', bus.receiverContext);
        expect(sender.needsClockSync).toBe(true);
        expect(receiver.needsClockSync).toBe(true);
        sender.dispose();
        receiver.dispose();
    });

    it('completes cast-hello / cast-ready handshake and exchanges bidirectional RPC messages', async () => {
        const bus = createFakeCastBus();
        const receiver = new CastNamespaceRpcTransport('receiver', bus.receiverContext);
        const sender = new CastNamespaceRpcTransport('sender', bus.senderSession);

        const receiverMessages: RpcMessage[] = [];
        const senderMessages: RpcMessage[] = [];
        let receiverConnectedCount = 0;
        let senderConnectedCount = 0;

        receiver.onConnected(() => {
            receiverConnectedCount += 1;
        });
        sender.onConnected(() => {
            senderConnectedCount += 1;
        });
        receiver.onMessage((msg) => receiverMessages.push(msg));
        sender.onMessage((msg) => senderMessages.push(msg));

        await sender.connect();

        expect(sender.connected).toBe(true);
        expect(receiver.connected).toBe(true);
        expect(senderConnectedCount).toBe(1);
        expect(receiverConnectedCount).toBe(1);
        // Handshake control frames must not leak into RPC onMessage handlers.
        expect(receiverMessages).toHaveLength(0);
        expect(senderMessages).toHaveLength(0);

        const hb: RpcMessage = { type: 'rpc-heartbeat', timestamp: 12345 };
        sender.send(hb);
        expect(receiverMessages).toEqual([hb]);

        const evt: RpcMessage = { type: 'rpc-event', name: 'next', timestamp: 67890 };
        receiver.send(evt);
        expect(senderMessages).toEqual([evt]);
        expect(bus.receiverSent.at(-1)?.senderId).toBe('sender-1');

        sender.dispose();
        receiver.dispose();
    });

    it('broadcasts cast-ready with undefined senderId when CAF READY fires', () => {
        const bus = createFakeCastBus({ autoDeliver: false });
        const receiver = new CastNamespaceRpcTransport('receiver', bus.receiverContext);

        bus.emitReceiverSystemEvent('ready');

        expect(bus.receiverSent).toEqual([
            {
                namespace: CAST_NAMESPACE,
                senderId: undefined,
                message: { type: 'cast-ready' },
            },
        ]);

        receiver.dispose();
    });

    it('retries cast-hello every 500ms until receiver responds with cast-ready', async () => {
        vi.useFakeTimers();
        const bus = createFakeCastBus({ autoDeliver: false });
        const sender = new CastNamespaceRpcTransport('sender', bus.senderSession, {
            helloRetryIntervalMs: 500,
            connectTimeoutMs: 20_000,
        });

        const connectPromise = sender.connect();
        expect(bus.senderSent.filter((m) => (m.message as { type?: string }).type === 'cast-hello')).toHaveLength(1);

        vi.advanceTimersByTime(500);
        expect(bus.senderSent.filter((m) => (m.message as { type?: string }).type === 'cast-hello')).toHaveLength(2);

        vi.advanceTimersByTime(500);
        expect(bus.senderSent.filter((m) => (m.message as { type?: string }).type === 'cast-hello')).toHaveLength(3);

        // Receiver comes online and sends cast-ready
        bus.deliverToSender({ type: 'cast-ready' });
        await connectPromise;
        expect(sender.connected).toBe(true);

        // No further cast-hello retries after connected
        vi.advanceTimersByTime(5_000);
        expect(bus.senderSent.filter((m) => (m.message as { type?: string }).type === 'cast-hello')).toHaveLength(3);

        sender.dispose();
    });

    it('times out connect() after connectTimeoutMs when no cast-ready arrives', async () => {
        vi.useFakeTimers();
        const bus = createFakeCastBus({ autoDeliver: false });
        const sender = new CastNamespaceRpcTransport('sender', bus.senderSession, {
            helloRetryIntervalMs: 500,
            connectTimeoutMs: 20_000,
        });

        const connectPromise = sender.connect();
        vi.advanceTimersByTime(20_000);

        await expect(connectPromise).rejects.toThrow(/timed out after 20000ms/i);
        expect(sender.connected).toBe(false);

        sender.dispose();
    });

    it('never tears down an existing connection on duplicate cast-hello', async () => {
        const bus = createFakeCastBus();
        const receiver = new CastNamespaceRpcTransport('receiver', bus.receiverContext);
        const sender = new CastNamespaceRpcTransport('sender', bus.senderSession);

        let receiverDisconnects = 0;
        let receiverConnects = 0;
        receiver.onDisconnected(() => {
            receiverDisconnects += 1;
        });
        receiver.onConnected(() => {
            receiverConnects += 1;
        });

        await sender.connect();
        expect(receiverConnects).toBe(1);

        // Simulate duplicate cast-hello from same or reconnected sender
        bus.deliverToReceiver({ type: 'cast-hello' }, 'sender-1');
        bus.deliverToReceiver({ type: 'cast-hello' }, 'sender-2');

        expect(receiver.connected).toBe(true);
        expect(receiverDisconnects).toBe(0);
        expect(receiverConnects).toBe(1);
        // Receiver replied cast-ready to sender-2 and updated activeSenderId
        expect(bus.receiverSent.at(-1)).toEqual({
            namespace: CAST_NAMESPACE,
            senderId: 'sender-2',
            message: { type: 'cast-ready' },
        });

        sender.dispose();
        receiver.dispose();
    });

    it('automatically chunks payloads larger than 32_000 bytes and reassembles them losslessly', async () => {
        const bus = createFakeCastBus();
        const receiver = new CastNamespaceRpcTransport('receiver', bus.receiverContext);
        const sender = new CastNamespaceRpcTransport('sender', bus.senderSession);
        await sender.connect();

        const received: RpcMessage[] = [];
        receiver.onMessage((msg) => received.push(msg));

        // Build a > 100 KB payload including quotes and multi-byte UTF-8 characters
        const largePreview = '🏋️ "21-15-9 Thrusters & Pull-ups" — '.repeat(3500);
        const bigMessage: RpcMessage = {
            type: 'rpc-workbench-update',
            mode: 'preview',
            previewData: {
                title: 'Heavy Fran',
                blocks: [
                    {
                        id: 'b1',
                        title: 'Block 1',
                        statementCount: 42,
                        contentPreview: largePreview,
                    },
                ],
            },
        };

        const beforeCount = bus.senderSent.length;
        sender.send(bigMessage);
        // Sequential chunk sends chain on sendMessage() promises; flush microtasks
        await vi.waitFor(() => {
            expect(received).toEqual([bigMessage]);
        });
        const wireFrames = bus.senderSent.slice(beforeCount).map((entry) => entry.message);

        // Must have been split into multiple chunk envelopes, each safely under 32 KB
        expect(wireFrames.length).toBeGreaterThan(2);
        for (const frame of wireFrames) {
            const env = frame as CastChunkEnvelope;
            expect(env.__castChunk).toBe(true);
            expect(env.total).toBe(wireFrames.length);
            expect(new TextEncoder().encode(JSON.stringify(env)).byteLength).toBeLessThanOrEqual(
                DEFAULT_CAST_CHUNK_BYTES,
            );
        }

        // Receiver reassembled the exact original message
        expect(received).toEqual([bigMessage]);

        sender.dispose();
        receiver.dispose();
    });

    it('chains multi-chunk frames and trailing messages sequentially so Cast V2 bursts do not overlap', async () => {
        const bus = createFakeCastBus({ autoDeliver: true });
        const resolvers: Array<() => void> = [];
        const origSend = bus.senderSession.sendMessage;
        let inflight = 0;
        let maxInflight = 0;
        bus.senderSession.sendMessage = (ns, msg) => {
            inflight += 1;
            maxInflight = Math.max(maxInflight, inflight);
            return new Promise<void>((resolve) => {
                resolvers.push(async () => {
                    await origSend(ns, msg);
                    inflight -= 1;
                    resolve();
                });
            });
        };

        const receiver = new CastNamespaceRpcTransport('receiver', bus.receiverContext);
        const sender = new CastNamespaceRpcTransport('sender', bus.senderSession);
        const connectPromise = sender.connect();
        // Flush cast-hello
        while (resolvers.length > 0) await resolvers.shift()!();
        await connectPromise;

        const received: RpcMessage[] = [];
        receiver.onMessage((msg) => received.push(msg));

        const bigMessage: RpcMessage = {
            type: 'rpc-workbench-update',
            mode: 'preview',
            previewData: {
                title: 'Burst Test',
                blocks: [{ id: 'b1', title: 'B1', statementCount: 1, contentPreview: 'x'.repeat(40_000) }],
            },
        };
        const trailingMessage: RpcMessage = { type: 'rpc-audio', name: 'go' };

        sender.send(bigMessage);
        sender.send(trailingMessage);

        // Only the first chunk should be in flight before any send resolves
        expect(resolvers.length).toBe(1);

        while (resolvers.length > 0) {
            await resolvers.shift()!();
            await new Promise((r) => setTimeout(r, 0));
        }

        expect(maxInflight).toBe(1);
        expect(received).toEqual([bigMessage, trailingMessage]);

        sender.dispose();
        receiver.dispose();
    });

    it('reassembles out-of-order chunks and evicts stale partial chunks after timeout', async () => {
        let now = 1_000;
        const bus = createFakeCastBus({ autoDeliver: false });
        const receiver = new CastNamespaceRpcTransport('receiver', bus.receiverContext, {
            staleChunkTimeoutMs: 5_000,
            nowMs: () => now,
        });

        const received: RpcMessage[] = [];
        receiver.onMessage((msg) => received.push(msg));

        // Deliver chunk 0 of a stale incomplete message
        bus.deliverToReceiver({
            __castChunk: true,
            id: 'stale-msg',
            index: 0,
            total: 2,
            data: '{"type":"rpc-audio",',
        });

        // Advance time past staleChunkTimeoutMs and deliver chunk 1 — must NOT complete because chunk 0 was evicted
        now += 6_000;
        bus.deliverToReceiver({
            __castChunk: true,
            id: 'stale-msg',
            index: 1,
            total: 2,
            data: '"name":"beep"}',
        });
        expect(received).toHaveLength(0);

        // Fresh out-of-order message succeeds cleanly
        bus.deliverToReceiver({
            __castChunk: true,
            id: 'fresh-msg',
            index: 1,
            total: 2,
            data: '"name":"chime","volume":0.8}',
        });
        bus.deliverToReceiver({
            __castChunk: true,
            id: 'fresh-msg',
            index: 0,
            total: 2,
            data: '{"type":"rpc-audio",',
        });

        expect(received).toEqual([{ type: 'rpc-audio', name: 'chime', volume: 0.8 }]);

        receiver.dispose();
    });

    it('safely ignores legacy ping, webrtc-*, malformed JSON, and non-RPC payloads', async () => {
        const bus = createFakeCastBus();
        const receiver = new CastNamespaceRpcTransport('receiver', bus.receiverContext);
        const sender = new CastNamespaceRpcTransport('sender', bus.senderSession);
        await sender.connect();

        const receivedOnReceiver: RpcMessage[] = [];
        const receivedOnSender: RpcMessage[] = [];
        receiver.onMessage((m) => receivedOnReceiver.push(m));
        sender.onMessage((m) => receivedOnSender.push(m));

        const legacyPayloads: unknown[] = [
            { type: 'ping', timestamp: 123 },
            { type: 'webrtc-offer', sdp: 'v=0...' },
            { type: 'webrtc-answer', sdp: 'v=0...' },
            { type: 'webrtc-ice', candidate: { candidate: 'abc' } },
            { type: 'unknown-legacy-event', foo: 'bar' },
            'not-valid-json{{{',
            null,
            42,
        ];

        for (const payload of legacyPayloads) {
            expect(() => bus.deliverToReceiver(payload)).not.toThrow();
            expect(() => bus.deliverToSender(payload)).not.toThrow();
        }

        expect(receivedOnReceiver).toHaveLength(0);
        expect(receivedOnSender).toHaveLength(0);

        // Valid RPC message still passes through afterwards
        sender.send({ type: 'rpc-audio', name: 'beep' });
        expect(receivedOnReceiver).toEqual([{ type: 'rpc-audio', name: 'beep' }]);

        sender.dispose();
        receiver.dispose();
    });

    it('removes CAF listeners on dispose() and never double-fires onDisconnected', async () => {
        const bus = createFakeCastBus();
        const receiver = new CastNamespaceRpcTransport('receiver', bus.receiverContext);
        const sender = new CastNamespaceRpcTransport('sender', bus.senderSession);

        expect(bus.senderListenerCount()).toBe(1);
        expect(bus.receiverMessageListenerCount()).toBe(1);
        expect(bus.receiverEventListenerCount('ready')).toBe(1);

        await sender.connect();

        let senderDisconnects = 0;
        let receiverDisconnects = 0;
        sender.onDisconnected(() => {
            senderDisconnects += 1;
            // Re-entrant dispose inside onDisconnected must be a no-op
            sender.dispose();
        });
        receiver.onDisconnected(() => {
            receiverDisconnects += 1;
        });

        sender.dispose();
        sender.dispose();
        expect(senderDisconnects).toBe(1);
        expect(bus.senderListenerCount()).toBe(0);

        // Receiver handleSenderDisconnected followed by dispose() must not double-fire
        receiver.handleSenderDisconnected('sender-1');
        expect(receiverDisconnects).toBe(1);
        expect(receiver.connected).toBe(false);

        receiver.dispose();
        receiver.dispose();
        expect(receiverDisconnects).toBe(1);
        expect(bus.receiverMessageListenerCount()).toBe(0);
        expect(bus.receiverEventListenerCount('ready')).toBe(0);
    });

    it('drops oversized messages on send when chunk count exceeds MAX_CHUNKS_PER_MESSAGE', async () => {
        const bus = createFakeCastBus();
        const receiver = new CastNamespaceRpcTransport('receiver', bus.receiverContext, {
            chunkSizeBytes: 120,
        });
        const sender = new CastNamespaceRpcTransport('sender', bus.senderSession, {
            chunkSizeBytes: 120,
        });
        await sender.connect();

        const received: RpcMessage[] = [];
        receiver.onMessage((m) => received.push(m));
        const sentBefore = bus.senderSent.length;

        // With chunkSizeBytes=120 (~39 bytes of data per chunk), 60 KB exceeds 1024 chunks.
        sender.send({
            type: 'rpc-workbench-update',
            mode: 'preview',
            previewData: {
                title: 'Oversized',
                blocks: [{ id: 'b1', title: 'X'.repeat(60_000), statementCount: 1, contentPreview: '' }],
            },
        });

        expect(bus.senderSent.length).toBe(sentBefore);
        expect(received).toHaveLength(0);

        sender.dispose();
        receiver.dispose();
    });
});
