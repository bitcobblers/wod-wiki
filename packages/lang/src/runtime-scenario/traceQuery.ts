/**
 * Runtime/Developer-Time Analytics Trace Query & Assertion Language.
 *
 * Pure and DOM-free: wraps a scenario's output statements, step snapshots,
 * finalized analytics, and live telemetry in a composable, fluent query &
 * assertion API (`RuntimeTrace` / `TraceSelection`), plus a compact string
 * assertion parser usable directly in `.md` runtime scenario fixtures.
 */

import {
  MetricType,
  type IMetric,
  type IOutputStatement,
  type MetricOrigin,
  type OutputStatementType,
} from '@bitcobblers/wod-wiki-core';
import { isStructuralContainerBlockType } from '../metrics/presentation/labelFormatting';
import type { LiveSessionTelemetryFrame } from '../runtime/projection/LiveSessionTelemetry';
import type { TimeSpan } from '../runtime/models/TimeSpan';
import type { RuntimeStepSnapshot } from './types';

// =============================================================================
// Public Types
// =============================================================================

export type TraceMetricOrigin = MetricOrigin | 'calculated';

export interface MetricFilter {
  /** Match metric `type` (or `metricType`). Case-insensitive string match. */
  type?: MetricType | string | readonly (MetricType | string)[];
  /**
   * Match metric `origin`. Supports `'calculated'` as an alias for
   * `'analyzed' | 'analyzed-estimated'`.
   */
  origin?: TraceMetricOrigin | readonly TraceMetricOrigin[];
  /** Exact value match (compares numeric value when both are numbers, else string/deep). */
  value?: unknown;
  /** Approximate numeric match (default tolerance: 0.1). */
  approx?: { target: number; tolerance?: number };
  /** Numeric bounds. */
  min?: number;
  max?: number;
  gt?: number;
  gte?: number;
  lt?: number;
  lte?: number;
  /** Match metric unit (case-insensitive, checks `m.unit` or `{ amount, unit/units }`). */
  unit?: string;
  /** Match metric `image` string or regex. */
  image?: string | RegExp;
  /** For `MetricType.Diagnostic`, require `metadata.missing` to include this dependency. */
  diagnosticMissing?: string;
  /** For `MetricType.Diagnostic`, match `metadata.target` or `image`. */
  diagnosticTarget?: string;
  /** For `MetricType.Diagnostic`, match `metadata.code`, `metadata.target`, or `value`. */
  diagnosticCode?: string;
}

export interface OutputFilter {
  /** Filter by `outputType` (`segment | analytics | system | compiler | event | ...`). */
  outputType?: OutputStatementType | readonly OutputStatementType[];
  /** Filter by `blockType` (case-insensitive). */
  blockType?: string | readonly string[];
  /** Filter by `completionReason` (exact match). */
  completionReason?: string | readonly string[];
  /** Explicit container filter (`true` = containers only, `false` = non-containers only). */
  isContainer?: boolean;
  /** Exclude structural containers (`SessionRoot`, `EMOM`, `AMRAP`, `Rounds`, `WaitingToStart`). */
  leafOnly?: boolean;
  /** Filter by `CurrentRound` metric value on the statement. */
  round?: number;
  /** Filter by `Effort` metric name/value/slug (case-insensitive substring or RegExp). */
  effort?: string | RegExp;
  /** Require at least one metric of this type. */
  hasMetric?: MetricType | string;
  /** Require at least one metric matching this filter. */
  metric?: MetricFilter;
  /** Elapsed ms bounds (from `MetricType.Elapsed` or `timeSpan`). */
  minElapsedMs?: number;
  maxElapsedMs?: number;
  /** Total wall-clock ms bounds (from `MetricType.Total`). */
  minTotalMs?: number;
  maxTotalMs?: number;
  /** Span count bounds (from `MetricType.Spans`). */
  minSpans?: number;
  maxSpans?: number;
  /** For `outputType: 'analytics'`, match the summary label (`MetricType.Label`). */
  summaryName?: string | RegExp;
}

export interface ExtractedMetricRecord {
  readonly statement: IOutputStatement;
  readonly metric: IMetric;
  readonly outputType: OutputStatementType;
  readonly blockType?: string;
  readonly completionReason?: string;
  readonly round?: number;
  readonly effort?: string;
  readonly numericValue?: number;
  readonly unit?: string;
}

export interface AnalyticsSummaryRow {
  readonly statement: IOutputStatement;
  readonly name: string;
  readonly metricType: string;
  readonly value: number;
  readonly unit?: string;
  readonly origin: MetricOrigin;
  readonly metadata?: Record<string, unknown>;
}

export interface DiagnosticRecord {
  readonly statement: IOutputStatement;
  readonly metric: IMetric;
  readonly target?: string;
  readonly code?: string;
  readonly missing: readonly string[];
  readonly expression?: string;
  readonly sourceLayer?: string;
  readonly sourceSlug?: string;
  readonly message: string;
}

export interface InvariantViolation {
  readonly code:
    | 'NO_DUPLICATE_OUTPUT_IDS'
    | 'NON_NEGATIVE_SPANS'
    | 'NON_NEGATIVE_TIMING_METRICS'
    | 'LEAF_IN_ROUND_HAS_CURRENT_ROUND'
    | 'FINALIZE_IDEMPOTENT'
    | 'NO_ORPHAN_SEGMENT_BLOCK_KEYS';
  readonly message: string;
  readonly statementId?: number;
  readonly sourceBlockKey?: string;
}

export interface TraceAssertionResult {
  readonly expression: string;
  readonly passed: boolean;
  readonly expected: string;
  readonly actual: string;
}

export interface CreateRuntimeTraceOptions {
  outputs: readonly IOutputStatement[];
  steps?: readonly RuntimeStepSnapshot[];
  finalizedAnalytics?: readonly IOutputStatement[];
  telemetry?: LiveSessionTelemetryFrame;
  finalizeIdempotent?: boolean;
}

// =============================================================================
// Internal Metric Extraction Helpers
// =============================================================================

const ROUND_CONTAINER_BLOCK_TYPES = new Set(['emom', 'amrap', 'rounds', 'tabata']);
const CALCULATED_ORIGINS = new Set<string>(['analyzed', 'analyzed-estimated']);

function toArray<T>(val: T | readonly T[]): readonly T[] {
  return Array.isArray(val) ? (val as readonly T[]) : [val as T];
}

