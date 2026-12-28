/**
 * CastNamespaceRpcTransport — Typed bidirectional RPC transport directly over
 * the Google Cast SDK custom message namespace (`urn:x-cast:com.wodwiki`).
 *
 * Replaces the WebRTC-over-Cast DataChannel layer:
 * - Zero ICE/STUN/TURN/mDNS negotiation (works across Android mobile Chrome,
 *   guest VLANs, and strict NATs wherever Cast itself connects).
 * - Simple `cast-hello` / `cast-ready` handshake with short sender retry and
 *   zero connection teardown on duplicate `cast-hello`.
 * - Automatic UTF-8-aware JSON chunking/reassembly when serialized messages
 *   exceed 32 KB (keeping safely below Cast's 64 KB hard message limit with
 *   headroom for JSON escaping and Cast V2 framing), with sequential sender
 *   send chaining and stale partial-chunk eviction.
 * - Safely ignores legacy/non-RPC payloads (`ping`, `webrtc-*`).
 */

import { CAST_NAMESPACE } from '@/types/cast/messages';
import type {
    CastCustomMessageEvent,
    CastMessageListener,
    CastReceiverContextLike,
    CastReceiverEventListener,
    CastReceiverMessageListener,
    SenderCastSessionLike,
} from '@/types/cast/sdk';
import type { IRpcTransport, RpcUnsubscribe } from './IRpcTransport';
import type { RpcMessage } from './RpcMessages';
import { rpcError, rpcLog, rpcWarn } from './rpcLogger';

/** Default serialized payload threshold (bytes) above which messages are chunked. */
export const DEFAULT_CAST_CHUNK_BYTES = 32_000;

/** Default sender handshake timeout (ms) waiting for `cast-ready`. */
export const DEFAULT_CONNECT_TIMEOUT_MS = 20_000;

/** Default sender retry interval (ms) for sending `cast-hello` until `cast-ready`. */
export const DEFAULT_HELLO_RETRY_INTERVAL_MS = 500;

/** Default age (ms) after which incomplete incoming chunk assemblies are evicted. */
export const DEFAULT_STALE_CHUNK_TIMEOUT_MS = 30_000;

export const MAX_CHUNKS_PER_MESSAGE = 1024;
const MAX_INFLIGHT_CHUNK_BUFFERS = 32;

/** Wire envelope used when a serialized `RpcMessage` exceeds `chunkSizeBytes`. */
export interface CastChunkEnvelope {
    __castChunk: true;
    id: string;
    index: number;
    total: number;
    data: string;
}

export interface CastNamespaceRpcTransportOptions {
    /** Custom Cast namespace; defaults to `CAST_NAMESPACE` (`urn:x-cast:com.wodwiki`). */
    namespace?: string;
    /** Handshake timeout for sender `connect()` in ms. Default: `20_000`. */
    connectTimeoutMs?: number;
    /** Retry interval for sender `cast-hello` messages in ms. Default: `500`. */
    helloRetryIntervalMs?: number;
    /** Max serialized byte length before splitting into chunks. Default: `32_000`. */
    chunkSizeBytes?: number;
    /** Max age (ms) for incomplete chunk assemblies before eviction. Default: `30_000`. */
    staleChunkTimeoutMs?: number;
    /** CAF system event name for receiver readiness. Default: `'ready'`. */
    readyEventType?: string;
    /** Clock source (ms) for chunk eviction timestamps. Default: `Date.now`. */
    nowMs?: () => number;
}

