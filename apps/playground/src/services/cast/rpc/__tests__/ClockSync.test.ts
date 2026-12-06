import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClockSyncService } from '../ClockSync';
import type { IRpcTransport, RpcUnsubscribe } from '../IRpcTransport';
import type { RpcClockSyncResult, RpcMessage } from '../RpcMessages';

class FakeClockTransport implements IRpcTransport {
    connected = true;
    sent: RpcMessage[] = [];
    private readonly handlers = new Set<(message: RpcMessage) => void>();

    get needsClockSync(): boolean {
        return true;
    }

    send(message: RpcMessage): void {
        this.sent.push(message);
    }

    emit(message: RpcMessage): void {
        for (const h of [...this.handlers]) {
            h(message);
        }
    }

    onMessage(handler: (message: RpcMessage) => void): RpcUnsubscribe {
        this.handlers.add(handler);
        return () => this.handlers.delete(handler);
    }

    onConnected(): RpcUnsubscribe {
        return () => {};
    }

    onDisconnected(): RpcUnsubscribe {
        return () => {};
    }

    async connect(): Promise<void> {
        this.connected = true;
    }

    dispose(): void {
        this.connected = false;
        this.handlers.clear();
    }
}

describe('ClockSyncService', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('accepts samples up to the relaxed default 2000ms maxRttMs and sends median offset', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-04-01T12:00:00.000Z'));

        const transport = new FakeClockTransport();
        const rtts = [1200, 800, 1600]; // all > old 500ms limit, all <= 2000ms
        const receiverSkewMs = 350;
        let sampleIdx = 0;

        const origSend = transport.send.bind(transport);
        transport.send = (msg: RpcMessage) => {
            origSend(msg);
            if (msg.type === 'rpc-clock-sync-request') {
                const rtt = rtts[sampleIdx++] ?? 100;
                const reqTs = msg.timestamp;
                setTimeout(() => {
                    transport.emit({
                        type: 'rpc-clock-sync-response',
                        requestTimestamp: reqTs,
                        receiverTimestamp: reqTs + rtt / 2 + receiverSkewMs,
                    });
                }, rtt);
            }
        };

        const syncService = new ClockSyncService(transport, { samples: 3 });
        const promise = syncService.sync();
        await vi.runAllTimersAsync();
        const result = await promise;

        expect(result.offsetMs).toBe(350);
        expect(result.avgRttMs).toBeCloseTo((1200 + 800 + 1600) / 3, 5);

        const resultMsg = transport.sent.find(
            (m): m is RpcClockSyncResult => m.type === 'rpc-clock-sync-result',
        );
        expect(resultMsg).toBeDefined();
        expect(resultMsg?.offsetMs).toBe(350);

        syncService.dispose();
    });

    it('falls back to the lowest-RTT sample with a warning when every sample exceeds maxRttMs', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-04-01T12:00:00.000Z'));
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

        const transport = new FakeClockTransport();
        // Configure maxRttMs=500; simulate high jitter samples at 1400ms, 900ms, 1800ms
        const samplePlan = [
            { rtt: 1400, offset: 500 },
            { rtt: 900, offset: 220 },  // lowest RTT — must be selected!
            { rtt: 1800, offset: 900 },
        ];
        let idx = 0;

        const origSend = transport.send.bind(transport);
        transport.send = (msg: RpcMessage) => {
            origSend(msg);
            if (msg.type === 'rpc-clock-sync-request') {
                const plan = samplePlan[idx++];
                const reqTs = msg.timestamp;
                setTimeout(() => {
                    transport.emit({
                        type: 'rpc-clock-sync-response',
                        requestTimestamp: reqTs,
                        receiverTimestamp: reqTs + plan.rtt / 2 + plan.offset,
                    });
                }, plan.rtt);
            }
        };

        const syncService = new ClockSyncService(transport, {
            samples: 3,
            maxRttMs: 500,
            sampleTimeoutMs: 3000,
            sampleDelayMs: 50,
        });
        const promise = syncService.sync();
        await vi.runAllTimersAsync();
        const result = await promise;

        expect(result.offsetMs).toBe(220);
        expect(result.avgRttMs).toBe(900);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('falling back to lowest-RTT sample'));

        const resultMsg = transport.sent.find(
            (m): m is RpcClockSyncResult => m.type === 'rpc-clock-sync-result',
        );
        expect(resultMsg?.offsetMs).toBe(220);

        syncService.dispose();
    });

    it('throws when no sync responses arrive at all', async () => {
        vi.useFakeTimers();
        vi.spyOn(console, 'warn').mockImplementation(() => {});

        const transport = new FakeClockTransport();
        const syncService = new ClockSyncService(transport, {
            samples: 2,
            maxRttMs: 500,
            sampleTimeoutMs: 500,
            sampleDelayMs: 10,
        });

        const promise = syncService.sync();
        const rejection = expect(promise).rejects.toThrow(/no responses received/i);
        await vi.runAllTimersAsync();
        await rejection;

        syncService.dispose();
    });

    it('coalesces overlapping concurrent sync() calls and permits subsequent resume syncs', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-04-01T12:00:00.000Z'));

        const transport = new FakeClockTransport();
        let skew = 100;

        const origSend = transport.send.bind(transport);
        transport.send = (msg: RpcMessage) => {
            origSend(msg);
            if (msg.type === 'rpc-clock-sync-request') {
                const reqTs = msg.timestamp;
                const currentSkew = skew;
                setTimeout(() => {
                    transport.emit({
                        type: 'rpc-clock-sync-response',
                        requestTimestamp: reqTs,
                        receiverTimestamp: reqTs + 20 + currentSkew,
                    });
                }, 40);
            }
        };

        const syncService = new ClockSyncService(transport, { samples: 2, sampleDelayMs: 10 });

        // Fire two overlapping sync() calls
        const p1 = syncService.sync();
        const p2 = syncService.sync();
        expect(p2).toBe(p1);

        await vi.runAllTimersAsync();
        const [r1, r2] = await Promise.all([p1, p2]);
        expect(r1).toEqual(r2);
        expect(r1.offsetMs).toBe(100);
        // Only 2 requests sent (not 4)
        expect(transport.sent.filter(m => m.type === 'rpc-clock-sync-request')).toHaveLength(2);

        // Now re-invoke sync() on mobile resume with new skew
        skew = 275;
        const p3 = syncService.sync();
        await vi.runAllTimersAsync();
        const r3 = await p3;
        expect(r3.offsetMs).toBe(275);
        expect(transport.sent.filter(m => m.type === 'rpc-clock-sync-request')).toHaveLength(4);

        syncService.dispose();
    });

    it('aborts an in-flight sync cleanly when disposed', async () => {
        vi.useFakeTimers();
        const transport = new FakeClockTransport();
        const syncService = new ClockSyncService(transport, { samples: 3, sampleTimeoutMs: 4000 });

        const promise = syncService.sync();
        syncService.dispose();

        await expect(promise).rejects.toThrow(/disposed/i);
        expect(transport.sent.filter(m => m.type === 'rpc-clock-sync-result')).toHaveLength(0);
    });
});