function getAllMetrics(stmt: IOutputStatement): readonly IMetric[] {
  if (!stmt.metrics) return [];
  if (Array.isArray(stmt.metrics.rawMetrics)) return stmt.metrics.rawMetrics;
  return [...stmt.metrics];
}

export function extractNumericValue(metric: IMetric): number | undefined {
  const val = metric.value;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.amount === 'number' && Number.isFinite(obj.amount)) return obj.amount;
    if (typeof obj.current === 'number' && Number.isFinite(obj.current)) return obj.current;
    if (typeof obj.total === 'number' && Number.isFinite(obj.total)) return obj.total;
    if (typeof obj.value === 'number' && Number.isFinite(obj.value)) return obj.value;
  }
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

export function extractUnit(metric: IMetric): string | undefined {
  if (typeof metric.unit === 'string' && metric.unit.length > 0) return metric.unit;
  const val = metric.value;
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.unit === 'string' && obj.unit.length > 0) return obj.unit;
    if (typeof obj.units === 'string' && obj.units.length > 0) return obj.units;
  }
  return undefined;
}

function extractRoundNumber(stmt: IOutputStatement): number | undefined {
  const m = getAllMetrics(stmt).find((x) => x.type === MetricType.CurrentRound);
  if (!m) return undefined;
  return extractNumericValue(m);
}

function extractEffortLabel(stmt: IOutputStatement): string | undefined {
  const metrics = getAllMetrics(stmt);
  const effortMetric = metrics.find((x) => x.type === MetricType.Effort);
  if (effortMetric) {
    if (typeof effortMetric.value === 'string' && effortMetric.value.trim()) {
      return effortMetric.value.trim();
    }
    if (typeof effortMetric.image === 'string' && effortMetric.image.trim()) {
      return effortMetric.image.trim();
    }
  }
  return undefined;
}

function extractElapsedMs(stmt: IOutputStatement): number | undefined {
  const m = getAllMetrics(stmt).find((x) => x.type === MetricType.Elapsed);
  if (m) {
    const n = extractNumericValue(m);
    if (n !== undefined) return n;
  }
  if (stmt.timeSpan && typeof stmt.timeSpan.ended === 'number') {
    return stmt.timeSpan.ended - stmt.timeSpan.started;
  }
  return undefined;
}

function extractTotalMs(stmt: IOutputStatement): number | undefined {
  const m = getAllMetrics(stmt).find((x) => x.type === MetricType.Total);
  return m ? extractNumericValue(m) : undefined;
}

function extractSpans(stmt: IOutputStatement): readonly TimeSpan[] {
  const m = getAllMetrics(stmt).find((x) => x.type === MetricType.Spans);
  if (!m || !Array.isArray(m.value)) return [];
  return m.value as readonly TimeSpan[];
}

function isContainerStatement(stmt: IOutputStatement): boolean {
  if (stmt.isContainer === true) return true;
  if (stmt.sourceBlockKey === 'waiting-to-start') return true;
  if (!stmt.blockType) return false;
  if (stmt.blockType === 'WaitingToStart') return true;
  return isStructuralContainerBlockType(stmt.blockType);
}

function extractSummaryRow(stmt: IOutputStatement): AnalyticsSummaryRow | undefined {
  if (stmt.outputType !== 'analytics') return undefined;
  const metrics = getAllMetrics(stmt);
  const labelMetric = metrics.find((m) => m.type === MetricType.Label);
  const valueMetric = metrics.find((m) => m.type !== MetricType.Label);
  if (!valueMetric) return undefined;
  const numVal = extractNumericValue(valueMetric);
  if (numVal === undefined) return undefined;
  const name =
    typeof labelMetric?.value === 'string'
      ? labelMetric.value
      : typeof labelMetric?.image === 'string'
        ? labelMetric.image
        : String(valueMetric.type);
  return {
    statement: stmt,
    name,
    metricType: String(valueMetric.type),
    value: numVal,
    unit: extractUnit(valueMetric),
    origin: valueMetric.origin,
    ...(valueMetric.metadata ? { metadata: valueMetric.metadata } : {}),
  };
}

function extractDiagnosticRecord(stmt: IOutputStatement, metric: IMetric): DiagnosticRecord {
  const meta = metric.metadata && typeof metric.metadata === 'object' ? metric.metadata : {};
  const target = typeof meta.target === 'string' ? meta.target : undefined;
  const code = typeof meta.code === 'string' ? meta.code : target;
  const missing = Array.isArray(meta.missing)
    ? meta.missing.filter((x): x is string => typeof x === 'string')
    : [];
  const expression = typeof meta.expression === 'string' ? meta.expression : undefined;
  const sourceLayer = typeof meta.sourceLayer === 'string' ? meta.sourceLayer : undefined;
  const sourceSlug = typeof meta.sourceSlug === 'string' ? meta.sourceSlug : undefined;
  const message =
    typeof metric.image === 'string' && metric.image
      ? metric.image
      : typeof metric.value === 'string'
        ? metric.value
        : target
          ? `Diagnostic(${target})`
          : 'Diagnostic';
  return {
    statement: stmt,
    metric,
    ...(target ? { target } : {}),
    ...(code ? { code } : {}),
    missing,
    ...(expression ? { expression } : {}),
    ...(sourceLayer ? { sourceLayer } : {}),
    ...(sourceSlug ? { sourceSlug } : {}),
    message,
  };
}

function matchesOrigin(actual: MetricOrigin, expected: TraceMetricOrigin | readonly TraceMetricOrigin[]): boolean {
  const list = toArray(expected);
  return list.some((e) => {
    if (e === 'calculated') return CALCULATED_ORIGINS.has(actual);
    return actual === e;
  });
}

