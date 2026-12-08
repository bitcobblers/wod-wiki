import { IMetric } from '@bitcobblers/wod-wiki-engine';
import { MemoryTag } from '@bitcobblers/wod-wiki-engine';
import type {
    LiveSessionTelemetryFrame,
    SessionClockFrame,
} from '@bitcobblers/wod-wiki-engine';
import type { ClockSnapshot, ClockCommand } from '@/clock/clockCommands';
import { isClockCommand } from '@/clock/clockCommands';

// ============================================================================
// Serialized Block — lightweight representation of an IRuntimeBlock
// ============================================================================

/**
 * Serialized behavior descriptor — name-only snapshot of an IRuntimeBehavior.
 * Used on the receiver for debug inspection (Behaviors tab in BlockDebugDialog).
 */
export interface SerializedBehavior {
    /** Runtime class name of the behavior (e.g. 'CountdownTimerBehavior') */
    name: string;
}

/**
 * Serialized timer span (start/end in epoch ms).
 * The receiver interpolates elapsed time locally from these spans.
 */
export interface SerializedTimeSpan {
    started: number;
    ended?: number;
}

/**
 * Serialized timer state extracted from a block's timer memory.
 */
export interface SerializedTimer {
    label?: string;
    format: string;
    durationMs?: number;
    direction: 'up' | 'down';
    spans: SerializedTimeSpan[];
    isRunning: boolean;
    /** Timer role — 'primary' marks a pinned timer (drives usePrimaryTimer on the receiver). */
    role?: 'primary' | 'secondary' | 'auto';
}

/**
 * A JSON-serializable representation of an IRuntimeBlock.
 *
 * Contains only what the receiver workbench needs to render:
 * - Identity (key, blockType, label)
 * - Display state (metrics rows, timer, completion)
 * - All metric visibility tiers (display, promote, result, private)
 * - Behavior metadata for debug inspection
 * - No methods, no references to runtime internals
 */
export interface SerializedBlock {
    key: string;
    blockType: string;
    label: string;
    sourceIds: number[];
    isComplete: boolean;
    completionReason?: string;

    /** Fragment rows from getMetricMemoryByVisibility('display') */
    displayFragments: IMetric[][];

    /**
     * Fragment rows from getMetricMemoryByVisibility('promote').
     * Inherited by child blocks during JIT compilation.
     * Grouped by memory location (one array per location).
     */
    promoteFragments?: IMetric[][];

    /**
     * Fragment rows from getMetricMemoryByVisibility('result').
     * Block output metric collected on unmount/completion.
     */
    resultFragments?: IMetric[][];

    /**
     * Private metrics locations, keyed by memory tag.
     * Groups multiple locations per tag: Record<tag, IMetric[][]>
     * (e.g. metric:label → [[LabelMetric]], metric:tracked → [[...], [...]])
     */
    privateFragments?: Record<MemoryTag, IMetric[][]>;

    /** Timer state (if the block has a timer memory location) */
    timer: SerializedTimer | null;

    /**
     * "Up Next" preview metrics from the block's metrics:next memory.
     * Used by useNextPreview() on the receiver to render the Up Next panel.
     * Empty array when no next-preview is available.
     * Optional for backwards compatibility with test fixtures created before this field.
     */
    nextFragments?: IMetric[];

    /**
     * Behavior metadata — name-only descriptors for each attached behavior.
     * Used by BlockDebugDialog's Behaviors tab on the receiver.
     * Optional for backwards compatibility.
     */
    behaviorsMetadata?: SerializedBehavior[];
}

// ============================================================================
// RPC Messages — typed wire protocol over the DataChannel
// ============================================================================

export interface RpcStackUpdate {
    type: 'rpc-stack-update';
    /** 'push' | 'pop' | 'clear' | 'initial' */
    snapshotType: 'push' | 'pop' | 'clear' | 'initial';
    /** All blocks on the stack (bottom-to-top order) */
    blocks: SerializedBlock[];
    /** The block that was pushed/popped (undefined for clear/initial) */
    affectedBlockKey?: string;
    /** Stack depth after the event */
    depth: number;
    /** Clock time as epoch ms */
    clockTime: number;
}

export interface RpcOutputStatement {
    type: 'rpc-output';
    outputType: string;
    sourceBlockKey: string;
    stackLevel: number;
    metrics: IMetric[];
    completionReason?: string;
    timeSpan: { started: number; ended?: number };
    /** Pre-computed elapsed duration in ms (ended - started, or 0 if still running). */
    elapsed?: number;
}

