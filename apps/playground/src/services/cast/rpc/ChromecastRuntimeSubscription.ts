import { ICastSubscription } from '@bitcobblers/wod-wiki-engine';

import { IMetric } from '@bitcobblers/wod-wiki-engine';



import { StackSnapshot } from '@bitcobblers/wod-wiki-engine';
import { IRpcTransport } from './IRpcTransport';
import { serializeStackSnapshot, serializeOutput, serializeAnalyticsSummary } from './RpcSerializer';

/**
 * ChromecastRuntimeSubscription — sends runtime state updates to the Chromecast
 * receiver via the RPC transport.
 *
 * Each stack snapshot and output statement is serialized and sent as a typed
 * RPC message. Fingerprinting prevents redundant sends when the structural
 * state hasn't changed (timer tick values are excluded; the receiver
 * interpolates elapsed time locally from spans).
 */
/**
 * Stable signature for a fragment tier (IMetric[][]): type/value/image/unit only.
 * Object values (e.g. timer elapsed TimerState) collapse to '' — excluded like
 * ticks; the receiver interpolates. Avoids JSON cost and volatile payloads.
 */
function fragSig(frags?: unknown[][]): string {
    return (frags ?? []).map(loc => (loc as IMetric[]).map(m =>
        `${m?.type ?? ''}:${m?.value == null || typeof m.value === 'object' ? '' : String(m.value)}:${m?.image ?? ''}:${m?.unit ?? ''}`,
    ).join(',')).join(';');
}

export interface ChromecastRuntimeSubscriptionOptions {
    id?: string;
    /** Optional resync event source; triggers `forcePush()` when fired. */
    onResyncRequested?: (handler: () => void) => () => void;
}

export class ChromecastRuntimeSubscription implements ICastSubscription {
    readonly id: string;
    private lastFingerprint = '';
    private lastSnapshot: StackSnapshot | null = null;
    private readonly unsubResync: (() => void) | null;

    constructor(
        private readonly transport: IRpcTransport,
        options?: ChromecastRuntimeSubscriptionOptions,
    ) {
        this.id = options?.id ?? 'chromecast';
        this.unsubResync = options?.onResyncRequested
            ? options.onResyncRequested(() => this.forcePush())
            : null;
    }

    onStackSnapshot(snapshot: StackSnapshot): void {
        this.lastSnapshot = snapshot;
        if (!this.transport.connected) return;

        const message = serializeStackSnapshot(snapshot);

        // Fingerprint: skip send if structural state is identical.
        // Excludes timer elapsed values — receiver interpolates from spans.
        const fingerprint = this.computeFingerprint(message);
        if (fingerprint === this.lastFingerprint) return;
        this.lastFingerprint = fingerprint;

        this.transport.send(message);
    }

    /**
     * Clear the cached structural fingerprint so the next snapshot is sent
     * unconditionally even if the structure has not changed.
     */
    resetFingerprint(): void {
        this.lastFingerprint = '';
    }

    /**
     * Force an immediate re-transmission of the latest known stack snapshot,
     * bypassing structural fingerprint deduplication. Used on mobile wake/resume.
     */
    forcePush(): void {
        this.lastFingerprint = '';
        if (!this.lastSnapshot || !this.transport.connected) return;
        this.onStackSnapshot(this.lastSnapshot);
    }

    onOutput(output: IOutputStatement): void {
        if (!this.transport.connected) return;
        this.transport.send(serializeOutput(output));
    }
    /**
     * Send analytics summary with projection results to Chromecast.
     * Called by browser when workout completes to show focused review.
     */
    sendAnalyticsSummary(
        projections: Array<{ name: string; value: number; unit: string; metricType?: string }>,
        totalDurationMs: number,
        completedSegments: number,
    ): void {
        if (!this.transport.connected) return;
        this.transport.send(serializeAnalyticsSummary(projections, totalDurationMs, completedSegments));
    }

    dispose(): void {
        // Intentionally does NOT send rpc-dispose — that message is reserved for
        // explicit cast-session teardown (sent by CastButtonRpc.cleanupCast).
        // Sending rpc-dispose here would permanently destroy the receiver's proxy
        // runtime on every workout reset/navigation, preventing any further syncing.
        this.unsubResync?.();
        this.lastFingerprint = '';
        this.lastSnapshot = null;
    }

    // ── Fingerprinting ──────────────────────────────────────────────────────

    /**
     * Compute a structural fingerprint that excludes timer elapsed values.
     * Only structural changes (block list, labels, completion, metrics tiers, behaviors)
     * trigger a send. Timer spans are included (so span count / start changes are detected)
     * but accumulated elapsed is NOT — the receiver interpolates locally.
     * Fragment tiers fingerprint stable value fields (type/value/image/unit), so
     * same-count value changes re-send; object values (timer elapsed) stay excluded.
     */
    private computeFingerprint(message: {
        snapshotType: string;
        blocks: Array<{
            key: string;
            blockType: string;
            label: string;
            isComplete: boolean;
            timer: { isRunning: boolean; spans: Array<{ started: number }>; durationMs?: number; role?: string } | null;
            displayFragments: unknown[][];
            promoteFragments?: unknown[][];
            resultFragments?: unknown[][];
            privateFragments?: Record<string, unknown[][]>;
            nextFragments?: unknown[];
            behaviorsMetadata?: Array<{ name: string }>;
        }>;
        depth: number;
    }): string {
        const parts: string[] = [
            message.snapshotType,
            String(message.depth),
        ];

        for (const block of message.blocks) {
            parts.push(
                `${block.key}:${block.blockType}:${block.label}:${block.isComplete}`,
            );
            if (block.timer) {
                parts.push(
                    `timer:${block.timer.isRunning}:${block.timer.spans.length}:${block.timer.durationMs}:${block.timer.spans[0]?.started ?? ''}:${block.timer.role ?? ''}`,
                );
            }
            // Fragment tiers: fingerprint stable value fields, not just counts —
            // same-count metric value changes must re-send.
            parts.push(`frags:${fragSig(block.displayFragments)}`);
            parts.push(`promote:${fragSig(block.promoteFragments)}`);
            parts.push(`result:${fragSig(block.resultFragments)}`);
            const privateTags = Object.keys(block.privateFragments ?? {}).sort().join(',');
            parts.push(`private:${privateTags}`);
            // Include next-preview metrics content so Up Next changes trigger a re-send
            const nextSig = block.nextFragments
                ?.map((f: IMetric) => `${f.type ?? ''}:${f.image ?? (f.value == null ? '' : String(f.value))}`)
                .join(',') ?? '';
            parts.push(`next:${nextSig}`);
            // Behavior names (rarely change but should trigger re-send if they do)
            const behaviorSig = block.behaviorsMetadata?.map(b => b.name).join(',') ?? '';
            parts.push(`behaviors:${behaviorSig}`);
        }

        return parts.join('|');
    }
}