function matchesMetricFilter(metric: IMetric, filter: MetricFilter): boolean {
  if (filter.type !== undefined) {
    const types = toArray(filter.type).map((t) => String(t).toLowerCase());
    const mType = String(metric.type).toLowerCase();
    const mAlt = metric.metricType ? String(metric.metricType).toLowerCase() : '';
    if (!types.includes(mType) && (!mAlt || !types.includes(mAlt))) {
      return false;
    }
  }

  if (filter.origin !== undefined && !matchesOrigin(metric.origin, filter.origin)) {
    return false;
  }

  if (filter.unit !== undefined) {
    const u = extractUnit(metric);
    if (!u || u.toLowerCase() !== filter.unit.toLowerCase()) return false;
  }

  if (filter.image !== undefined) {
    const img = metric.image ?? '';
    if (filter.image instanceof RegExp) {
      if (!filter.image.test(img)) return false;
    } else if (!img.toLowerCase().includes(filter.image.toLowerCase())) {
      return false;
    }
  }

  const numVal = extractNumericValue(metric);

  if (filter.value !== undefined) {
    if (typeof filter.value === 'number') {
      if (numVal === undefined || numVal !== filter.value) return false;
    } else if (typeof filter.value === 'string') {
      const strVal =
        typeof metric.value === 'string'
          ? metric.value
          : typeof metric.image === 'string'
            ? metric.image
            : String(metric.value ?? '');
      if (strVal.toLowerCase() !== filter.value.toLowerCase()) return false;
    } else if (metric.value !== filter.value) {
      return false;
    }
  }

  if (filter.approx !== undefined) {
    const tol = filter.approx.tolerance ?? 0.1;
    if (numVal === undefined || Math.abs(numVal - filter.approx.target) > tol) return false;
  }

  if (filter.min !== undefined && (numVal === undefined || numVal < filter.min)) return false;
  if (filter.max !== undefined && (numVal === undefined || numVal > filter.max)) return false;
  if (filter.gte !== undefined && (numVal === undefined || numVal < filter.gte)) return false;
  if (filter.lte !== undefined && (numVal === undefined || numVal > filter.lte)) return false;
  if (filter.gt !== undefined && (numVal === undefined || numVal <= filter.gt)) return false;
  if (filter.lt !== undefined && (numVal === undefined || numVal >= filter.lt)) return false;

  if (filter.diagnosticMissing !== undefined) {
    if (metric.type !== MetricType.Diagnostic) return false;
    const meta = metric.metadata && typeof metric.metadata === 'object' ? metric.metadata : {};
    const missing = Array.isArray(meta.missing) ? meta.missing : [];
    if (!missing.some((x) => typeof x === 'string' && x.toLowerCase() === filter.diagnosticMissing!.toLowerCase())) {
      return false;
    }
  }

  if (filter.diagnosticTarget !== undefined) {
    if (metric.type !== MetricType.Diagnostic) return false;
    const meta = metric.metadata && typeof metric.metadata === 'object' ? metric.metadata : {};
    const target = typeof meta.target === 'string' ? meta.target : metric.image ?? '';
    if (target.toLowerCase() !== filter.diagnosticTarget.toLowerCase()) return false;
  }

  if (filter.diagnosticCode !== undefined) {
    if (metric.type !== MetricType.Diagnostic) return false;
    const meta = metric.metadata && typeof metric.metadata === 'object' ? metric.metadata : {};
    const candidates = [meta.code, meta.target, metric.value, metric.image]
      .filter((x): x is string => typeof x === 'string')
      .map((s) => s.toLowerCase());
    if (!candidates.includes(filter.diagnosticCode.toLowerCase())) return false;
  }

  return true;
}

function matchesOutputFilter(stmt: IOutputStatement, filter: OutputFilter): boolean {
  if (filter.outputType !== undefined) {
    const types = toArray(filter.outputType);
    if (!types.includes(stmt.outputType)) return false;
  }

  if (filter.blockType !== undefined) {
    const types = toArray(filter.blockType).map((t) => t.toLowerCase());
    const actual = (stmt.blockType ?? '').toLowerCase();
    if (!types.includes(actual)) return false;
  }

  if (filter.completionReason !== undefined) {
    const reasons = toArray(filter.completionReason);
    if (!stmt.completionReason || !reasons.includes(stmt.completionReason)) return false;
  }

  if (filter.isContainer !== undefined) {
    if (isContainerStatement(stmt) !== filter.isContainer) return false;
  }

  if (filter.leafOnly === true) {
    if (isContainerStatement(stmt)) return false;
  }

  if (filter.round !== undefined) {
    if (extractRoundNumber(stmt) !== filter.round) return false;
  }

  if (filter.effort !== undefined) {
    const effort = extractEffortLabel(stmt);
    if (!effort) return false;
    if (filter.effort instanceof RegExp) {
      if (!filter.effort.test(effort)) return false;
    } else if (!effort.toLowerCase().includes(filter.effort.toLowerCase())) {
      return false;
    }
  }

  if (filter.hasMetric !== undefined) {
    const target = String(filter.hasMetric).toLowerCase();
    const has = getAllMetrics(stmt).some(
      (m) =>
        String(m.type).toLowerCase() === target ||
        (m.metricType !== undefined && String(m.metricType).toLowerCase() === target),
    );
    if (!has) return false;
  }

  if (filter.metric !== undefined) {
    if (!getAllMetrics(stmt).some((m) => matchesMetricFilter(m, filter.metric!))) {
      return false;
    }
  }

  if (filter.minElapsedMs !== undefined || filter.maxElapsedMs !== undefined) {
    const elapsed = extractElapsedMs(stmt);
    if (elapsed === undefined) return false;
    if (filter.minElapsedMs !== undefined && elapsed < filter.minElapsedMs) return false;
    if (filter.maxElapsedMs !== undefined && elapsed > filter.maxElapsedMs) return false;
  }

  if (filter.minTotalMs !== undefined || filter.maxTotalMs !== undefined) {
    const total = extractTotalMs(stmt);
    if (total === undefined) return false;
    if (filter.minTotalMs !== undefined && total < filter.minTotalMs) return false;
    if (filter.maxTotalMs !== undefined && total > filter.maxTotalMs) return false;
  }

  if (filter.minSpans !== undefined || filter.maxSpans !== undefined) {
    const count = extractSpans(stmt).length;
    if (filter.minSpans !== undefined && count < filter.minSpans) return false;
    if (filter.maxSpans !== undefined && count > filter.maxSpans) return false;
  }

  if (filter.summaryName !== undefined) {
    const row = extractSummaryRow(stmt);
    if (!row) return false;
    if (filter.summaryName instanceof RegExp) {
      if (!filter.summaryName.test(row.name)) return false;
    } else if (
      row.name.toLowerCase() !== filter.summaryName.toLowerCase() &&
      row.metricType.toLowerCase() !== filter.summaryName.toLowerCase()
    ) {
      return false;
    }
  }

  return true;
}

// =============================================================================
// TraceSelection (Composable Chainable Query & Assertion Builder)
// =============================================================================

export class TraceSelection {
  private readonly statements: readonly IOutputStatement[];

  constructor(statements: readonly IOutputStatement[]) {
    this.statements = statements;
  }

  where(filter: OutputFilter): TraceSelection {
    return new TraceSelection(this.statements.filter((s) => matchesOutputFilter(s, filter)));
  }