export interface RpcEvent {
    type: 'rpc-event';
    name: string;
    timestamp: number;
    data?: unknown;
}

export interface RpcDispose {
    type: 'rpc-dispose';
}

/**
 * Workbench-level display mode update.
 * Sent by the browser when the workbench state changes outside of a live runtime
 * (e.g., a note is loaded in preview, or results are shown in review).
 */
export interface RpcWorkbenchUpdate {
    type: 'rpc-workbench-update';
    /** Current workbench display mode */
    mode: 'idle' | 'preview' | 'active' | 'review';
    /** Populated in 'preview' mode — info about the loaded document */
    previewData?: {
        /** Title of the selected WOD block (or document title) */
        title: string;
        /** Workout blocks available in the document */
        blocks: Array<{
            id: string;
            title: string;
            statementCount: number;
            /** First few lines of block content */
            contentPreview?: string;
            /** Timer duration hint (e.g. "10:00") if detected */
            timerHint?: string;
            /** WOD dialect (wod, log, plan) */
            dialect?: string;
        }>;
    };
    /** Populated in 'review' mode — summary of completed workout */
    reviewData?: {
        /** Total wall-clock duration in ms */
        totalDurationMs: number;
        /** Number of completed segments */
        completedSegments: number;
        /** Key-value summary rows (e.g. "Total Time" → "12:34") */
        rows: Array<{ label: string; value: string }>;
    };
}

export interface WorkbenchDisplayState {
    mode: 'idle' | 'preview' | 'active' | 'review';
    previewData?: RpcWorkbenchUpdate['previewData'];
    reviewData?: RpcWorkbenchUpdate['reviewData'];
    analyticsSummary?: {
        totalDurationMs: number;
        completedSegments: number;
        projections: Array<{ name: string; value: number; unit: string; metricType?: string }>;
    };
}

export interface RpcSessionFrame {
    type: 'rpc-session-frame';
    frame: SessionClockFrame;
    telemetry: LiveSessionTelemetryFrame;
    workoutTitle?: string;
    workoutFormat?: string;
}

export function isRpcSessionFrame(message: RpcMessage): message is RpcSessionFrame {
    if (typeof message !== 'object' || message === null) return false;
    if (message.type !== 'rpc-session-frame') return false;
    const candidate = message as unknown as Record<string, unknown>;
    return (
        typeof candidate.frame === 'object' &&
        candidate.frame !== null &&
        typeof candidate.telemetry === 'object' &&
        candidate.telemetry !== null
    );
}

/**
 * Normalize an incoming `RpcSessionFrame` after Cast wire deserialization.
 * Android Chrome's Cast bridge can omit `null`-valued keys (e.g. `upNext: null`),
 * turning them into `undefined` on the receiver.
 */
export function normalizeSessionFrame(message: RpcSessionFrame): RpcSessionFrame {
    const f = message.frame;
    const secondaryTimers = Array.isArray(f.secondaryTimers)
        ? f.secondaryTimers
            .filter((st): st is NonNullable<typeof st> => Boolean(st))
            .map((st) => ({
                ...st,
                label: st.label ?? 'Timer',
                spans: Array.isArray(st.spans) ? st.spans : [],
            }))
        : [];
    const telemetry = message.telemetry;
    return {
        ...message,
        frame: {
            ...f,
            mainLabel: f.mainLabel ?? 'Timer',
            activeSpans: Array.isArray(f.activeSpans) ? f.activeSpans : [],
            sessionSpans: Array.isArray(f.sessionSpans) ? f.sessionSpans : [],
            secondaryTimers,
            upNext: f.upNext ?? null,
            repTargets: Array.isArray(f.repTargets)
                ? f.repTargets.filter((r): r is NonNullable<typeof r> => Boolean(r))
                : [],
        },
        telemetry: {
            summaries: Array.isArray(telemetry?.summaries)
                ? telemetry.summaries.filter((s): s is NonNullable<typeof s> => Boolean(s))
                : [],
            splits: Array.isArray(telemetry?.splits)
                ? telemetry.splits.filter((s): s is NonNullable<typeof s> => Boolean(s))
                : [],
        },
    };
}
/**
 * Clock synchronization request sent by browser on connection.
 * Used to calculate clock offset between sender and receiver.
 */
