/**
 * activeRunStore — Single source of truth for active/pending/parked workout
 * runtimes, execution status, Chromecast subscription registry, and pre-run
 * user metric overrides.
 *
 * Replaces the retired 1,051-line `workbenchSessionStore` and separate
 * `runtimeStore` maps with one lightweight store (~130 LOC).
 */
import { create } from 'zustand';
import { MetricContainer, parseRemoteNoteId, type IMetric, type IScriptRuntime } from '@bitcobblers/wod-wiki-engine';
import type { UseRuntimeExecutionReturn } from '@bitcobblers/wod-wiki-engine/react';
import type { SubscriptionManager } from '@/hooks/useRuntimeTimer';
import type { ScriptBlock } from '@/components/Editor/types';
import type { ResultOrigin } from '@/types/storage';
import type { SaveNoteInput } from '@/services/persistence';
import type { CapturedRun } from '@/services/runCapture';

export type ActiveExecutionStatus = UseRuntimeExecutionReturn['status'];

export interface ActiveExecutionSnapshot {
  status: ActiveExecutionStatus;
  elapsedTime: number;
  stepCount: number;
  startTime?: number | null;
}

export interface PendingRuntime {
  block: ScriptBlock;
  snapshot?: SaveNoteInput;
  captured?: CapturedRun;
  noteId: string;
  origin?: ResultOrigin;
  returnTo?: string;
  scheduleItemId?: string;
  sessionDate?: string;
  /** Prior elapsed ms to restore when resuming an interrupted workout (WW-142). */
  resumeElapsedMs?: number;
  /** Original wall-clock start timestamp from the checkpoint (WW-142). */
  resumeStartedAt?: number;
  /** Execution state captured at checkpoint time (WW-142). */
  resumeStatus?: 'running' | 'paused';
  /** Completed Next transitions to replay on resume after reload (WW-184). */
  resumeAdvanceCount?: number;
  /** Per-completed-step elapsed durations (ms) from checkpoint (WW-142). */
  resumeStepDurationsMs?: number[];
  /** User-committed actual rep counts keyed by step/target (WW-142). */
  resumeStepActualReps?: Record<string, number>;
  /** Checkpoint partial session ID superseded once this resumed run saves (WW-199). */
  supersedesSessionId?: string;
  /** Existing session/result ID to continue under instead of minting a new result ID (WW-348/WW-349). */
  resumeSessionId?: string;
}

export interface ParkedRun {
  runtimeId: string;
  block: ScriptBlock;
  noteId: string;
  runtime: IScriptRuntime;
  captured?: CapturedRun;
  journalDate?: string;
  origin?: ResultOrigin;
  returnTo?: string;
  scheduleItemId?: string;
  sessionDate?: string;
}

export const pendingRuntimes = new Map<string, PendingRuntime>();
export const parkedRuns = new Map<string, ParkedRun>();
export const activeRuntimes = new Map<string, ScriptBlock>();

export function parkRun(run: ParkedRun): void {
  parkedRuns.set(run.runtimeId, run);
}

export function takeParkedRun(runtimeId: string): ParkedRun | undefined {
  const run = parkedRuns.get(runtimeId);
  if (run) parkedRuns.delete(runtimeId);
  return run;
}

export function peekParkedRun(runtimeId: string): ParkedRun | undefined {
  return parkedRuns.get(runtimeId);
}

export function findParkedRunByDate(journalDate: string): ParkedRun | undefined {
  for (const run of parkedRuns.values()) {
    if (run.journalDate === journalDate) return run;
  }
  return undefined;
}

export function clearParkedRun(runtimeId: string): void {
  parkedRuns.delete(runtimeId);
}

export interface HaltedRunMarker {
  sessionId: string;
  runtimeId?: string;
  noteId?: string;
  workoutTitle?: string;
  timestamp: number;
  elapsedMs?: number;
}