  outputType(...types: OutputStatementType[]): TraceSelection {
    return this.where({ outputType: types });
  }

  blockType(...types: string[]): TraceSelection {
    return this.where({ blockType: types });
  }

  completionReason(...reasons: string[]): TraceSelection {
    return this.where({ completionReason: reasons });
  }

  leafOnly(): TraceSelection {
    return this.where({ leafOnly: true });
  }

  round(roundNumber: number): TraceSelection {
    return this.where({ round: roundNumber });
  }

  effort(nameOrPattern: string | RegExp): TraceSelection {
    return this.where({ effort: nameOrPattern });
  }

  hasMetric(type: MetricType | string, filter?: Omit<MetricFilter, 'type'>): TraceSelection {
    return this.where({ metric: { type, ...filter } });
  }

  withElapsed(bounds: { min?: number; max?: number; exact?: number }): TraceSelection {
    return this.where({
      minElapsedMs: bounds.exact ?? bounds.min,
      maxElapsedMs: bounds.exact ?? bounds.max,
    });
  }

  withSpans(bounds: { min?: number; max?: number; exact?: number }): TraceSelection {
    return this.where({
      minSpans: bounds.exact ?? bounds.min,
      maxSpans: bounds.exact ?? bounds.max,
    });
  }

  summary(nameOrPattern: string | RegExp): TraceSelection {
    return this.where({ outputType: 'analytics', summaryName: nameOrPattern });
  }

  all(): readonly IOutputStatement[] {
    return this.statements;
  }

  first(): IOutputStatement | undefined {
    return this.statements[0];
  }

  last(): IOutputStatement | undefined {
    return this.statements[this.statements.length - 1];
  }

  at(index: number): IOutputStatement | undefined {
    return this.statements[index];
  }

  count(): number {
    return this.statements.length;
  }

  metrics(filter?: MetricFilter): ExtractedMetricRecord[] {
    const records: ExtractedMetricRecord[] = [];
    for (const stmt of this.statements) {
      const round = extractRoundNumber(stmt);
      const effort = extractEffortLabel(stmt);
      for (const m of getAllMetrics(stmt)) {
        if (filter && !matchesMetricFilter(m, filter)) continue;
        records.push({
          statement: stmt,
          metric: m,
          outputType: stmt.outputType,
          ...(stmt.blockType ? { blockType: stmt.blockType } : {}),
          ...(stmt.completionReason ? { completionReason: stmt.completionReason } : {}),
          ...(round !== undefined ? { round } : {}),
          ...(effort ? { effort } : {}),
          numericValue: extractNumericValue(m),
          unit: extractUnit(m),
        });
      }
    }
    return records;
  }

  metricValues(type: MetricType | string, filter?: Omit<MetricFilter, 'type'>): number[] {
    return this.metrics({ type, ...filter })
      .map((r) => r.numericValue)
      .filter((v): v is number => v !== undefined);
  }

  sum(type: MetricType | string, filter?: Omit<MetricFilter, 'type'>): number {
    return this.metricValues(type, filter).reduce((acc, n) => acc + n, 0);
  }

  diagnostics(): DiagnosticRecord[] {
    const out: DiagnosticRecord[] = [];
    for (const stmt of this.statements) {
      for (const m of getAllMetrics(stmt)) {
        if (m.type === MetricType.Diagnostic) {
          out.push(extractDiagnosticRecord(stmt, m));
        }
      }
    }
    return out;
  }

  summaries(): AnalyticsSummaryRow[] {
    const out: AnalyticsSummaryRow[] = [];
    for (const stmt of this.statements) {
      const row = extractSummaryRow(stmt);
      if (row) out.push(row);
    }
    return out;
  }

  expectCount(expected: number | { min?: number; max?: number }): this {
    const actual = this.statements.length;
    if (typeof expected === 'number') {
      if (actual !== expected) {
        throw new Error(`Expected ${expected} matching outputs, found ${actual}`);
      }
    } else {
      if (expected.min !== undefined && actual < expected.min) {
        throw new Error(`Expected at least ${expected.min} matching outputs, found ${actual}`);
      }
      if (expected.max !== undefined && actual > expected.max) {
        throw new Error(`Expected at most ${expected.max} matching outputs, found ${actual}`);
      }
    }
    return this;
  }

  expectMetric(type: MetricType | string, filter?: Omit<MetricFilter, 'type'>): this {
    const matches = this.metrics({ type, ...filter });
    if (matches.length === 0) {
      throw new Error(
        `Expected metric "${String(type)}"${filter ? ` matching ${JSON.stringify(filter)}` : ''} across ${this.statements.length} output(s), found none`,
      );
    }
    return this;
  }

  expectNoMetric(type: MetricType | string): this {
    const matches = this.metrics({ type });
    if (matches.length > 0) {
      throw new Error(
        `Expected no metric "${String(type)}", but found ${matches.length} occurrence(s)`,
      );
    }
    return this;
  }

  expectDiagnostic(filter?: { target?: string; missing?: string; code?: string }): this {
    const diags = this.diagnostics().filter((d) => {
      if (filter?.target && d.target?.toLowerCase() !== filter.target.toLowerCase()) return false;
      if (
        filter?.missing &&
        !d.missing.some((m) => m.toLowerCase() === filter.missing!.toLowerCase())
      ) {
        return false;
      }
      if (filter?.code && d.code?.toLowerCase() !== filter.code.toLowerCase()) return false;
      return true;
    });
    if (diags.length === 0) {
      throw new Error(
        `Expected diagnostic${filter ? ` matching ${JSON.stringify(filter)}` : ''}, found none`,
      );
    }
    return this;
  }

  expectNoDiagnostics(): this {
    const diags = this.diagnostics();
    if (diags.length > 0) {
      throw new Error(
        `Expected 0 diagnostics, found ${diags.length}: ${diags.map((d) => d.message).join('; ')}`,
      );
    }
    return this;
  }