export interface RpcClockSyncRequest {
    type: 'rpc-clock-sync-request';
    /** Browser's timestamp when this request was sent */
    timestamp: number;
}

/**
 * Clock synchronization response from receiver.
 * Receiver includes its own timestamp and echoes back the request timestamp.
 * Browser uses this to calculate RTT and clock offset.
 */
export interface RpcClockSyncResponse {
    type: 'rpc-clock-sync-response';
    /** Original request timestamp from browser (for RTT calculation) */
    requestTimestamp: number;
    /** Receiver's timestamp when this response was sent */
    receiverTimestamp: number;
}

/**
 * Clock sync result sent by browser back to receiver.
 * Contains the calculated clock offset (receiver's clock minus sender's clock).
 * Receiver uses this to adjust elapsed time calculations.
 */
export interface RpcClockSyncResult {
    type: 'rpc-clock-sync-result';
    /** Clock offset in milliseconds (positive = receiver is ahead, negative = receiver is behind) */
    offsetMs: number;
    /** Round-trip time in milliseconds (for debugging/reliability) */
    rttMs: number;
}

/**
 * Individual projection result from analytics projection engine.
 */
export interface RpcProjectionResult {
    /** Human-readable name (e.g., "Total Volume", "Average Power") */
    name: string;
    /** Calculated value */
    value: number;
    /** Unit of measurement (e.g., "kg", "watts", "calories") */
    unit: string;
    /** Associated metric type for UI categorization (optional) */
    metricType?: string;
    /** Icon for display (Lucide icon name) */
    icon?: string;
    /** Color for visualization (hex code) */
    color?: string;
}

/**
 * Analytics summary with projection results.
 * Sent by browser to replace the simple row-based review data
 * with a focused, categorized view of workout analytics.
 */
export interface RpcAnalyticsSummary {
    type: 'rpc-analytics-summary';
    /** Total workout duration in ms */
    totalDurationMs: number;
    /** Number of completed segments */
    completedSegments: number;
    /** Projection results from analytics engines */
    projections: RpcProjectionResult[];
}

/**
 * Audio playback request.
 * Sent by browser to trigger a sound on the receiver.
 */
export interface RpcAudio {
    type: 'rpc-audio';
    name: string;
    volume?: number;
}

/**
 * Serialized clock-authority snapshot (browser → receiver).
 *
 * Pushed by the sender whenever the registered clock controller publishes a
 * new snapshot and once on connect. `snapshot: null` means "no active
 * authoritative run" — the receiver must treat every command as disabled and
 * never replay stale commands across disconnect.
 */
export interface RpcClockSnapshot {
    type: 'rpc-clock-snapshot';
    snapshot: ClockSnapshot | null;
}

// ── Clock command boundary validation ───────────────────────────────────────
// Receiver commands arrive over the wire as `rpc-event` name='clock-command'
// with data {runId, command}. The payload shape is validated here (the cast
// boundary) before it may reach dispatchClockCommand, so a malformed or
// hostile payload is dropped instead of reaching the authority. Command
// structure itself is validated by the shared `isClockCommand`.

function isNonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= 512;
}

/**
 * Validate a `clock-command` rpc-event payload at the cast boundary.
 * Returns the typed `{runId, command}` pair, or `null` when the payload is
 * malformed (callers must drop it — never guess a default).
 */
export function parseClockCommandPayload(data: unknown): { runId: string; command: ClockCommand } | null {
    if (typeof data !== 'object' || data === null) return null;
    const payload = data as Record<string, unknown>;
    if (!isNonEmptyString(payload.runId)) return null;
    if (!isClockCommand(payload.command)) return null;
    return { runId: payload.runId, command: payload.command };
}

/** Structural guard for `RpcClockSnapshot` messages arriving from the sender. */
export function isRpcClockSnapshot(message: RpcMessage): message is RpcClockSnapshot {
    if (typeof message !== 'object' || message === null) return false;
    const msg = message as RpcMessage & Record<string, unknown>;
    if (msg.type !== 'rpc-clock-snapshot') return false;
    // null (or omitted `undefined` when Android Chrome's Cast bridge strips null keys)
    // means "no active run".
    if (msg.snapshot === null || msg.snapshot === undefined) return true;
    const s = msg.snapshot;
    return typeof s === 'object' && s !== null
        && isNonEmptyString(s.runId)
        && typeof s.phase === 'string'
        && typeof s.status === 'string'
        && typeof s.canNext === 'boolean'
        && typeof s.canStop === 'boolean'
        && Array.isArray(s.reps);
}

