/**
 * Declarative Runtime Scenario types.
 *
 * Pure and DOM-free: shared by Vitest auto-discovered `.md` fixtures
 * (`packages/lang/tests/fixtures/runtime/*.md`), CLI tools, and the
 * Storybook Runtime Scenario Builder & Runner.
 */

import type { ICodeStatement, IOutputStatement } from '@bitcobblers/wod-wiki-core';
import type {
  ProjectedSecondaryTimer,
  SessionExecutionStatus,
  SessionVisualPolarity,
} from '../runtime/projection/SessionClockProjection';
import type { LiveSessionTelemetryFrame } from '../runtime/projection/LiveSessionTelemetry';
import type { TimerDirection } from '../runtime/memory/MemoryTypes';

export type RuntimeScenarioAction =
  | { kind: 'start' }
  | { kind: 'next' }
  | { kind: 'tick'; ms: number }
  | { kind: 'advance'; ms: number }
  | { kind: 'event'; name: string; data?: Record<string, unknown> };

export interface RoundExpectation {
  blockType?: string;
  current: number;
  total?: number;
}

export interface RuntimeStepExpectation {
  /** Exact stack depth (0 = session completed). */
  depth?: number;
  /** Ordered blockType chain from root to leaf, e.g. ['SessionRoot', 'EMOM', 'Effort']. */
  stack?: string[];
  /** Top-of-stack blockType, or 'none' when stack is empty. */
  top?: string;
  /** Round counter check on a specific blockType (or first block with round memory). */
  round?: RoundExpectation;
  /** Projected visual polarity from SessionClockProjection. */
  polarity?: SessionVisualPolarity;
  /** Session execution status ('idle' | 'running' | 'paused' | 'completed'). */
  status?: SessionExecutionStatus;
  /** Cumulative elapsed clock time (ms) since session start. */
  clockMs?: number;
  /** Minimum number of outputs emitted during this step. */
  outputsAdded?: number;
  /** Assert a popped block or system pop output in this step carried this completionReason. */
  popReason?: string;
}

export interface RuntimeScenarioStep {
  action: RuntimeScenarioAction;
  /** Optional human-readable commentary for collaborative review. */
  note?: string;
  /** Optional assertions evaluated against the frozen snapshot after this step. */
  expect?: RuntimeStepExpectation;
}

export interface RuntimeScenario {
  title: string;
  description?: string;
  sport?: string;
  script: string;
  steps: RuntimeScenarioStep[];
}

export interface FrozenTimerState {
  direction: TimerDirection;
  elapsedMs: number;
  durationMs?: number;
  paused: boolean;
  polarity?: string;
}

export interface FrozenBlockSnapshot {
  key: string;
  blockType: string;
  label: string;
  sourceIds: readonly number[];
  isComplete: boolean;
  completionReason?: string;
  round?: { current: number; total?: number };
  timer?: FrozenTimerState;
  displayMetrics: string[];
}

export interface FrozenOutputSnapshot {
  id: string;
  outputType: string;
  sourceBlockKey: string;
  elapsedMs: number;
  metrics: string[];
  completionReason?: string;
  popReason?: string;
}

export interface FrozenClockFrame {
  mainLabel: string;
  subLabels?: string[];
  displayMs: number;
  direction: TimerDirection;
  durationMs?: number;
  polarity: SessionVisualPolarity;
  status: SessionExecutionStatus;
  sessionElapsedMs: number;
  secondaryTimers: readonly ProjectedSecondaryTimer[];
  upNext: string | null;
}

export interface StepExpectationDiff {
  field: keyof RuntimeStepExpectation;
  expected: string;
  actual: string;
}

export interface RuntimeStepSnapshot {
  stepIndex: number;
  action: RuntimeScenarioAction;
  note?: string;
  /** Elapsed MockClock time (ms) since scenario start. */
  clockMs: number;
  depth: number;
  /** Ordered root -> leaf (index 0 = SessionRoot, last = active leaf). */
  stack: FrozenBlockSnapshot[];
  /** Blocks present in this step that were not in the previous step. */
  pushedBlocks: FrozenBlockSnapshot[];
  /** Blocks present in the previous step that are no longer on the stack. */
  poppedBlocks: FrozenBlockSnapshot[];
  clockFrame: FrozenClockFrame;
  /** Outputs emitted during this step only. */
  outputsAdded: FrozenOutputSnapshot[];
  /** Total cumulative outputs emitted up to and including this step. */
  totalOutputs: number;
  /** Raw cumulative IOutputStatement records up to this step (for UI OutputStatementsTable & WQL). */
  rawOutputs: readonly IOutputStatement[];
  /** Projected live summary metrics and round splits at this step. */
  telemetry: LiveSessionTelemetryFrame;
  expect?: RuntimeStepExpectation;
  diffs: StepExpectationDiff[];
  status: 'pass' | 'fail' | 'unchecked';
}

export interface ParsedStatementSummary {
  line: number;
  raw: string;
  metrics: string[];
}

export interface RuntimeScenarioResult {
  scenario: RuntimeScenario;
  parseErrors: Array<{ line: number; message: string }>;
  parsedStatements: ParsedStatementSummary[];
  /** Full compiled ICodeStatement objects for rich UI StatementStrip rendering. */
  statements: readonly ICodeStatement[];
  steps: RuntimeStepSnapshot[];
  status: 'pass' | 'fail';
  passedChecks: number;
  failedChecks: number;
}