  expectSummary(
    nameOrType: string,
    expected?: {
      value?: number;
      approx?: number;
      tolerance?: number;
      min?: number;
      max?: number;
      unit?: string;
    },
  ): this {
    const rows = this.summaries().filter(
      (r) =>
        r.name.toLowerCase() === nameOrType.toLowerCase() ||
        r.metricType.toLowerCase() === nameOrType.toLowerCase(),
    );
    if (rows.length === 0) {
      throw new Error(
        `Expected analytics summary "${nameOrType}", found: [${this.summaries()
          .map((r) => `${r.name}=${r.value}`)
          .join(', ')}]`,
      );
    }
    if (expected) {
      const matched = rows.some((row) => {
        if (expected.value !== undefined && row.value !== expected.value) return false;
        if (expected.approx !== undefined) {
          const tol = expected.tolerance ?? 0.1;
          if (Math.abs(row.value - expected.approx) > tol) return false;
        }
        if (expected.min !== undefined && row.value < expected.min) return false;
        if (expected.max !== undefined && row.value > expected.max) return false;
        if (expected.unit !== undefined && row.unit?.toLowerCase() !== expected.unit.toLowerCase()) {
          return false;
        }
        return true;
      });
      if (!matched) {
        throw new Error(
          `Summary "${nameOrType}" did not match ${JSON.stringify(expected)}; actual: ${rows
            .map((r) => `${r.value}${r.unit ? ` ${r.unit}` : ''}`)
            .join(', ')}`,
        );
      }
    }
    return this;
  }
}

// =============================================================================
// RuntimeTrace (Top-Level Wrapper)
// =============================================================================

export class RuntimeTrace {
  readonly outputs: readonly IOutputStatement[];
  readonly steps: readonly RuntimeStepSnapshot[];
  readonly finalizedAnalytics: readonly IOutputStatement[];
  readonly telemetry?: LiveSessionTelemetryFrame;
  readonly finalizeIdempotent?: boolean;

  constructor(options: CreateRuntimeTraceOptions) {
    this.outputs = options.outputs;
    this.steps = options.steps ?? [];
    this.finalizedAnalytics = options.finalizedAnalytics ?? [];
    this.telemetry = options.telemetry;
    this.finalizeIdempotent = options.finalizeIdempotent;
  }

  query(filter?: OutputFilter): TraceSelection {
    const sel = new TraceSelection(this.outputs);
    return filter ? sel.where(filter) : sel;
  }

  segments(filter?: Omit<OutputFilter, 'outputType'>): TraceSelection {
    return this.query({ ...filter, outputType: 'segment' });
  }

  leafSegments(filter?: Omit<OutputFilter, 'outputType' | 'leafOnly'>): TraceSelection {
    return this.query({ ...filter, outputType: 'segment', leafOnly: true });
  }

  analytics(filter?: Omit<OutputFilter, 'outputType'>): TraceSelection {
    return this.query({ ...filter, outputType: 'analytics' });
  }

  system(filter?: Omit<OutputFilter, 'outputType'>): TraceSelection {
    return this.query({ ...filter, outputType: 'system' });
  }

  compiler(filter?: Omit<OutputFilter, 'outputType'>): TraceSelection {
    return this.query({ ...filter, outputType: 'compiler' });
  }

  events(filter?: Omit<OutputFilter, 'outputType'>): TraceSelection {
    return this.query({ ...filter, outputType: 'event' });
  }

  summaries(): AnalyticsSummaryRow[] {
    return this.analytics().summaries();
  }

  summary(nameOrType: string): AnalyticsSummaryRow | undefined {
    const lower = nameOrType.toLowerCase();
    return this.summaries().find(
      (r) => r.name.toLowerCase() === lower || r.metricType.toLowerCase() === lower,
    );
  }

  diagnostics(): DiagnosticRecord[] {
    return this.query().diagnostics();
  }

  metrics(filter?: MetricFilter): ExtractedMetricRecord[] {
    return this.query().metrics(filter);
  }

  /**
   * Verify built-in structural runtime & analytics invariants.
   * Returns an array of violations (empty when healthy).
   */
  invariants(): InvariantViolation[] {
    const violations: InvariantViolation[] = [];

    // 1. Unique output IDs
    const seenIds = new Set<number>();
    for (const stmt of this.outputs) {
      if (seenIds.has(stmt.id)) {
        violations.push({
          code: 'NO_DUPLICATE_OUTPUT_IDS',
          message: `Duplicate output statement id ${stmt.id} (outputType=${stmt.outputType}, blockKey=${stmt.sourceBlockKey})`,
          statementId: stmt.id,
          sourceBlockKey: stmt.sourceBlockKey,
        });
      }
      seenIds.add(stmt.id);
    }

    // 2. Non-negative timeSpan and Spans + non-negative Elapsed/Total + non-empty segment block keys
    let hasRoundContainer = false;
    const segmentOutputs: IOutputStatement[] = [];

    for (const stmt of this.outputs) {
      if (stmt.timeSpan) {
        if (stmt.timeSpan.ended !== undefined && stmt.timeSpan.ended < stmt.timeSpan.started) {
          violations.push({
            code: 'NON_NEGATIVE_SPANS',
            message: `Output ${stmt.id} has negative timeSpan (${stmt.timeSpan.started}..${stmt.timeSpan.ended})`,
            statementId: stmt.id,
            sourceBlockKey: stmt.sourceBlockKey,
          });
        }
      }

      const spans = extractSpans(stmt);
      for (const sp of spans) {
        if (sp.started < 0 || (sp.ended !== undefined && sp.ended < sp.started)) {
          violations.push({
            code: 'NON_NEGATIVE_SPANS',
            message: `Output ${stmt.id} has invalid Span (${sp.started}..${sp.ended ?? 'open'})`,
            statementId: stmt.id,
            sourceBlockKey: stmt.sourceBlockKey,
          });
        }
      }

      const elapsed = extractElapsedMs(stmt);
      const total = extractTotalMs(stmt);
      if (elapsed !== undefined && (!Number.isFinite(elapsed) || elapsed < 0)) {
        violations.push({
          code: 'NON_NEGATIVE_TIMING_METRICS',
          message: `Output ${stmt.id} has negative/invalid Elapsed metric (${elapsed})`,
          statementId: stmt.id,
          sourceBlockKey: stmt.sourceBlockKey,
        });
      }
      if (total !== undefined && (!Number.isFinite(total) || total < 0)) {
        violations.push({
          code: 'NON_NEGATIVE_TIMING_METRICS',
          message: `Output ${stmt.id} has negative/invalid Total metric (${total})`,
          statementId: stmt.id,
          sourceBlockKey: stmt.sourceBlockKey,
        });
      }
      if (elapsed !== undefined && total !== undefined && elapsed > total + 1) {
        violations.push({
          code: 'NON_NEGATIVE_TIMING_METRICS',
          message: `Output ${stmt.id} has Elapsed (${elapsed}ms) > Total (${total}ms)`,
          statementId: stmt.id,
          sourceBlockKey: stmt.sourceBlockKey,
        });
      }

      if (stmt.outputType === 'segment') {
        segmentOutputs.push(stmt);
        if (!stmt.sourceBlockKey || stmt.sourceBlockKey.trim() === '') {
          violations.push({
            code: 'NO_ORPHAN_SEGMENT_BLOCK_KEYS',
            message: `Segment output ${stmt.id} is missing sourceBlockKey`,
            statementId: stmt.id,
          });
        }
        if (stmt.blockType && ROUND_CONTAINER_BLOCK_TYPES.has(stmt.blockType.toLowerCase())) {
          hasRoundContainer = true;
        }
      }
    }

    // 3. Leaf segments emitted inside a round-bearing container must carry CurrentRound >= 1
    if (hasRoundContainer) {
      for (const stmt of segmentOutputs) {
        if (isContainerStatement(stmt)) continue;
        // Stack level > 2 means nested inside SessionRoot (1) -> RoundContainer (2) -> Leaf (3+)
        if (stmt.stackLevel <= 2) continue;
        const round = extractRoundNumber(stmt);
        if (round === undefined || !Number.isInteger(round) || round < 1) {
          violations.push({
            code: 'LEAF_IN_ROUND_HAS_CURRENT_ROUND',
            message: `Leaf segment ${stmt.id} (blockType=${stmt.blockType ?? 'unknown'}, stackLevel=${stmt.stackLevel}) inside round container is missing valid CurrentRoundMetric`,
            statementId: stmt.id,
            sourceBlockKey: stmt.sourceBlockKey,
          });
        }
      }
    }

    // 4. finalizeAnalytics() idempotency
    if (this.finalizeIdempotent === false) {
      violations.push({
        code: 'FINALIZE_IDEMPOTENT',
        message: 'Calling runtime.finalizeAnalytics() a second time was not idempotent (emitted duplicate analytics statements)',
      });
    }

    return violations;
  }