/**
 * Normalize an incoming `ClockSnapshot` after Cast wire deserialization.
 * Restores nullable fields (`entry`, `error`, `selectedOccurrenceId`) that
 * Android Chrome's Cast sender bridge can strip when their value is `null`.
 */
export function normalizeClockSnapshot(
    snapshot: ClockSnapshot | null | undefined,
): ClockSnapshot | null {
    if (snapshot == null) return null;
    const rawEntry = snapshot.entry ?? null;
    const entry = rawEntry
        ? {
            ...rawEntry,
            label: rawEntry.label ?? '',
            value: rawEntry.value ?? null,
            unit: rawEntry.unit ?? '',
            ...(Array.isArray(rawEntry.alternatives)
                ? {
                    alternatives: rawEntry.alternatives.filter(
                        (alt): alt is NonNullable<typeof alt> => Boolean(alt),
                    ),
                }
                : {}),
        }
        : null;
    return {
        ...snapshot,
        stopRequested: Boolean(snapshot.stopRequested),
        saving: Boolean(snapshot.saving),
        reps: Array.isArray(snapshot.reps)
            ? snapshot.reps
                .filter((r): r is NonNullable<typeof r> => Boolean(r))
                .map((r) => ({
                    ...r,
                    label: r.label ?? '',
                    actual: r.actual ?? null,
                    target: r.target ?? null,
                }))
            : [],
        selectedOccurrenceId: snapshot.selectedOccurrenceId ?? null,
        entry,
        error: snapshot.error ?? null,
    };
}

/**
 * One library card (browser → receiver). Mirrors the home gallery's seed
 * cards: picking one asks the browser to route to `href`, where the
 * existing block-selection / timer flow takes over.
 */
export interface RpcLibraryEntry {
    /** Stable seed id (e.g. `crossfit-programming`). */
    notebookId: string;
    title: string;
    /** Sender-relative route opened when the receiver selects this entry. */
    href: string;
    /** Rows present locally — shown as a count on the TV listing. */
    itemCount: number;
    description?: string;
    sourceLabel?: string;
    origin?: 'core' | 'feed' | 'user';
    runnableCount?: number;
    latestDate?: string;
    firstDate?: string;
    categories?: string[];
    previewTitles?: string[];
}

export type RpcLibrarySort = 'newest' | 'oldest' | 'title-asc' | 'title-desc';

export interface RpcLibraryFilter {
    runnableOnly?: boolean;
    tag?: string | null;
    jump?: string | null;
}

export interface RpcLibraryTagFacet {
    tag: string;
    count: number;
}

export interface RpcLibraryJumpBucket {
    key: string;
    label: string;
    count: number;
    firstIndex: number;
}

export interface RpcNotebookNoteSummary {
    noteId: string;
    title: string;
    href: string;
    date?: string;
    tags?: string[];
    blockCount: number;
    runnableCount: number;
    timerHint?: string;
    contentPreview?: string;
}

export interface RpcNotebookBrowseState {
    notebookId: string;
    title: string;
    description?: string;
    sourceLabel?: string;
    href: string;
    sort: RpcLibrarySort;
    filter: RpcLibraryFilter;
    availableTags: RpcLibraryTagFacet[];
    jumpBuckets: RpcLibraryJumpBucket[];
    totalCount: number;
    filteredCount: number;
    offset: number;
    limit: number;
    items: RpcNotebookNoteSummary[];
}

/**
 * Library list & active notebook browse state (browser → receiver).
 *
 * Pushed by the sender on session connect and whenever the local corpus or
 * active notebook query changes. The receiver renders it whenever the
 * workbench has nothing workout-shaped to display (idle, or a preview with
 * no blocks).
 */
export interface RpcLibraryState {
    type: 'rpc-library-state';
    entries: RpcLibraryEntry[];
    view?: 'notebooks' | 'notebook';
    activeNotebook?: RpcNotebookBrowseState | null;
}

const VALID_LIBRARY_SORTS: ReadonlySet<string> = new Set([
    'newest',
    'oldest',
    'title-asc',
    'title-desc',
]);

function isSenderRelativeHref(value: unknown): value is string {
    return isNonEmptyString(value) && value.startsWith('/') && !value.startsWith('//');
}

function isNonNegativeNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isValidNotebookNoteSummary(item: unknown): item is RpcNotebookNoteSummary {
    if (typeof item !== 'object' || item === null) return false;
    const n = item as RpcNotebookNoteSummary;
    return isNonEmptyString(n.noteId)
        && isNonEmptyString(n.title)
        && isSenderRelativeHref(n.href)
        && isNonNegativeNumber(n.blockCount)
        && isNonNegativeNumber(n.runnableCount);
}

function isValidNotebookBrowseState(nb: unknown): nb is RpcNotebookBrowseState {
    if (typeof nb !== 'object' || nb === null) return false;
    const b = nb as RpcNotebookBrowseState;
    if (!isNonEmptyString(b.notebookId)
        || !isNonEmptyString(b.title)
        || !isSenderRelativeHref(b.href)
        || typeof b.sort !== 'string'
        || !VALID_LIBRARY_SORTS.has(b.sort)
        || !isNonNegativeNumber(b.totalCount)
        || !isNonNegativeNumber(b.filteredCount)
        || !isNonNegativeNumber(b.offset)
        || !isNonNegativeNumber(b.limit)
        || !Array.isArray(b.items)) {
        return false;
    }
    return b.items.every(isValidNotebookNoteSummary);
}

/** Structural guard for `RpcLibraryState` messages arriving from the sender. */
export function isRpcLibraryState(message: RpcMessage): message is RpcLibraryState {
    if (typeof message !== 'object' || message === null) return false;
    const msg = message as RpcMessage & Record<string, unknown>;
    if (msg.type !== 'rpc-library-state' || !Array.isArray(msg.entries)) return false;
    const entriesValid = msg.entries.every((entry) => {
        if (typeof entry !== 'object' || entry === null) return false;
        const e = entry as RpcLibraryEntry;
        return isNonEmptyString(e.notebookId)
            && isNonEmptyString(e.title)
            && isNonEmptyString(e.href)
            && typeof e.itemCount === 'number';
    });
    if (!entriesValid) return false;
    if (msg.view !== undefined && msg.view !== 'notebooks' && msg.view !== 'notebook') {
        return false;
    }
    if (msg.activeNotebook !== undefined && msg.activeNotebook !== null) {
        if (!isValidNotebookBrowseState(msg.activeNotebook)) return false;
    }
    return true;
}

/**
 * Normalize an incoming `RpcLibraryState` after Cast wire deserialization.
 * Restores optional collections stripped or nulled across Android Chrome's
 * Cast bridge.
 */
export function normalizeLibraryState(state: RpcLibraryState): RpcLibraryState {
    if (!state.activeNotebook) {
        return {
            ...state,
            activeNotebook: state.activeNotebook ?? null,
        };
    }
    const nb = state.activeNotebook;
    return {
        ...state,
        activeNotebook: {
            ...nb,
            filter: nb.filter ?? {},
            availableTags: Array.isArray(nb.availableTags) ? nb.availableTags : [],
            jumpBuckets: Array.isArray(nb.jumpBuckets) ? nb.jumpBuckets : [],
            items: Array.isArray(nb.items) ? nb.items : [],
        },
    };
}

/**
 * Validate an `open-notebook` rpc-event payload at the cast boundary.
 * Only sender-relative routes are accepted — an absolute URL, scheme, or
 * protocol-relative href would let a cast device navigate the browser
 * off-app. Returns `null` when malformed (callers must drop it).
 */
export function parseOpenNotebookPayload(data: unknown): { href: string } | null {
    if (typeof data !== 'object' || data === null) return null;
    const href = (data as Record<string, unknown>).href;
    if (!isSenderRelativeHref(href)) return null;
    return { href };
}

export type LibraryBrowseAction =
    | 'list-notebooks'
    | 'open-notebook'
    | 'set-query'
    | 'open-note'
    | 'back';

export interface LibraryBrowseEventPayload {
    action: LibraryBrowseAction;
    notebookId?: string;
    href?: string;
    sort?: RpcLibrarySort;
    filter?: RpcLibraryFilter;
    offset?: number;
}

const VALID_BROWSE_ACTIONS: ReadonlySet<string> = new Set([
    'list-notebooks',
    'open-notebook',
    'set-query',
    'open-note',
    'back',
]);

/**
 * Validate a `library-browse` rpc-event payload from the receiver at the cast
 * boundary. Drops malformed actions, off-origin hrefs, invalid sort keys,
 * negative/non-integer offsets, and oversized strings.
 */