export interface LiveRunCheckpoint {
  sessionId: string;
  noteId?: string;
  blockId: string;
  blockVersion?: number;
  blockContentId?: string;
  blockContent?: string;
  blockDialect?: string;
  blockSport?: string;
  workoutTitle?: string;
  startedAt: number;
  lastCheckpointAt: number;
  elapsedMs: number;
  status: 'running' | 'paused';
  stepCount: number;
  /** Number of Next transitions past WaitingToStart at checkpoint time (WW-184). */
  advanceCount?: number;
  /** Per-completed-step elapsed durations (ms) in completion order (WW-142). */
  stepDurationsMs?: number[];
  /** User-committed actual rep counts keyed by `${stepIdx}:${targetIdx}` or `active:${targetIdx}` (WW-142). */
  stepActualReps?: Record<string, number>;
  returnTo?: string;
}

const HALTED_RUN_STORAGE_KEY = 'wodwiki:halted-run:v1';
const LIVE_RUN_CHECKPOINT_KEY = 'wodwiki:active-run-checkpoint:v1';

export function sameRunNoteId(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return true;
  if (a === b) return true;
  const pa = parseRemoteNoteId(a);
  const pb = parseRemoteNoteId(b);
  const ca = pa.isRemote ? pa.uuid : a;
  const cb = pb.isRemote ? pb.uuid : b;
  return ca === cb;
}

function getLocalStorageSafe(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return null;
}

