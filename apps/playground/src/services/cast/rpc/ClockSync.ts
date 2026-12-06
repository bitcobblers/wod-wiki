/**
 * ClockSync.ts — Clock synchronization service for Chromecast RPC.
 *
 * Calculates the clock offset between sender (browser) and receiver (Chromecast)
 * using a round-trip time (RTT) aware handshake. The receiver uses
 * this offset to adjust its elapsed time calculations, ensuring timer display
 * matches the sender's actual time.
 *
 * Protocol:
 * 1. Sender sends RpcClockSyncRequest with its timestamp (t1)
 * 2. Receiver responds with RpcClockSyncResponse containing:
 *    - requestTimestamp (t1 echoed back)
 *    - receiverTimestamp (t2 when response was sent)
 * 3. Sender receives response at t3 and calculates:
 *    - RTT = t3 - t1
 *    - One-way latency ≈ RTT / 2
 *    - Offset = t2 - (t1 + RTT / 2)
 * 4. Sender sends RpcClockSyncResult with the calculated offset
 *
 * The receiver stores this offset and subtracts it from its local Date.now()
 * when calculating timer elapsed time.
 */

import type { IRpcTransport } from './IRpcTransport';
import type {
    RpcMessage,
    RpcClockSyncRequest,
    RpcClockSyncResponse,
    RpcClockSyncResult,
} from './RpcMessages';

/**
 * Configuration options for clock synchronization.
 */
export interface ClockSyncOptions {
    /** Number of sync samples to average for better accuracy (default: 3) */
    samples?: number;
    /** Maximum preferred RTT in ms for a sample to be accepted directly (default: 2000ms) */
    maxRttMs?: number;
    /** Timeout in ms waiting for each sync response (default: max(maxRttMs * 2, 4000)) */
    sampleTimeoutMs?: number;
    /** Delay in ms between samples to avoid network congestion (default: 100ms) */
    sampleDelayMs?: number;
}

/**
 * Result of a clock synchronization.
 */
export interface ClockSyncResult {
    /** Clock offset in milliseconds (positive = receiver is ahead) */
    offsetMs: number;
    /** Average round-trip time in milliseconds */
    avgRttMs: number;
}

interface ClockSyncSample {
    offsetMs: number;
    rttMs: number;
}

/**
 * ClockSyncService — manages clock synchronization with the receiver.
 *
 * Performs multiple sync samples to account for network jitter and
 * calculates a median offset for stable time alignment. On high-jitter
 * mobile Wi-Fi where all samples exceed `maxRttMs`, falls back to the
 * lowest-RTT sample received rather than discarding synchronization.
 */
export class ClockSyncService {
    private disposed = false;
    private readonly syncSamples: ClockSyncSample[] = [];
    private inFlightSync: Promise<ClockSyncResult> | null = null;
    private activeWaitAborts = new Set<() => void>();

    constructor(
        private readonly transport: IRpcTransport,
        private readonly options: ClockSyncOptions = {},
    ) {}

    /**
     * Perform clock synchronization with the receiver.
     *
     * Safe to re-invoke on mobile resume: concurrent calls coalesce onto the
     * in-flight sync instead of overlapping or racing on sample buffers.
     *
     * @returns Promise resolving to the calculated offset and average RTT
     */
    sync(): Promise<ClockSyncResult> {
        if (this.disposed) {
            return Promise.reject(new Error('ClockSyncService was disposed'));
        }
        if (this.inFlightSync) {
            return this.inFlightSync;
        }

        const run = this.executeSync().finally(() => {
            if (this.inFlightSync === run) {
                this.inFlightSync = null;
            }
        });
        this.inFlightSync = run;
        return run;
    }