export function parseLibraryBrowsePayload(data: unknown): LibraryBrowseEventPayload | null {
    if (typeof data !== 'object' || data === null) return null;
    const raw = data as Record<string, unknown>;
    if (typeof raw.action !== 'string' || !VALID_BROWSE_ACTIONS.has(raw.action)) {
        return null;
    }
    const action = raw.action as LibraryBrowseAction;
    const out: LibraryBrowseEventPayload = { action };

    if (raw.notebookId !== undefined) {
        if (!isNonEmptyString(raw.notebookId)) return null;
        out.notebookId = raw.notebookId;
    }
    if (raw.href !== undefined) {
        if (!isSenderRelativeHref(raw.href)) return null;
        out.href = raw.href;
    }
    if (raw.sort !== undefined) {
        if (typeof raw.sort !== 'string' || !VALID_LIBRARY_SORTS.has(raw.sort)) return null;
        out.sort = raw.sort as RpcLibrarySort;
    }
    if (raw.offset !== undefined) {
        if (typeof raw.offset !== 'number' || !Number.isInteger(raw.offset) || raw.offset < 0) {
            return null;
        }
        out.offset = raw.offset;
    }
    if (raw.filter !== undefined) {
        if (typeof raw.filter !== 'object' || raw.filter === null || Array.isArray(raw.filter)) {
            return null;
        }
        const rf = raw.filter as Record<string, unknown>;
        const filter: RpcLibraryFilter = {};
        if (rf.runnableOnly !== undefined) {
            if (typeof rf.runnableOnly !== 'boolean') return null;
            filter.runnableOnly = rf.runnableOnly;
        }
        if (rf.tag !== undefined) {
            if (rf.tag === null) {
                filter.tag = null;
            } else if (isNonEmptyString(rf.tag)) {
                filter.tag = rf.tag;
            } else {
                return null;
            }
        }
        if (rf.jump !== undefined) {
            if (rf.jump === null) {
                filter.jump = null;
            } else if (isNonEmptyString(rf.jump)) {
                filter.jump = rf.jump;
            } else {
                return null;
            }
        }
        out.filter = filter;
    }

    if (action === 'open-notebook' && !out.notebookId && !out.href) return null;
    if (action === 'open-note' && !out.href) return null;

    return out;
}

/**
 * Periodic liveness heartbeat sent by the sender while a cast session is active.
 * Allows the receiver to detect when the sender's phone has slept or lost
 * background connectivity without tearing down the active TV workout display.
 */
export interface RpcHeartbeat {
    type: 'rpc-heartbeat';
    /** Sender epoch timestamp (ms) when the heartbeat was emitted */
    timestamp: number;
}

/** Structural guard for `RpcHeartbeat` messages arriving from the sender. */
export function isRpcHeartbeat(message: RpcMessage): message is RpcHeartbeat {
    if (typeof message !== 'object' || message === null) return false;
    const msg = message as RpcMessage & Record<string, unknown>;
    return msg.type === 'rpc-heartbeat' && typeof msg.timestamp === 'number';
}

export type CastReceiverTheme = 'dark' | 'light';

/**
 * Receiver display/configuration update pushed from the connected sender
 * (e.g. phone/desktop theme preference).
 */
export interface RpcReceiverSettings {
    type: 'rpc-receiver-settings';
    theme?: CastReceiverTheme;
}

/** Structural guard for `RpcReceiverSettings` messages arriving from the sender. */
export function isRpcReceiverSettings(message: RpcMessage): message is RpcReceiverSettings {
    if (typeof message !== 'object' || message === null) return false;
    const msg = message as RpcMessage & Record<string, unknown>;
    if (msg.type !== 'rpc-receiver-settings') return false;
    if (msg.theme !== undefined && msg.theme !== 'dark' && msg.theme !== 'light') {
        return false;
    }
    return true;
}

/**
 * Union of all RPC message types sent over the Cast transport.
 */
export type RpcMessage =
    | RpcStackUpdate
    | RpcOutputStatement
    | RpcEvent
    | RpcDispose
    | RpcWorkbenchUpdate
    | RpcClockSyncRequest
    | RpcClockSyncResponse
    | RpcClockSyncResult
    | RpcAnalyticsSummary
    | RpcAudio
    | RpcClockSnapshot
    | RpcLibraryState
    | RpcSessionFrame
    | RpcHeartbeat
    | RpcReceiverSettings;