function readLiveCheckpointFromStorage(): LiveRunCheckpoint | null {
  const storage = getLocalStorageSafe();
  if (!storage) return null;
  try {
    const raw = storage.getItem(LIVE_RUN_CHECKPOINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LiveRunCheckpoint>;
    if (typeof parsed.sessionId !== 'string' || !parsed.sessionId) return null;
    if (typeof parsed.blockId !== 'string' || !parsed.blockId) return null;
    if (typeof parsed.lastCheckpointAt !== 'number' || !Number.isFinite(parsed.lastCheckpointAt)) return null;
    return {
      sessionId: parsed.sessionId,
      ...(typeof parsed.noteId === 'string' ? { noteId: parsed.noteId } : {}),
      blockId: parsed.blockId,
      ...(typeof parsed.blockVersion === 'number' ? { blockVersion: parsed.blockVersion } : {}),
      ...(typeof parsed.blockContentId === 'string' ? { blockContentId: parsed.blockContentId } : {}),
      ...(typeof parsed.blockContent === 'string' ? { blockContent: parsed.blockContent } : {}),
      ...(typeof parsed.blockDialect === 'string' ? { blockDialect: parsed.blockDialect } : {}),
      ...(typeof parsed.blockSport === 'string' ? { blockSport: parsed.blockSport } : {}),
      ...(typeof parsed.workoutTitle === 'string' ? { workoutTitle: parsed.workoutTitle } : {}),
      startedAt: typeof parsed.startedAt === 'number' && Number.isFinite(parsed.startedAt) ? parsed.startedAt : parsed.lastCheckpointAt,
      lastCheckpointAt: parsed.lastCheckpointAt,
      elapsedMs: typeof parsed.elapsedMs === 'number' && Number.isFinite(parsed.elapsedMs) ? parsed.elapsedMs : 0,
      status: parsed.status === 'paused' ? 'paused' : 'running',
      stepCount: typeof parsed.stepCount === 'number' && Number.isFinite(parsed.stepCount) ? parsed.stepCount : 0,
      ...(typeof parsed.advanceCount === 'number' && Number.isFinite(parsed.advanceCount)
        ? { advanceCount: parsed.advanceCount }
        : {}),
      ...(Array.isArray(parsed.stepDurationsMs)
        ? {
            stepDurationsMs: parsed.stepDurationsMs.filter(
              (v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0,
            ),
          }
        : {}),
      ...(parsed.stepActualReps && typeof parsed.stepActualReps === 'object' && !Array.isArray(parsed.stepActualReps)
        ? {
            stepActualReps: Object.fromEntries(
              Object.entries(parsed.stepActualReps).filter(
                ([, v]) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0,
              ),
            ),
          }
        : {}),
      ...(typeof parsed.returnTo === 'string' ? { returnTo: parsed.returnTo } : {}),
    };
  } catch {
    return null;
  }
}

function writeLiveCheckpointToStorage(checkpoint: LiveRunCheckpoint): void {
  const storage = getLocalStorageSafe();
  if (!storage) return;
  try {
    storage.setItem(LIVE_RUN_CHECKPOINT_KEY, JSON.stringify(checkpoint));
  } catch {
    // Ignore quota / security errors
  }
}

function removeLiveCheckpointFromStorage(): void {
  const storage = getLocalStorageSafe();
  if (!storage) return;
  try {
    storage.removeItem(LIVE_RUN_CHECKPOINT_KEY);
  } catch {
    // Ignore storage errors
  }
}

function getSessionStorageSafe(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return null;
}

function readHaltedRunFromStorage(): HaltedRunMarker | null {
  const storage = getSessionStorageSafe();
  if (!storage) return null;
  try {
    const raw = storage.getItem(HALTED_RUN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HaltedRunMarker>;
    if (typeof parsed.sessionId !== 'string' || !parsed.sessionId) return null;
    if (typeof parsed.timestamp !== 'number' || !Number.isFinite(parsed.timestamp)) return null;
    return {
      sessionId: parsed.sessionId,
      ...(typeof parsed.runtimeId === 'string' ? { runtimeId: parsed.runtimeId } : {}),
      ...(typeof parsed.noteId === 'string' ? { noteId: parsed.noteId } : {}),
      ...(typeof parsed.workoutTitle === 'string' ? { workoutTitle: parsed.workoutTitle } : {}),
      timestamp: parsed.timestamp,
      ...(typeof parsed.elapsedMs === 'number' && Number.isFinite(parsed.elapsedMs)
        ? { elapsedMs: parsed.elapsedMs }
        : {}),
    };
  } catch {
    return null;
  }
}

function writeHaltedRunToStorage(marker: HaltedRunMarker): void {
  const storage = getSessionStorageSafe();
  if (!storage) return;
  try {
    storage.setItem(HALTED_RUN_STORAGE_KEY, JSON.stringify(marker));
  } catch {
    // Ignore quota / security errors
  }
}

function removeHaltedRunFromStorage(): void {
  const storage = getSessionStorageSafe();
  if (!storage) return;
  try {
    storage.removeItem(HALTED_RUN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface ActiveRunState {
  runtime: IScriptRuntime | null;
  activeNoteId: string | null;
  activeSessionId: string | null;
  haltedRun: HaltedRunMarker | null;
  liveCheckpoint: LiveRunCheckpoint | null;
  subscriptionManager: SubscriptionManager | null;
  execution: ActiveExecutionSnapshot;
  userOutputOverrides: Map<string, MetricContainer>;
  /** Number of mounted shell-level GlobalHaltedRunBar instances (suppresses duplicate inline notices). */
  globalHaltedBarCount: number;
  /** Registered handler from the live RuntimeTimerPanel to pause and persist a checkpoint before leaving `/run/:id`. */
  pauseAndCheckpointActiveRun: ((overrideReturnTo?: string) => LiveRunCheckpoint | null) | null;

  setRuntime: (runtime: IScriptRuntime | null, activeNoteId?: string | null) => void;
  setActiveSessionMeta: (sessionId: string | null, noteId?: string | null) => void;
  setHaltedRun: (marker: HaltedRunMarker | null) => void;
  setLiveCheckpoint: (checkpoint: LiveRunCheckpoint | null) => void;
  setSubscriptionManager: (manager: SubscriptionManager | null) => void;
  setExecution: (execution: Partial<ActiveExecutionSnapshot> & Pick<ActiveExecutionSnapshot, 'status'>) => void;
  resetExecution: () => void;
  setUserOverride: (blockKey: string, metrics: MetricContainer | IMetric[]) => void;
  clearUserOverride: (blockKey: string) => void;
  registerGlobalHaltedBar: () => () => void;
  setPauseAndCheckpointHandler: (
    handler: ((overrideReturnTo?: string) => LiveRunCheckpoint | null) | null,
  ) => void;
}

const IDLE_EXECUTION: ActiveExecutionSnapshot = {
  status: 'idle',
  elapsedTime: 0,
  stepCount: 0,
  startTime: null,
};

export const useActiveRunStore = create<ActiveRunState>((set) => ({
  runtime: null,
  activeNoteId: null,
  activeSessionId: null,
  haltedRun: readHaltedRunFromStorage(),
  liveCheckpoint: readLiveCheckpointFromStorage(),
  subscriptionManager: null,
  execution: IDLE_EXECUTION,
  userOutputOverrides: new Map<string, MetricContainer>(),
  globalHaltedBarCount: 0,
  pauseAndCheckpointActiveRun: null,

  setRuntime: (runtime, activeNoteId = null) =>
    set((state) => ({
      runtime,
      activeNoteId: activeNoteId ?? (runtime ? state.activeNoteId : null),
      ...(runtime === null ? { execution: IDLE_EXECUTION } : {}),
    })),

  setActiveSessionMeta: (activeSessionId, activeNoteId = null) =>
    set(() => ({
      activeSessionId,
      activeNoteId,
    })),

  setHaltedRun: (haltedRun) => set({ haltedRun }),

  setLiveCheckpoint: (liveCheckpoint) => set({ liveCheckpoint }),

  setSubscriptionManager: (subscriptionManager) => set({ subscriptionManager }),

  setExecution: (next) =>
    set((state) => ({
      execution: {
        ...state.execution,
        ...next,
      },
    })),

  resetExecution: () => set({ execution: IDLE_EXECUTION }),

  setUserOverride: (blockKey, metrics) =>
    set((state) => {
      const next = new Map(state.userOutputOverrides);
      const container =
        metrics instanceof MetricContainer
          ? metrics
          : MetricContainer.from(metrics, blockKey);
      next.set(blockKey, container);
      return { userOutputOverrides: next };
    }),

  clearUserOverride: (blockKey) =>
    set((state) => {
      if (!state.userOutputOverrides.has(blockKey)) return state;
      const next = new Map(state.userOutputOverrides);
      next.delete(blockKey);
      return { userOutputOverrides: next };
    }),

  registerGlobalHaltedBar: () => {
    set((state) => ({ globalHaltedBarCount: state.globalHaltedBarCount + 1 }));
    let released = false;
    return () => {
      if (released) return;
      released = true;
      set((state) => ({ globalHaltedBarCount: Math.max(0, state.globalHaltedBarCount - 1) }));
    };
  },

  setPauseAndCheckpointHandler: (pauseAndCheckpointActiveRun) =>
    set({ pauseAndCheckpointActiveRun }),
}));

export function recordHaltedRun(marker: HaltedRunMarker): void {
  writeHaltedRunToStorage(marker);
  useActiveRunStore.getState().setHaltedRun(marker);
}

export function getHaltedRun(noteId?: string | null): HaltedRunMarker | null {
  const stored = readHaltedRunFromStorage() ?? useActiveRunStore.getState().haltedRun;
  if (!stored) return null;
  if (!sameRunNoteId(noteId, stored.noteId)) {
    return null;
  }
  return stored;
}

export function clearHaltedRun(sessionId?: string): void {
  const current = readHaltedRunFromStorage() ?? useActiveRunStore.getState().haltedRun;
  if (sessionId && current && current.sessionId !== sessionId) {
    return;
  }
  removeHaltedRunFromStorage();
  useActiveRunStore.getState().setHaltedRun(null);
}

export function saveLiveRunCheckpoint(checkpoint: LiveRunCheckpoint): void {
  writeLiveCheckpointToStorage(checkpoint);
  useActiveRunStore.getState().setLiveCheckpoint(checkpoint);
}

export function getLiveRunCheckpoint(noteId?: string | null): LiveRunCheckpoint | null {
  const stored = readLiveCheckpointFromStorage() ?? useActiveRunStore.getState().liveCheckpoint;
  if (!stored) return null;
  if (!sameRunNoteId(noteId, stored.noteId)) {
    return null;
  }
  return stored;
}

export function clearLiveRunCheckpoint(sessionId?: string): void {
  const current = readLiveCheckpointFromStorage() ?? useActiveRunStore.getState().liveCheckpoint;
  if (sessionId && current && current.sessionId !== sessionId) {
    return;
  }
  removeLiveCheckpointFromStorage();
  useActiveRunStore.getState().setLiveCheckpoint(null);
}
