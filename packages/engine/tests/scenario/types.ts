/**
 * Unified Integration Scenario types (Given -> When -> Then).
 *
 * One declarative + programmatic contract spanning the entire headless engine:
 *   Given  — Whiteboard DSL script, dialect/sport, Property Note rules, profile, clock
 *   When   — Parse (+ optional MockClock Timeline steps + optional WQL Queries)
 *   Then   — Parse metric assertions, step/stack trace checks, analytics assertions, WQL results
 *
 * Zero React, zero DOM. Runs in Node Vitest over real in-memory `SqlStorage`.
 */
import type {
  MatchMode,
  MetricLine,
  PropertyRuleInput,
  QueryResult,
  RuntimeScenarioDialect,
  RuntimeScenarioResult,
  RuntimeScenarioStep,
  ScenarioAssertionDiff,
  StepExpectationDiff,
} from '@bitcobblers/wod-wiki-engine';

export type ScenarioCapability =
  | 'language'
  | 'protocols'
  | 'analytics'
  | 'queries'
  | 'lifecycle';

export interface ParseLineExpectation {
  line: number;
  metrics: MetricLine[];
}

export interface ParseErrorExpectation {
  line: number;
  message: string;
}

export interface ParseExpectation {
  match?: MatchMode;
  lines?: ParseLineExpectation[];
  errors?: ParseErrorExpectation[];
}

export interface QueryExpectation {
  /** WQL query string (aggregate or `:find` query). */
  wql: string;
  /** Optional unit preference passed to `QueryService`. */
  preferredUnit?: string;
  /** Expected scalar value for aggregate queries (compared with numeric tolerance). */
  expectValue?: number;
  /** Expected unit string on the aggregate result. */
  expectUnit?: string;
  /** Expected grouped values (`label -> numeric value`). */
  expectGroups?: Record<string, number>;
  /** Expected minimum or exact row/item count for `:find` or `:rows` queries. */
  expectRowCount?: number;
  /** Expected error substring when the query must reject. */
  expectError?: string;
}

export interface UnifiedScenarioGiven {
  /** Whiteboard DSL source code. */
  script: string;
  /** Fence dialect (`time` | `log`). Defaults to `time`. */
  dialect?: RuntimeScenarioDialect;
  /** Optional sport identifier (e.g. `crossfit`, `climb`). */
  sport?: string;
  /** Parse without dialect analyzers (for raw grammar tests). */
  withoutDialects?: boolean;
  /** Active tag slugs for analytics resolution. */
  tags?: string[];
  /** Stacked Property Note metric/summary rules. */
  propertySources?: PropertyRuleInput[];
  /** Optional athlete profile attributes (e.g. `vo2max`). */
  userProfile?: { vo2max?: number };
  /** Deterministic session start timestamp (epoch ms). */
  startedAt?: number;
}

export interface UnifiedScenarioWhen {
  /** Optional MockClock execution timeline. Omit for parse-only scenarios. */
  steps?: RuntimeScenarioStep[];
  /** Optional WQL queries evaluated against the persisted in-memory SqlStorage session. */
  queries?: QueryExpectation[];
}

export interface UnifiedScenarioThen {
  /** Optional per-line parser metric or parse-error expectations. */
  parse?: ParseExpectation;
  /** Optional runtime trace & analytics assertion expressions (`invariants`, `segments[...]`, `analytics[...]`). */
  assertions?: string[];
}

export interface UnifiedScenario {
  title: string;
  capability?: ScenarioCapability;
  description?: string;
  given: UnifiedScenarioGiven;
  when: UnifiedScenarioWhen;
  then: UnifiedScenarioThen;
}

export interface QueryDiff {
  wql: string;
  expected: string;
  actual: string;
}

export interface ExecutedQueryResult {
  wql: string;
  result?: QueryResult | unknown;
  error?: string;
  diffs: QueryDiff[];
}

export interface UnifiedScenarioResult {
  scenario: UnifiedScenario;
  parseDiffs: string[];
  runtimeResult?: RuntimeScenarioResult;
  stepDiffs: Array<{ stepIndex: number; action: string; diff: StepExpectationDiff }>;
  assertionDiffs: ScenarioAssertionDiff[];
  queryResults: ExecutedQueryResult[];
  queryDiffs: QueryDiff[];
  passed: boolean;
}