    private async executeSync(): Promise<ClockSyncResult> {
        const samples = this.options.samples ?? 3;
        const maxRtt = this.options.maxRttMs ?? 2000;
        const sampleTimeoutMs = this.options.sampleTimeoutMs ?? Math.max(maxRtt * 2, 4000);
        const sampleDelayMs = this.options.sampleDelayMs ?? 100;

        console.log(`[ClockSyncService] Starting sync (${samples} samples, max RTT: ${maxRtt}ms)`);

        // Clear previous samples
        this.syncSamples.length = 0;
        const fallbackSamples: ClockSyncSample[] = [];

        for (let i = 0; i < samples; i++) {
            if (this.disposed) {
                throw new Error('ClockSyncService was disposed during sync');
            }

            try {
                const sample = await this.performSyncSample(sampleTimeoutMs);
                if (sample.rttMs <= maxRtt) {
                    this.syncSamples.push(sample);
                    console.log(`[ClockSyncService] Sample ${i + 1}/${samples}: offset=${sample.offsetMs.toFixed(2)}ms, RTT=${sample.rttMs.toFixed(2)}ms`);
                } else {
                    fallbackSamples.push(sample);
                    console.warn(`[ClockSyncService] Sample ${i + 1}/${samples} exceeded max RTT (${sample.rttMs.toFixed(2)}ms > ${maxRtt}ms)`);
                }
            } catch (err) {
                if (this.disposed) {
                    throw new Error('ClockSyncService was disposed during sync', { cause: err });
                }
                console.warn(`[ClockSyncService] Sample ${i + 1}/${samples} failed:`, err);
            }

            // Small delay between samples to avoid network congestion
            if (i < samples - 1 && sampleDelayMs > 0) {
                await new Promise(resolve => setTimeout(resolve, sampleDelayMs));
            }
        }

        if (this.disposed) {
            throw new Error('ClockSyncService was disposed during sync');
        }

        let result: ClockSyncResult;

        if (this.syncSamples.length > 0) {
            // Calculate median offset for robustness against outliers
            const sortedOffsets = [...this.syncSamples].map(s => s.offsetMs).sort((a, b) => a - b);
            const medianOffset = sortedOffsets.length % 2 === 0
                ? (sortedOffsets[sortedOffsets.length / 2 - 1] + sortedOffsets[sortedOffsets.length / 2]) / 2
                : sortedOffsets[Math.floor(sortedOffsets.length / 2)];

            const avgRtt = this.syncSamples.reduce((sum, s) => sum + s.rttMs, 0) / this.syncSamples.length;

            result = {
                offsetMs: medianOffset,
                avgRttMs: avgRtt,
            };

            console.log(`[ClockSyncService] Sync complete: offset=${medianOffset.toFixed(2)}ms (median), avg RTT=${avgRtt.toFixed(2)}ms`);
        } else if (fallbackSamples.length > 0) {
            // Every sample exceeded maxRttMs, but at least one response arrived:
            // fall back to the lowest-RTT sample rather than failing with offset=0.
            let best = fallbackSamples[0];
            for (let i = 1; i < fallbackSamples.length; i++) {
                if (fallbackSamples[i].rttMs < best.rttMs) {
                    best = fallbackSamples[i];
                }
            }
            console.warn(
                `[ClockSyncService] All ${fallbackSamples.length} sample(s) exceeded max RTT (${maxRtt}ms); ` +
                `falling back to lowest-RTT sample (offset=${best.offsetMs.toFixed(2)}ms, RTT=${best.rttMs.toFixed(2)}ms)`,
            );
            result = {
                offsetMs: best.offsetMs,
                avgRttMs: best.rttMs,
            };
        } else {
            throw new Error('Clock sync failed: no responses received');
        }

        // Send the result to the receiver
        this.sendResult(result);

        return result;
    }

    /**
     * Send the calculated sync result to the receiver.
     */
    private sendResult(result: ClockSyncResult): void {
        if (this.disposed || !this.transport.connected) {
            return;
        }

        const message: RpcClockSyncResult = {
            type: 'rpc-clock-sync-result',
            offsetMs: result.offsetMs,
            rttMs: result.avgRttMs,
        };
        this.transport.send(message);
    }

    /**
     * Perform a single clock sync sample.
     *
     * @param timeoutMs Timeout waiting for the sync response
     * @returns Sample result with calculated offset and RTT
     */
    private async performSyncSample(timeoutMs: number): Promise<ClockSyncSample> {
        const t1 = Date.now();

        const request: RpcClockSyncRequest = {
            type: 'rpc-clock-sync-request',
            timestamp: t1,
        };
        this.transport.send(request);

        // Wait for the response
        const response = await this.waitForResponse<RpcClockSyncResponse>(
            (msg): msg is RpcClockSyncResponse => msg.type === 'rpc-clock-sync-response' && msg.requestTimestamp === t1,
            timeoutMs,
        );

        const t3 = Date.now();
        const rtt = Math.max(0, t3 - t1);

        // Calculate offset: receiverTime - (senderTime + oneWayLatency)
        // oneWayLatency is estimated as RTT / 2
        const oneWayLatency = rtt / 2;
        const offset = response.receiverTimestamp - (t1 + oneWayLatency);

        return {
            offsetMs: offset,
            rttMs: rtt,
        };
    }

    /**
     * Wait for a specific type of RPC message.
     *
     * @param predicate Function to identify the desired message
     * @param timeoutMs Timeout in milliseconds
     * @returns Promise resolving to the matched message
     */
    private waitForResponse<T extends RpcMessage>(
        predicate: (msg: RpcMessage) => msg is T,
        timeoutMs: number,
    ): Promise<T> {
        return new Promise((resolve, reject) => {
            if (this.disposed) {
                reject(new Error('ClockSyncService was disposed during sync'));
                return;
            }

            let settled = false;
            const cleanup = () => {
                clearTimeout(timeout);
                unsubscribe();
                this.activeWaitAborts.delete(abort);
            };

            const abort = () => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(new Error('ClockSyncService was disposed during sync'));
            };

            const timeout = setTimeout(() => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(new Error(`Clock sync response timeout after ${timeoutMs}ms`));
            }, timeoutMs);

            const unsubscribe = this.transport.onMessage((message: RpcMessage) => {
                if (settled) return;
                if (predicate(message)) {
                    settled = true;
                    cleanup();
                    resolve(message as T);
                }
            });

            this.activeWaitAborts.add(abort);
        });
    }

    /**
     * Dispose the clock sync service.
     * Aborts any ongoing sync operations.
     */
    dispose(): void {
        this.disposed = true;
        this.syncSamples.length = 0;
        for (const abort of [...this.activeWaitAborts]) {
            abort();
        }
        this.activeWaitAborts.clear();
    }
}