  assertInvariants(): void {
    const violations = this.invariants();
    if (violations.length > 0) {
      throw new Error(
        `RuntimeTrace invariant violation(s) (${violations.length}):\n` +
          violations.map((v) => `  [${v.code}] ${v.message}`).join('\n'),
      );
    }
  }

  /**
   * Evaluate a compact string assertion expression against this trace.
   */
  evaluateAssertion(expression: string): TraceAssertionResult {
    return evaluateTraceAssertion(this, expression);
  }

  /**
   * Assert a compact string assertion expression, throwing on failure.
   */
  assert(expression: string): void {
    const res = this.evaluateAssertion(expression);
    if (!res.passed) {
      throw new Error(
        `Trace assertion failed: "${res.expression}" (expected ${res.expected}, got ${res.actual})`,
      );
    }
  }
}

export function createRuntimeTrace(options: CreateRuntimeTraceOptions): RuntimeTrace {
  return new RuntimeTrace(options);
}

// =============================================================================
// Compact String Assertion Language Parser & Evaluator
// =============================================================================

function parseDurationToMs(raw: string): number | undefined {
  const token = raw.trim();
  const msMatch = token.match(/^(\d+(?:\.\d+)?)ms$/i);
  if (msMatch) return Math.round(Number(msMatch[1]));
  const sMatch = token.match(/^(\d+(?:\.\d+)?)s$/i);
  if (sMatch) return Math.round(Number(sMatch[1]) * 1000);
  const mMatch = token.match(/^(\d+(?:\.\d+)?)m$/i);
  if (mMatch) return Math.round(Number(mMatch[1]) * 60_000);
  const colonMatch = token.match(/^(\d*):(\d{2})(?::(\d{2}))?$/);
  if (colonMatch) {
    if (colonMatch[3] !== undefined) {
      return (Number(colonMatch[1] || '0') * 3600 + Number(colonMatch[2]) * 60 + Number(colonMatch[3])) * 1000;
    }
    return (Number(colonMatch[1] || '0') * 60 + Number(colonMatch[2])) * 1000;
  }
  return undefined;
}

function parseFilterTokens(bracketContent: string): Record<string, string> {
  const result: Record<string, string> = {};
  const trimmed = bracketContent.trim();
  if (!trimmed) return result;

  // Shorthand: summary["Total Reps"] -> { name: "Total Reps" }
  const bareQuoted = trimmed.match(/^"([^"]+)"$/);
  if (bareQuoted) {
    result.name = bareQuoted[1]!;
    return result;
  }

  const tokenRe = /([a-zA-Z_][a-zA-Z0-9_.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(trimmed)) !== null) {
    const key = match[1]!;
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    result[key] = val;
  }
  return result;
}

function parseNumericWithOptionalUnit(
  raw: string,
  allowDuration: boolean,
): { value: number; unit?: string } | undefined {
  const trimmed = raw.trim();
  if (allowDuration) {
    const dur = parseDurationToMs(trimmed);
    if (dur !== undefined) return { value: dur };
  }
  const m = trimmed.match(/^(-?\d+(?:\.\d+)?)(?:\s+([a-zA-Z%/_.-]+))?$/);
  if (!m) return undefined;
  return {
    value: Number(m[1]),
    ...(m[2] ? { unit: m[2] } : {}),
  };
}

function compareNumber(actual: number, op: string, expected: number): boolean {
  switch (op) {
    case '==':
      return actual === expected;
    case '!=':
      return actual !== expected;
    case '>=':
      return actual >= expected;
    case '<=':
      return actual <= expected;
    case '>':
      return actual > expected;
    case '<':
      return actual < expected;
    case '~=':
      return Math.abs(actual - expected) <= Math.max(0.1, Math.abs(expected) * 0.01);
    default:
      return false;
  }
}

/**
 * Evaluate a compact assertion string against a {@link RuntimeTrace}.
 *
 * Supported forms:
 * - `invariants`
 * - `diagnostics.count == 0`
 * - `segments.no-diagnostics`
 * - `segments[effort="Pullups" round=1].rep == 5`
 * - `segments[effort="Back Squat"].work@calculated == 500`
 * - `segments[effort="Back Squat"].resistance == 100 kg`
 * - `segments[effort="Pushups"].diagnostic missing=resistance`
 * - `segments[blockType="Effort"].sum(rep) == 15`
 * - `segments[blockType="Effort"].elapsed >= 1000` (or `>= 1s`)
 * - `segments[blockType="Effort"].spans.count >= 1`
 * - `summary["Total Reps"] == 15 reps`
 * - `analytics[metric="rep"] == 15`
 */