interface ChunkBuffer {
    readonly parts: Array<string | undefined>;
    readonly total: number;
    receivedCount: number;
    updatedAt: number;
}

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function utf8ByteLength(value: string): number {
    if (textEncoder) {
        return textEncoder.encode(value).byteLength;
    }
    let bytes = 0;
    for (let i = 0; i < value.length; i++) {
        const code = value.charCodeAt(i);
        if (code < 0x80) bytes += 1;
        else if (code < 0x800) bytes += 2;
        else if (code >= 0xd800 && code <= 0xdbff) {
            bytes += 4;
            i += 1;
        } else bytes += 3;
    }
    return bytes;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCastChunkEnvelope(value: Record<string, unknown>): value is Record<string, unknown> & CastChunkEnvelope {
    return (
        value.__castChunk === true &&
        typeof value.id === 'string' &&
        value.id.length > 0 &&
        typeof value.index === 'number' &&
        Number.isInteger(value.index) &&
        typeof value.total === 'number' &&
        Number.isInteger(value.total) &&
        value.total > 0 &&
        value.total <= MAX_CHUNKS_PER_MESSAGE &&
        value.index >= 0 &&
        value.index < value.total &&
        typeof value.data === 'string'
    );
}

function isRpcWireMessage(value: Record<string, unknown>): value is Record<string, unknown> & RpcMessage {
    return typeof value.type === 'string' && value.type.startsWith('rpc-');
}

export class CastNamespaceRpcTransport implements IRpcTransport {
    readonly needsClockSync = true;

    private readonly role: 'sender' | 'receiver';
    private readonly senderSession: SenderCastSessionLike | null;
    private readonly receiverContext: CastReceiverContextLike | null;
    private readonly namespace: string;
    private readonly connectTimeoutMs: number;
    private readonly helloRetryIntervalMs: number;
    private readonly chunkSizeBytes: number;
    private readonly staleChunkTimeoutMs: number;
    private readonly readyEventType: string;
    private readonly nowMs: () => number;

    private _connected = false;
    private disposed = false;
    private activeSenderId: string | null = null;
    private chunkSeq = 0;

    private readonly messageHandlers = new Set<(message: RpcMessage) => void>();
    private readonly connectedHandlers = new Set<() => void>();
    private readonly disconnectedHandlers = new Set<() => void>();
    private readonly senderTakeoverHandlers = new Set<(senderId: string) => void>();
    private readonly chunkBuffers = new Map<string, ChunkBuffer>();

    private boundSenderListener: CastMessageListener | null = null;
    private boundReceiverListener: CastReceiverMessageListener | null = null;
    private boundReadyListener: CastReceiverEventListener | null = null;

    private connectPromise: Promise<void> | null = null;
    private resolveConnect: (() => void) | null = null;
    private rejectConnect: ((err: Error) => void) | null = null;
    private helloRetryTimer: ReturnType<typeof setInterval> | null = null;
    private connectTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
    private senderSendInflight: Promise<void> | null = null;

    constructor(
        role: 'sender',
        session: SenderCastSessionLike,
        options?: CastNamespaceRpcTransportOptions,
    );
    constructor(
        role: 'receiver',
        context: CastReceiverContextLike,
        options?: CastNamespaceRpcTransportOptions,
    );
    constructor(
        role: 'sender' | 'receiver',
        peer: SenderCastSessionLike | CastReceiverContextLike,
        options: CastNamespaceRpcTransportOptions = {},
    ) {
        this.role = role;
        this.namespace = options.namespace ?? CAST_NAMESPACE;
        this.connectTimeoutMs = options.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
        this.helloRetryIntervalMs = options.helloRetryIntervalMs ?? DEFAULT_HELLO_RETRY_INTERVAL_MS;
        this.chunkSizeBytes = options.chunkSizeBytes ?? DEFAULT_CAST_CHUNK_BYTES;
        this.staleChunkTimeoutMs = options.staleChunkTimeoutMs ?? DEFAULT_STALE_CHUNK_TIMEOUT_MS;
        this.readyEventType = options.readyEventType ?? 'ready';
        this.nowMs = options.nowMs ?? (() => Date.now());

        if (role === 'sender') {
            this.senderSession = peer as SenderCastSessionLike;
            this.receiverContext = null;
            this.attachSenderListener();
        } else {
            this.senderSession = null;
            this.receiverContext = peer as CastReceiverContextLike;
            this.attachReceiverListeners();
        }
    }

    get connected(): boolean {
        return this._connected && !this.disposed;
    }

    // ── Event subscriptions ──────────────────────────────────────────────────

    onMessage(handler: (message: RpcMessage) => void): RpcUnsubscribe {
        if (this.disposed) return () => {};
        this.messageHandlers.add(handler);
        return () => this.messageHandlers.delete(handler);
    }

    onConnected(handler: () => void): RpcUnsubscribe {
        if (this.disposed) return () => {};
        this.connectedHandlers.add(handler);
        return () => this.connectedHandlers.delete(handler);
    }

    onDisconnected(handler: () => void): RpcUnsubscribe {
        if (this.disposed) return () => {};
        this.disconnectedHandlers.add(handler);
        return () => this.disconnectedHandlers.delete(handler);
    }

    /** Receiver-only: fires when a different senderId sends cast-hello over an already-connected transport. */
    onSenderTakeover(handler: (senderId: string) => void): RpcUnsubscribe {
        if (this.disposed) return () => {};
        this.senderTakeoverHandlers.add(handler);
        return () => this.senderTakeoverHandlers.delete(handler);
    }

    // ── Connection lifecycle ─────────────────────────────────────────────────

    connect(): Promise<void> {
        if (this.disposed) {
            return Promise.reject(new Error('CastNamespaceRpcTransport: transport is disposed'));
        }
        if (this._connected) {
            return Promise.resolve();
        }
        if (this.connectPromise) {
            return this.connectPromise;
        }

        this.connectPromise = new Promise<void>((resolve, reject) => {
            this.resolveConnect = resolve;
            this.rejectConnect = reject;

            if (this.role === 'sender') {
                this.startSenderHandshake();
            }
        });

        return this.connectPromise;
    }

    /**
     * Receiver-only: announce `{ type: 'cast-ready' }` to a specific sender or
     * broadcast to all connected senders when `senderId` is `undefined`.
     */
    broadcastReady(senderId?: string): void {
        if (this.disposed || this.role !== 'receiver') return;
        this.sendRaw({ type: 'cast-ready' }, senderId);
    }

    /**
     * Receiver-only: handle CAF `SENDER_DISCONNECTED`. Transitions the transport
     * to disconnected (emitting `onDisconnected` once) while keeping CAF
     * message listeners attached so a subsequent sender can connect.
     */
    handleSenderDisconnected(senderId?: string): void {
        if (this.disposed || this.role !== 'receiver') return;
        if (senderId && this.activeSenderId && senderId !== this.activeSenderId) {
            return;
        }
        this.activeSenderId = null;
        this.chunkBuffers.clear();
        if (!this._connected) return;
        this._connected = false;
        for (const handler of [...this.disconnectedHandlers]) {
            handler();
        }
    }

    /**
     * Receiver-only: quietly reset the connected flag and per-sender state
     * without removing CAF listeners or emitting `onDisconnected` (used when
     * `rpc-dispose` already tore down the session).
     */
    resetConnection(): void {
        if (this.disposed || this.role !== 'receiver') return;
        this._connected = false;
        this.activeSenderId = null;
        this.chunkBuffers.clear();
    }

    // ── Sending (with automatic chunking) ────────────────────────────────────

    send(message: RpcMessage): void {
        if (this.disposed || !this._connected) {
            rpcWarn(`CastNamespaceRpcTransport:${this.role}`, 'Transport not connected — dropping message', message.type);
            return;
        }

        const serialized = JSON.stringify(message);
        if (utf8ByteLength(serialized) <= this.chunkSizeBytes) {
            this.sendRaw(message, this.role === 'receiver' ? (this.activeSenderId ?? undefined) : undefined);
            return;
        }

        const chunks = this.chunkSerializedJson(serialized);
        if (chunks.length > MAX_CHUNKS_PER_MESSAGE) {
            rpcError(
                `CastNamespaceRpcTransport:${this.role}`,
                `Dropping oversized message ${message.type}: ${chunks.length} chunks exceeds max ${MAX_CHUNKS_PER_MESSAGE}`,
            );
            return;
        }
        const targetSenderId = this.role === 'receiver' ? (this.activeSenderId ?? undefined) : undefined;
        for (const chunk of chunks) {
            this.sendRaw(chunk, targetSenderId, true);
        }
    }

    // ── Teardown ─────────────────────────────────────────────────────────────

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;

        this.stopHandshakeTimers();
        const rejectPending = this.rejectConnect;
        this.clearPendingConnect();

        if (this.senderSession && this.boundSenderListener) {
            try {
                this.senderSession.removeMessageListener(this.namespace, this.boundSenderListener);
            } catch {
                // Session may already be torn down
            }
            this.boundSenderListener = null;
        }

        if (this.receiverContext) {
            if (
                this.boundReceiverListener &&
                typeof this.receiverContext.removeCustomMessageListener === 'function'
            ) {
                try {
                    this.receiverContext.removeCustomMessageListener(
                        this.namespace,
                        this.boundReceiverListener,
                    );
                } catch {
                    // Ignore CAF teardown errors
                }
            }
            this.boundReceiverListener = null;

            if (
                this.boundReadyListener &&
                typeof this.receiverContext.removeEventListener === 'function'
            ) {
                try {
                    this.receiverContext.removeEventListener(
                        this.readyEventType,
                        this.boundReadyListener,
                    );
                } catch {
                    // Ignore CAF teardown errors
                }
            }
            this.boundReadyListener = null;
        }

        this.chunkBuffers.clear();
        this.activeSenderId = null;
        this.senderSendInflight = null;

        // Snapshot and clear handlers BEFORE notifying so re-entrant dispose()
        // calls inside onDisconnected handlers are guaranteed no-ops.
        const wasConnected = this._connected;
        this._connected = false;
        const disconnectedSnapshot = [...this.disconnectedHandlers];

        this.messageHandlers.clear();
        this.connectedHandlers.clear();
        this.disconnectedHandlers.clear();

        if (rejectPending) {
            rejectPending(new Error('CastNamespaceRpcTransport: disposed before connect completed'));
        }

        if (wasConnected) {
            for (const handler of disconnectedSnapshot) {
                handler();
            }
        }
    }

    // ── Internals ────────────────────────────────────────────────────────────

    private attachSenderListener(): void {
        if (!this.senderSession) return;
        this.boundSenderListener = (_namespace: string, rawMessage: string) => {
            this.handleIncomingRaw(rawMessage, undefined);
        };
        this.senderSession.addMessageListener(this.namespace, this.boundSenderListener);
    }

    private attachReceiverListeners(): void {
        if (!this.receiverContext) return;

        this.boundReceiverListener = (event: CastCustomMessageEvent) => {
            this.handleIncomingRaw(event.data, event.senderId);
        };
        this.receiverContext.addCustomMessageListener(this.namespace, this.boundReceiverListener);

        if (typeof this.receiverContext.addEventListener === 'function') {
            this.boundReadyListener = () => {
                this.broadcastReady(undefined);
            };
            this.receiverContext.addEventListener(this.readyEventType, this.boundReadyListener);
        }
    }

    private startSenderHandshake(): void {
        this.sendRaw({ type: 'cast-hello' }, undefined);

        this.helloRetryTimer = setInterval(() => {
            if (this.disposed || this._connected) {
                this.stopHandshakeTimers();
                return;
            }
            this.sendRaw({ type: 'cast-hello' }, undefined);
        }, this.helloRetryIntervalMs);

        this.connectTimeoutTimer = setTimeout(() => {
            if (this.disposed || this._connected) return;
            this.stopHandshakeTimers();
            const reject = this.rejectConnect;
            this.clearPendingConnect();
            reject?.(
                new Error(
                    `CastNamespaceRpcTransport: handshake timed out after ${this.connectTimeoutMs}ms waiting for cast-ready`,
                ),
            );
        }, this.connectTimeoutMs);
    }

    private stopHandshakeTimers(): void {
        if (this.helloRetryTimer !== null) {
            clearInterval(this.helloRetryTimer);
            this.helloRetryTimer = null;
        }
        if (this.connectTimeoutTimer !== null) {
            clearTimeout(this.connectTimeoutTimer);
            this.connectTimeoutTimer = null;
        }
    }

    private clearPendingConnect(): void {
        this.connectPromise = null;
        this.resolveConnect = null;
        this.rejectConnect = null;
    }

    private markConnected(): void {
        if (this.disposed || this._connected) return;
        this._connected = true;
        this.stopHandshakeTimers();
        const resolve = this.resolveConnect;
        this.clearPendingConnect();
        resolve?.();
        for (const handler of [...this.connectedHandlers]) {
            handler();
        }
    }

    private sendRaw(payload: unknown, senderId: string | undefined, trackBurst = false): void {
        if (this.disposed) return;

        if (this.role === 'sender' && this.senderSession) {
            const session = this.senderSession;
            const invokeSend = (): Promise<void> | void => {
                if (this.disposed) return;
                try {
                    const maybePromise = session.sendMessage(this.namespace, payload);
                    if (maybePromise && typeof maybePromise.then === 'function') {
                        return maybePromise.then(
                            () => undefined,
                            (err: unknown) => {
                                rpcWarn('CastNamespaceRpcTransport:sender', 'sendMessage failed', err);
                            },
                        );
                    }
                } catch (err) {
                    rpcWarn('CastNamespaceRpcTransport:sender', 'sendMessage threw', err);
                }
                return undefined;
            };

            if (this.senderSendInflight !== null) {
                const chained = this.senderSendInflight.then(() => invokeSend()).finally(() => {
                    if (this.senderSendInflight === chained) {
                        this.senderSendInflight = null;
                    }
                });
                this.senderSendInflight = chained;
            } else {
                const pending = invokeSend();
                if (trackBurst && pending) {
                    const tail = pending.finally(() => {
                        if (this.senderSendInflight === tail) {
                            this.senderSendInflight = null;
                        }
                    });
                    this.senderSendInflight = tail;
                }
            }
            return;
        }

        if (this.role === 'receiver' && this.receiverContext) {
            try {
                this.receiverContext.sendCustomMessage(this.namespace, senderId, payload);
            } catch (err) {
                rpcError('CastNamespaceRpcTransport:receiver', 'sendCustomMessage failed', err);
            }
        }
    }

    private handleIncomingRaw(raw: unknown, senderId: string | undefined): void {
        if (this.disposed) return;

        let parsed: unknown = raw;
        if (typeof raw === 'string') {
            try {
                parsed = JSON.parse(raw);
            } catch {
                // Ignore malformed JSON frames cleanly
                return;
            }
        }

        if (!isPlainObject(parsed)) return;

        // Chunk reassembly envelope
        if (parsed.__castChunk === true) {
            if (isCastChunkEnvelope(parsed)) {
                this.handleChunkEnvelope(parsed, senderId);
            }
            return;
        }

        this.handleParsedPayload(parsed, senderId);
    }

    private handleParsedPayload(
        payload: Record<string, unknown>,
        senderId: string | undefined,
    ): void {
        if (this.disposed) return;

        const msgType = payload.type;

        // Sender-side handshake response
        if (msgType === 'cast-ready') {
            if (this.role === 'sender') {
                rpcLog('CastNamespaceRpcTransport:sender', 'Received cast-ready');
                this.markConnected();
            }
            return;
        }

        // Receiver-side handshake initiation
        if (msgType === 'cast-hello') {
            if (this.role === 'receiver') {
                const isNewSenderTakeover = Boolean(
                    this._connected &&
                    senderId &&
                    this.activeSenderId &&
                    senderId !== this.activeSenderId,
                );
                if (senderId) {
                    this.activeSenderId = senderId;
                }
                // Always reply with cast-ready without tearing down an existing
                // connection (handles duplicate retries and seamless reconnects).
                this.sendRaw({ type: 'cast-ready' }, senderId);
                this.markConnected();
                if (isNewSenderTakeover && senderId) {
                    for (const handler of this.senderTakeoverHandlers) {
                        handler(senderId);
                    }
                }
            }
            return;
        }

        // Ignore legacy/non-RPC messages (`ping`, `webrtc-*`, etc.) safely
        if (!isRpcWireMessage(payload)) {
            return;
        }

        // Valid RPC message
        if (this.role === 'receiver') {
            if (senderId) {
                this.activeSenderId = senderId;
            }
            // Ensure receiver consumers are marked connected before delivering
            // the first RPC frame even if the sender acted on a broadcast ready.
            this.markConnected();
        }

        for (const handler of [...this.messageHandlers]) {
            handler(payload);
        }
    }

    private chunkSerializedJson(serialized: string): CastChunkEnvelope[] {
        const id = `${++this.chunkSeq}-${this.nowMs().toString(36)}`;
        // Compute envelope overhead with generous placeholder digits for index/total
        const overhead = utf8ByteLength(
            JSON.stringify({
                __castChunk: true,
                id,
                index: MAX_CHUNKS_PER_MESSAGE,
                total: MAX_CHUNKS_PER_MESSAGE,
                data: '',
            }),
        );
        // Budget for JSON.stringify(slice) including quotes and escaping
        const dataBudget = Math.max(16, this.chunkSizeBytes - overhead);

        const slices: string[] = [];
        let offset = 0;
        while (offset < serialized.length) {
            const remaining = serialized.length - offset;
            let take = Math.min(remaining, Math.max(1, Math.floor(dataBudget * 0.85)));

            // Shrink if UTF-8 + JSON escaping pushes the slice over budget
            while (take > 1) {
                let end = offset + take;
                // Avoid splitting a UTF-16 surrogate pair across chunk boundaries
                if (end < serialized.length) {
                    const lastCode = serialized.charCodeAt(end - 1);
                    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
                        end -= 1;
                    }
                }
                const candidate = serialized.slice(offset, end);
                if (utf8ByteLength(JSON.stringify(candidate)) <= dataBudget) {
                    take = end - offset;
                    break;
                }
                take = Math.max(1, Math.floor(take * 0.7));
            }

            let end = offset + take;
            if (end < serialized.length) {
                const lastCode = serialized.charCodeAt(end - 1);
                if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
                    // Always include the low surrogate if we are at a single-char boundary
                    end += 1;
                }
            }
            slices.push(serialized.slice(offset, end));
            offset = end;
        }

        const total = slices.length;
        return slices.map((data, index) => ({
            __castChunk: true,
            id,
            index,
            total,
            data,
        }));
    }

    private handleChunkEnvelope(
        envelope: CastChunkEnvelope,
        senderId: string | undefined,
    ): void {
        const now = this.nowMs();
        this.evictStaleChunks(now);

        let buffer = this.chunkBuffers.get(envelope.id);
        if (!buffer) {
            if (this.chunkBuffers.size >= MAX_INFLIGHT_CHUNK_BUFFERS) {
                const oldestKey = this.chunkBuffers.keys().next().value;
                if (oldestKey !== undefined) {
                    this.chunkBuffers.delete(oldestKey);
                }
            }
            buffer = {
                parts: new Array<string | undefined>(envelope.total),
                total: envelope.total,
                receivedCount: 0,
                updatedAt: now,
            };
            this.chunkBuffers.set(envelope.id, buffer);
        } else if (buffer.total !== envelope.total) {
            // Mismatched total for the same chunk id — discard corrupted entry
            this.chunkBuffers.delete(envelope.id);
            return;
        }

        if (buffer.parts[envelope.index] === undefined) {
            buffer.parts[envelope.index] = envelope.data;
            buffer.receivedCount += 1;
        }
        buffer.updatedAt = now;

        if (buffer.receivedCount === buffer.total) {
            this.chunkBuffers.delete(envelope.id);
            const fullJson = buffer.parts.join('');
            try {
                const reassembled = JSON.parse(fullJson);
                if (isPlainObject(reassembled)) {
                    this.handleParsedPayload(reassembled, senderId);
                }
            } catch {
                rpcWarn(`CastNamespaceRpcTransport:${this.role}`, 'Failed to parse reassembled chunk payload');
            }
        }
    }

    private evictStaleChunks(now: number): void {
        for (const [id, entry] of this.chunkBuffers.entries()) {
            if (now - entry.updatedAt > this.staleChunkTimeoutMs) {
                this.chunkBuffers.delete(id);
            }
        }
    }
}