export function evaluateTraceAssertion(trace: RuntimeTrace, rawExpression: string): TraceAssertionResult {
  const expression = rawExpression.trim();

  // 1. Built-in invariants check
  if (expression === 'invariants') {
    const violations = trace.invariants();
    return {
      expression,
      passed: violations.length === 0,
      expected: '0 invariant violations',
      actual:
        violations.length === 0
          ? '0 invariant violations'
          : violations.map((v) => `[${v.code}] ${v.message}`).join('; '),
    };
  }

  // 2. Parse `<scope>[<filters>][.<target>][ <rest>]`
  const headMatch = expression.match(
    /^([a-zA-Z]+)(?:\[([^\]]*)\])?(?:\.([a-zA-Z0-9_.@()-]+))?(?:\s+(.+))?$/,
  );
  if (!headMatch) {
    return {
      expression,
      passed: false,
      expected: 'valid trace assertion syntax',
      actual: `unparseable expression "${expression}"`,
    };
  }

  const scope = headMatch[1]!.toLowerCase();
  const filterMap = parseFilterTokens(headMatch[2] ?? '');
  const target = headMatch[3] ?? '';
  const tail = (headMatch[4] ?? '').trim();

  // Build initial selection from scope
  let selection: TraceSelection;
  switch (scope) {
    case 'outputs':
      selection = trace.query();
      break;
    case 'segments':
      selection = trace.segments();
      break;
    case 'leaves':
      selection = trace.leafSegments();
      break;
    case 'analytics':
    case 'summary':
      selection = trace.analytics();
      break;
    case 'system':
      selection = trace.system();
      break;
    case 'compiler':
      selection = trace.compiler();
      break;
    case 'events':
      selection = trace.events();
      break;
    case 'diagnostics':
      selection = trace.query();
      break;
    default:
      return {
        expression,
        passed: false,
        expected: 'known scope (outputs|segments|leaves|analytics|summary|system|compiler|events|diagnostics|invariants)',
        actual: `unknown scope "${scope}"`,
      };
  }

  // Apply bracket filters
  const outputFilter: OutputFilter = {};
  if (filterMap.outputType) outputFilter.outputType = filterMap.outputType as OutputStatementType;
  if (filterMap.blockType) outputFilter.blockType = filterMap.blockType;
  if (filterMap.completionReason) outputFilter.completionReason = filterMap.completionReason;
  if (filterMap.round !== undefined) outputFilter.round = Number(filterMap.round);
  if (filterMap.effort) outputFilter.effort = filterMap.effort;
  if (filterMap.name) outputFilter.summaryName = filterMap.name;
  if (filterMap.leaf === 'true') outputFilter.leafOnly = true;
  if (filterMap.leaf === 'false') outputFilter.isContainer = true;
  if (filterMap.metric && scope !== 'analytics' && scope !== 'summary') {
    outputFilter.hasMetric = filterMap.metric;
  }

  selection = selection.where(outputFilter);

  // Special scope: `diagnostics.count <op> N` or `diagnostics[...]`
  if (scope === 'diagnostics') {
    const diags = selection.diagnostics().filter((d) => {
      if (filterMap.target && d.target?.toLowerCase() !== filterMap.target.toLowerCase()) return false;
      if (filterMap.missing && !d.missing.some((m) => m.toLowerCase() === filterMap.missing!.toLowerCase())) {
        return false;
      }
      if (filterMap.code && d.code?.toLowerCase() !== filterMap.code.toLowerCase()) return false;
      return true;
    });
    if (target === 'count') {
      const opMatch = tail.match(/^(==|!=|>=|<=|[<>])\s*(\d+)$/);
      if (!opMatch) {
        return { expression, passed: false, expected: '<op> <number>', actual: tail };
      }
      const op = opMatch[1]!;
      const expectedCount = Number(opMatch[2]);
      const passed = compareNumber(diags.length, op, expectedCount);
      return { expression, passed, expected: `${op} ${expectedCount}`, actual: String(diags.length) };
    }
    return {
      expression,
      passed: diags.length > 0,
      expected: '>= 1 matching diagnostic',
      actual: String(diags.length),
    };
  }

  // Special target: `no-diagnostics`
  if (target === 'no-diagnostics') {
    const diags = selection.diagnostics();
    return {
      expression,
      passed: diags.length === 0,
      expected: '0 diagnostics',
      actual: diags.length === 0 ? '0 diagnostics' : diags.map((d) => d.message).join('; '),
    };
  }

  // Special target: `diagnostic` (e.g. `segments[effort="Pushups"].diagnostic missing=resistance`)
  if (target === 'diagnostic') {
    const diags = selection.diagnostics();
    if (tail === 'absent') {
      return {
        expression,
        passed: diags.length === 0,
        expected: 'no diagnostic',
        actual: String(diags.length),
      };
    }
    const diagFilters = parseFilterTokens(tail);
    const matched = diags.filter((d) => {
      if (diagFilters.missing && !d.missing.some((m) => m.toLowerCase() === diagFilters.missing!.toLowerCase())) {
        return false;
      }
      if (diagFilters.target && d.target?.toLowerCase() !== diagFilters.target.toLowerCase()) return false;
      if (diagFilters.code && d.code?.toLowerCase() !== diagFilters.code.toLowerCase()) return false;
      return true;
    });
    return {
      expression,
      passed: matched.length > 0,
      expected: tail || 'at least 1 diagnostic',
      actual:
        diags.length === 0
          ? '(no diagnostics)'
          : diags.map((d) => `${d.target ?? d.message}(missing=[${d.missing.join(',')}])`).join(', '),
    };
  }

  // Special target: `count`
  if (target === 'count') {
    const opMatch = tail.match(/^(==|!=|>=|<=|[<>])\s*(\d+)$/);
    if (!opMatch) {
      return { expression, passed: false, expected: '<op> <number>', actual: tail };
    }
    const op = opMatch[1]!;
    const expectedCount = Number(opMatch[2]);
    const actualCount = selection.count();
    return {
      expression,
      passed: compareNumber(actualCount, op, expectedCount),
      expected: `${op} ${expectedCount}`,
      actual: String(actualCount),
    };
  }

  // Special target: `spans.count <op> N`
  if (target === 'spans.count') {
    const opMatch = tail.match(/^(==|!=|>=|<=|[<>])\s*(\d+)$/);
    if (!opMatch) {
      return { expression, passed: false, expected: '<op> <number>', actual: tail };
    }
    const op = opMatch[1]!;
    const expectedCount = Number(opMatch[2]);
    const counts = selection.all().map((s) => extractSpans(s).length);
    const matched = counts.some((c) => compareNumber(c, op, expectedCount));
    return {
      expression,
      passed: matched,
      expected: `${op} ${expectedCount}`,
      actual: counts.length > 0 ? counts.join(', ') : '(no matching outputs)',
    };
  }

  // Special target: `sum(<metricType>) <op> <value>`
  const sumMatch = target.match(/^sum\(([^)]+)\)$/);
  if (sumMatch) {
    const metricSpec = sumMatch[1]!;
    const [mType, mOrigin] = metricSpec.split('@');
    const opMatch = tail.match(/^(==|!=|>=|<=|~=|[<>])\s*(.+)$/);
    if (!opMatch) {
      return { expression, passed: false, expected: '<op> <number>', actual: tail };
    }
    const op = opMatch[1]!;
    const isTiming = mType === 'elapsed' || mType === 'total' || mType === 'duration';
    const parsedVal = parseNumericWithOptionalUnit(opMatch[2]!, isTiming);
    if (!parsedVal) {
      return { expression, passed: false, expected: 'numeric value', actual: opMatch[2]! };
    }
    const actualSum = selection.sum(mType!, mOrigin ? { origin: mOrigin as TraceMetricOrigin } : undefined);
    return {
      expression,
      passed: compareNumber(actualSum, op, parsedVal.value),
      expected: `${op} ${parsedVal.value}`,
      actual: String(actualSum),
    };
  }

  // Summary / Analytics direct value check: `summary["Total Reps"] == 15 reps` or `analytics[metric="rep"] == 15`
  if ((scope === 'summary' || scope === 'analytics') && !target) {
    let rows = selection.summaries();
    if (filterMap.metric) {
      const mLower = filterMap.metric.toLowerCase();
      rows = rows.filter((r) => r.metricType.toLowerCase() === mLower);
    }
    if (filterMap.origin) {
      rows = rows.filter((r) => matchesOrigin(r.origin, filterMap.origin as TraceMetricOrigin));
    }
    if (tail === 'exists') {
      return {
        expression,
        passed: rows.length > 0,
        expected: 'summary exists',
        actual: rows.length > 0 ? rows.map((r) => `${r.name}=${r.value}`).join(', ') : '(none)',
      };
    }
    if (tail === 'absent') {
      return {
        expression,
        passed: rows.length === 0,
        expected: 'summary absent',
        actual: rows.length > 0 ? rows.map((r) => `${r.name}=${r.value}`).join(', ') : '(none)',
      };
    }
    const opMatch = tail.match(/^(==|!=|>=|<=|~=|[<>])\s*(.+)$/);
    if (!opMatch) {
      return { expression, passed: false, expected: '<op> <value>', actual: tail };
    }
    const op = opMatch[1]!;
    const parsedVal = parseNumericWithOptionalUnit(opMatch[2]!, false);
    if (!parsedVal) {
      return { expression, passed: false, expected: 'numeric value', actual: opMatch[2]! };
    }
    const matched = rows.some(
      (r) =>
        compareNumber(r.value, op, parsedVal.value) &&
        (parsedVal.unit === undefined || r.unit?.toLowerCase() === parsedVal.unit.toLowerCase()),
    );
    return {
      expression,
      passed: matched,
      expected: `${op} ${parsedVal.value}${parsedVal.unit ? ` ${parsedVal.unit}` : ''}`,
      actual:
        rows.length > 0
          ? rows.map((r) => `${r.name}=${r.value}${r.unit ? ` ${r.unit}` : ''}`).join(', ')
          : '(no matching summary)',
    };
  }

  // General metric target: `segments[...].<metricType>[@<origin>] <op> <expected>`
  if (target) {
    const [metricType, originToken] = target.split('@');
    const metricFilter: MetricFilter = {
      type: metricType!,
      ...(originToken ? { origin: originToken as TraceMetricOrigin } : {}),
      ...(filterMap.origin ? { origin: filterMap.origin as TraceMetricOrigin } : {}),
    };

    const records = selection.metrics(metricFilter);

    if (tail === 'exists' || tail === '') {
      return {
        expression,
        passed: records.length > 0,
        expected: `metric "${target}" exists`,
        actual: records.length > 0 ? `${records.length} found` : '(none)',
      };
    }

    if (tail === 'absent') {
      return {
        expression,
        passed: records.length === 0,
        expected: `metric "${target}" absent`,
        actual: records.length > 0 ? `${records.length} found` : '(none)',
      };
    }

    const opMatch = tail.match(/^(==|!=|>=|<=|~=|[<>])\s*(.+)$/);
    if (!opMatch) {
      return { expression, passed: false, expected: '<op> <value>', actual: tail };
    }

    const op = opMatch[1]!;
    const rhs = opMatch[2]!.trim();
    const isTiming =
      metricType === 'elapsed' || metricType === 'total' || metricType === 'duration';
    const parsedNum = parseNumericWithOptionalUnit(rhs, isTiming);

    if (parsedNum) {
      const matched = records.some(
        (r) =>
          r.numericValue !== undefined &&
          compareNumber(r.numericValue, op, parsedNum.value) &&
          (parsedNum.unit === undefined || r.unit?.toLowerCase() === parsedNum.unit.toLowerCase()),
      );
      return {
        expression,
        passed: matched,
        expected: `${op} ${parsedNum.value}${parsedNum.unit ? ` ${parsedNum.unit}` : ''}`,
        actual:
          records.length > 0
            ? records
                .map((r) => `${r.numericValue ?? r.metric.value}${r.unit ? ` ${r.unit}` : ''}`)
                .join(', ')
            : `(no "${target}" metric on ${selection.count()} output(s))`,
      };
    }

    // String comparison
    const unquoted = rhs.replace(/^"(.*)"$|^'(.*)'$/, '$1$2');
    const matched = records.some((r) => {
      const valStr =
        typeof r.metric.value === 'string'
          ? r.metric.value
          : typeof r.metric.image === 'string'
            ? r.metric.image
            : String(r.metric.value ?? '');
      const eq = valStr.toLowerCase() === unquoted.toLowerCase();
      return op === '!=' ? !eq : eq;
    });
    return {
      expression,
      passed: matched,
      expected: `${op} "${unquoted}"`,
      actual:
        records.length > 0
          ? records.map((r) => String(r.metric.value ?? r.metric.image ?? '')).join(', ')
          : `(no "${target}" metric)`,
    };
  }

  return {
    expression,
    passed: false,
    expected: 'valid trace assertion target',
    actual: expression,
  };
}
