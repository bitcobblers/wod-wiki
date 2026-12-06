/**
 * Unified Integration Scenario Runner.
 *
 * Executes a `UnifiedScenario` (`Given -> When -> Then`) through the real
 * headless WOD Wiki pipeline:
 *   1. Parse + Dialects (`parseScript`) + optional `then.parse` diffs
 *   2. JIT Compiler + `ScriptRuntime` + `MockClock` + Analytics (`runRuntimeScenario`)
 *   3. Persistence into in-memory `SqlStorage(':memory:')`, optional `## Lifecycle`
 *      intake/provenance/promotion/publication, and `QueryService` WQL evaluation
 */
import {
  compareStatement,
  formatActionToken,
  isFindQuery,
  makeNotebookLinkId,
  parseQuery,
  parseScript,
  prepareJournalSessionRun,
  resolveUpstreamProvenance,
  runRuntimeScenario,
  toNotebookId,
  toStoredOutputStatement,
  type IOutputStatement,
  type NotebookLink,
  type QueryResult,
  type RuntimeScenario,
  type Session,
} from '@bitcobblers/wod-wiki-engine';
import { toEventRows, toSummaryEventRows } from '@bitcobblers/wod-wiki-wql';
import { DomainScenarioHarness, HARNESS_EPOCH } from '../harness/DomainScenarioHarness';
import type {
  ExecutedQueryResult,
  QueryDiff,
  QueryExpectation,
  UnifiedScenario,
  UnifiedScenarioResult,
} from './types';

const NUMERIC_EPSILON = 1e-4;

function approxEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= NUMERIC_EPSILON;
}

function evaluateQueryExpectation(
  spec: QueryExpectation,
  actual: { result?: unknown; error?: string },
): QueryDiff[] {
  const diffs: QueryDiff[] = [];

  if (spec.expectError !== undefined) {
    if (!actual.error) {
      diffs.push({
        wql: spec.wql,
        expected: `error containing "${spec.expectError}"`,
        actual: `succeeded with ${JSON.stringify(actual.result)}`,
      });
    } else if (!actual.error.toLowerCase().includes(spec.expectError.toLowerCase())) {
      diffs.push({
        wql: spec.wql,
        expected: `error containing "${spec.expectError}"`,
        actual: `error "${actual.error}"`,
      });
    }
    return diffs;
  }

  if (actual.error) {
    diffs.push({
      wql: spec.wql,
      expected: 'successful query result',
      actual: `error "${actual.error}"`,
    });
    return diffs;
  }

  // `:find` query returns `FindQueryResult` (`stages.matched`, `runs`, `notes`, `blocks`, `sessions`, ...)
  if (spec.expectRowCount !== undefined) {
    const res = actual.result as
      | {
          stages?: { matched?: number };
          runs?: unknown[];
          sessions?: unknown[];
          notes?: unknown[];
          blocks?: unknown[];
          results?: unknown[];
          items?: unknown[];
          rows?: unknown[];
        }
      | unknown[];
    const count = Array.isArray(res)
      ? res.length
      : typeof res?.stages?.matched === 'number'
        ? res.stages.matched
        : Array.isArray(res?.runs)
          ? res.runs.length
          : Array.isArray(res?.sessions)
            ? res.sessions.length
            : Array.isArray(res?.notes)
              ? res.notes.length
              : Array.isArray(res?.blocks)
                ? res.blocks.length
                : Array.isArray(res?.results)
                  ? res.results.length
                  : Array.isArray(res?.items)
                    ? res.items.length
                    : Array.isArray(res?.rows)
                      ? res.rows.length
                      : 0;
    if (count !== spec.expectRowCount) {
      diffs.push({
        wql: spec.wql,
        expected: `${spec.expectRowCount} row(s)`,
        actual: `${count} row(s)`,
      });
    }
    return diffs;
  }

  const qr = actual.result as QueryResult | undefined;
  if (!qr) {
    diffs.push({ wql: spec.wql, expected: 'QueryResult', actual: 'undefined' });
    return diffs;
  }

  if (spec.expectValue !== undefined) {
    const actualVal = qr.series?.[0]?.points?.[0]?.value;
    if (typeof actualVal !== 'number' || !approxEqual(actualVal, spec.expectValue)) {
      diffs.push({
        wql: spec.wql,
        expected: String(spec.expectValue),
        actual: actualVal === undefined ? 'undefined (empty series)' : String(actualVal),
      });
    }
  }

  if (spec.expectUnit !== undefined) {
    const actualUnit = qr.unit ?? '';
    if (actualUnit !== spec.expectUnit) {
      diffs.push({
        wql: spec.wql,
        expected: `unit "${spec.expectUnit}"`,
        actual: `unit "${actualUnit}"`,
      });
    }
  }

  if (spec.expectGroups !== undefined) {
    const actualGroups: Record<string, number> = {};
    for (const series of qr.series ?? []) {
      const label = series.label ?? series.groupKey ?? '';
      const sum = (series.points ?? []).reduce((acc, p) => acc + p.value, 0);
      actualGroups[label] = (actualGroups[label] ?? 0) + sum;
    }
    for (const [group, expectedVal] of Object.entries(spec.expectGroups)) {
      const got = actualGroups[group];
      if (typeof got !== 'number' || !approxEqual(got, expectedVal)) {
        diffs.push({
          wql: spec.wql,
          expected: `group "${group}" = ${expectedVal}`,
          actual: `group "${group}" = ${got === undefined ? 'missing' : got} (actual groups: ${JSON.stringify(actualGroups)})`,
        });
      }
    }
  }

  return diffs;
}

function evaluateLifecycleAssertion(
  expr: string,
  facts: Record<string, string | number | boolean | undefined>,
): string | null {
  const m = expr.trim().match(/^([a-zA-Z0-9_.]+)\s*(==|!=|>=|<=|[<>])\s*(.+)$/);
  if (!m) {
    return `invalid lifecycle assertion syntax: "${expr}"`;
  }
  const key = m[1];
  const op = m[2];
  const rawExpected = m[3].trim().replace(/^["']|["']$/g, '');
  const actual = facts[key];

  if (actual === undefined) {
    return `lifecycle fact "${key}" is undefined (available: ${Object.keys(facts).sort().join(', ')})`;
  }

  if (typeof actual === 'number') {
    const expectedNum = Number(rawExpected);
    if (!Number.isFinite(expectedNum)) {
      return `"${expr}": expected numeric value for "${key}", got "${rawExpected}"`;
    }
    const ok =
      op === '=='
        ? approxEqual(actual, expectedNum)
        : op === '!='
          ? !approxEqual(actual, expectedNum)
          : op === '>='
            ? actual >= expectedNum
            : op === '<='
              ? actual <= expectedNum
              : op === '>'
                ? actual > expectedNum
                : actual < expectedNum;
    return ok ? null : `"${expr}": expected ${op} ${expectedNum}, got ${actual}`;
  }

  const actualStr = String(actual);
  if (op === '==') {
    return actualStr === rawExpected ? null : `"${expr}": expected "${rawExpected}", got "${actualStr}"`;
  }
  if (op === '!=') {
    return actualStr !== rawExpected ? null : `"${expr}": expected != "${rawExpected}", got "${actualStr}"`;
  }
  return `"${expr}": operator "${op}" requires numeric fact (got ${typeof actual})`;
}

async function runStorageLifecycleAndQueries(
  scenario: UnifiedScenario,
  outputs: readonly IOutputStatement[],
  elapsedMs: number,
): Promise<{ queryResults: ExecutedQueryResult[]; lifecycleDiffs: string[] }> {
  const queries = scenario.when.queries ?? [];
  const lifecycle = scenario.lifecycle;
  if (queries.length === 0 && !lifecycle) {
    return { queryResults: [], lifecycleDiffs: [] };
  }

  const harness = await DomainScenarioHarness.create();
  let subscriberHarness: DomainScenarioHarness | undefined;

  try {
    const startedAt = scenario.given.startedAt ?? HARNESS_EPOCH;
    const endTime = startedAt + elapsedMs;
    const dialect = scenario.given.dialect ?? 'time';
    const rawContent = `# ${scenario.title}\n\n\`\`\`${dialect}\n${scenario.given.script}\n\`\`\`\n`;
    const isFeedSource = lifecycle?.sourceOrigin === 'feed';
    const feedSourceId = lifecycle?.feedSourceId ?? 'scenario-feed';
    const sourceNotebook = lifecycle?.sourceNotebook ?? 'feed-workouts';

    const note = await harness.authorNote({
      id: isFeedSource ? 'seed-scenario-note-1' : 'scenario-note-1',
      title: scenario.title,
      rawContent,
      createdAt: startedAt,
      notebookIds: isFeedSource ? [`notebook/${sourceNotebook}`] : ['notebook/journal'],
      tags: scenario.given.tags,
      ...(isFeedSource
        ? {
            seedOrigin: 'seed' as const,
            feedOrigin: 'feed' as const,
            feedSourceId,
            sourceId: `notebook:${sourceNotebook}/scenario-note-1`,
            sourcePath: `markdown/notebooks/${sourceNotebook}/scenario-note-1.md`,
          }
        : {}),
    });

    const firstBlock = note.blockIndex[0];
    let session: Session;
    let noteId = note.note.id;
    let pinnedExternalWorkout = false;
    let clonedFromReadOnly = false;
    let pageDate: string | undefined;

    if (isFeedSource || lifecycle?.journalDate) {
      const intake = await prepareJournalSessionRun(harness.storage, {
        noteId: note.note.id,
        ...(firstBlock ? { blockId: firstBlock.blockId } : {}),
        sessionId: 'scenario-session-1',
        ...(lifecycle?.journalDate ? { journalDate: lifecycle.journalDate } : {}),
        startedAt,
      });
      noteId = intake.note.id;
      pinnedExternalWorkout = intake.pinnedExternalWorkout;
      clonedFromReadOnly = intake.clonedFromReadOnly;
      if (intake.session.pageId) {
        const page = await harness.storage.readonly('page').get(intake.session.pageId);
        pageDate = page?.date;
      }
      session = {
        ...intake.session,
        endTime,
        duration: elapsedMs,
        completed: true,
        status: 'completed',
        createdAt: endTime,
      };
    } else {
      const blockId = firstBlock?.blockId ?? 'block-1';
      const blockVersion = firstBlock?.blockVersion ?? 1;
      session = {
        id: 'scenario-session-1',
        noteId,
        blockId,
        blockVersion,
        startTime: startedAt,
        endTime,
        duration: elapsedMs,
        completed: true,
        status: 'completed',
        origin: 'journal',
        notebookIds: ['notebook/journal'],
        createdAt: endTime,
      };
    }

    const storedLogs = outputs.map(toStoredOutputStatement);
    const identity = {
      noteId: session.noteId,
      resultId: session.id,
      blockId: session.blockId,
      blockVersion: session.blockVersion,
      ...(session.pageId ? { pageId: session.pageId } : {}),
      origin: session.origin ?? ('journal' as const),
      workoutTimestamp: endTime,
    };
    const eventRows = toEventRows(storedLogs, identity);
    const summaryRows = toSummaryEventRows(storedLogs, identity);
    const allEvents = [...eventRows, ...summaryRows];

    await harness.storage.transaction(['sessions', 'events', 'notebook_links'], 'readwrite', async (tx) => {
      await tx.readwrite('sessions').put(session);
      const nbIds = session.notebookIds?.length ? session.notebookIds : ['notebook/journal'];
      const links: NotebookLink[] = nbIds.map((nbId) => ({
        id: makeNotebookLinkId(toNotebookId(nbId), 'session', session.id),
        notebookId: toNotebookId(nbId),
        targetKind: 'session',
        targetId: session.id,
        noteId: session.noteId,
        createdAt: session.createdAt,
      }));
      if (links.length > 0) {
        await tx.readwrite('notebook_links').putMany(links);
      }
      if (allEvents.length > 0) {
        await tx.readwrite('events').putMany(allEvents);
      }
    });

    // Optional promotion + publication lifecycle steps
    let promotedNotebooksCount = 0;
    let publishedNotesCount = 0;
    let publishedSessionsCount = 0;
    let subscriberNotesCount = 0;
    let subscriberSessionsCount = 0;
    let subscriberEventsCount = 0;

    if (lifecycle?.promoteToNotebooks && lifecycle.promoteToNotebooks.length > 0) {
      const promoted = await harness.promoteNoteToNotebooks({
        noteId,
        notebookIds: lifecycle.promoteToNotebooks,
        sessionIds: [session.id],
        shareSessionsPublicly: Boolean(lifecycle.publishFeed),
      });
      promotedNotebooksCount = promoted.notebookIds.length;
    }

    if (lifecycle?.publishFeed) {
      const publicNotebooks =
        lifecycle.promoteToNotebooks && lifecycle.promoteToNotebooks.length > 0
          ? lifecycle.promoteToNotebooks
          : ['notebook/journal'];
      for (const nb of publicNotebooks) {
        await harness.setNotebookPublic(nb, true);
      }
      await harness.setSessionPublic(session.id, true);
      const { tree, report } = await harness.publishFeed();
      publishedNotesCount = report.totalNotes;
      publishedSessionsCount = report.totalPublicSessions;

      subscriberHarness = await harness.importFeedIntoFreshHarness(tree, feedSourceId);
      subscriberNotesCount = (await subscriberHarness.storage.readonly('notes').getAll()).length;
      subscriberSessionsCount = (await subscriberHarness.storage.readonly('sessions').getAll()).length;
      subscriberEventsCount = (await subscriberHarness.storage.readonly('events').getAll()).length;
    }

    const lifecycleDiffs: string[] = [];
    if (lifecycle?.assertions && lifecycle.assertions.length > 0) {
      const storedNote = await harness.storage.readonly('notes').get(noteId);
      const upstream = storedNote
        ? await resolveUpstreamProvenance(harness.storage, storedNote)
        : undefined;
      const allNotes = await harness.storage.readonly('notes').getAll();
      const allSessions = await harness.storage.readonly('sessions').getAll();
      const storedEvents = await harness.storage.readonly('events').getAll();

      const facts: Record<string, string | number | boolean | undefined> = {
        pinned: pinnedExternalWorkout,
        clonedFromReadOnly,
        retention: storedNote?.retention ?? 'none',
        upstreamStatus: upstream?.upstreamStatus ?? storedNote?.upstreamStatus ?? 'none',
        'notes.count': allNotes.length,
        'sessions.count': allSessions.length,
        'events.count': storedEvents.length,
        'provenance.feedSourceId': storedNote?.provenance?.feedSourceId ?? '',
        'provenance.sourceNotebookId': storedNote?.provenance?.sourceNotebookId ?? '',
        'page.date': pageDate ?? '',
        'promoted.notebooks': promotedNotebooksCount,
        'published.notes': publishedNotesCount,
        'published.sessions': publishedSessionsCount,
        'subscriber.notes': subscriberNotesCount,
        'subscriber.sessions': subscriberSessionsCount,
        'subscriber.events': subscriberEventsCount,
      };

      for (const expr of lifecycle.assertions) {
        const diff = evaluateLifecycleAssertion(expr, facts);
        if (diff) lifecycleDiffs.push(diff);
      }
    }

    const executed: ExecutedQueryResult[] = [];
    for (const spec of queries) {
      let result: unknown;
      let error: string | undefined;
      try {
        const parsed = parseQuery(spec.wql);
        if (parsed.error) {
          error = parsed.error;
        } else if (isFindQuery(parsed)) {
          result = await harness.queryService.runFind(parsed, {
            rangeStart: startedAt - 86_400_000,
            rangeEnd: endTime + 86_400_000,
          });
        } else {
          result = await harness.queryService.run(parsed, {
            ...(spec.preferredUnit ? { preferredUnit: spec.preferredUnit } : {}),
            rangeStart: startedAt - 86_400_000,
            rangeEnd: endTime + 86_400_000,
          });
        }
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
      const diffs = evaluateQueryExpectation(spec, { result, error });
      executed.push({ wql: spec.wql, result, error, diffs });
    }

    return { queryResults: executed, lifecycleDiffs };
  } finally {
    await subscriberHarness?.dispose();
    await harness.dispose();
  }
}

/**
 * Execute a `UnifiedScenario` end-to-end and return structured per-stage diffs.
 */
export async function runUnifiedScenario(
  scenario: UnifiedScenario,
): Promise<UnifiedScenarioResult> {
  const parseDiffs: string[] = [];

  // ── Stage 1: Parse + Dialects ─────────────────────────────────────────────
  if (scenario.then.parse) {
    const parseOpts = {
      ...(scenario.given.sport ? { sport: scenario.given.sport } : {}),
      ...(scenario.given.withoutDialects ? { withoutDialects: true } : {}),
    };
    const parsed = parseScript(
      scenario.given.script,
      Object.keys(parseOpts).length > 0 ? parseOpts : undefined,
    );

    if (scenario.then.parse.errors !== undefined) {
      const actual = parsed.errors.map((e) => `line ${e.line}: "${e.message}"`);
      const expected = scenario.then.parse.errors.map((e) => `line ${e.line}: "${e.message}"`);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        parseDiffs.push(
          `parse errors expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
        );
      }
    } else if (scenario.then.parse.lines !== undefined) {
      if (parsed.errors.length > 0) {
        for (const err of parsed.errors) {
          parseDiffs.push(`unexpected parse error line ${err.line}: "${err.message}"`);
        }
      }

      const match = scenario.then.parse.match ?? 'closed';
      const expectedLines = scenario.then.parse.lines;

      if (match === 'closed') {
        if (parsed.statements.length !== expectedLines.length) {
          parseDiffs.push(
            `statement count: expected ${expectedLines.length}, got ${parsed.statements.length} (lines ${parsed.statements.map((s) => s.line).join(', ') || 'none'})`,
          );
        }
        parsed.statements.forEach((stmt, idx) => {
          const exp = expectedLines[idx];
          if (!exp) return;
          const diffs = compareStatement(exp.metrics, stmt.metrics.getAll(), match);
          for (const d of diffs) {
            parseDiffs.push(`[Line ${stmt.line}] ${d}`);
          }
        });
      } else if (expectedLines.length === parsed.statements.length) {
        parsed.statements.forEach((stmt, idx) => {
          const exp = expectedLines[idx]!;
          const diffs = compareStatement(exp.metrics, stmt.metrics.getAll(), match);
          for (const d of diffs) {
            parseDiffs.push(`[Line ${stmt.line}] ${d}`);
          }
        });
      } else {
        for (const exp of expectedLines) {
          const stmt = parsed.statements.find((s) => s.line === exp.line);
          if (!stmt) {
            parseDiffs.push(
              `[Line ${exp.line}] expected statement on line ${exp.line}, but parsed lines are [${parsed.statements.map((s) => s.line).join(', ')}]`,
            );
            continue;
          }
          const diffs = compareStatement(exp.metrics, stmt.metrics.getAll(), match);
          for (const d of diffs) {
            parseDiffs.push(`[Line ${stmt.line}] ${d}`);
          }
        }
      }
    }
  }

  // ── Stage 2: Runtime Execution + MockClock + Analytics ────────────────────
  let runtimeResult: RuntimeScenarioResult | undefined;
  const stepDiffs: UnifiedScenarioResult['stepDiffs'] = [];
  let assertionDiffs: UnifiedScenarioResult['assertionDiffs'] = [];

  if (scenario.when.steps && scenario.when.steps.length > 0) {
    const rtScenario: RuntimeScenario = {
      title: scenario.title,
      ...(scenario.description ? { description: scenario.description } : {}),
      ...(scenario.given.dialect ? { dialect: scenario.given.dialect } : {}),
      ...(scenario.given.sport ? { sport: scenario.given.sport } : {}),
      ...(scenario.given.tags ? { tags: scenario.given.tags } : {}),
      ...(scenario.given.propertySources ? { propertySources: scenario.given.propertySources } : {}),
      ...(scenario.given.userProfile ? { userProfile: scenario.given.userProfile } : {}),
      script: scenario.given.script,
      steps: scenario.when.steps,
      ...(scenario.then.assertions ? { assertions: scenario.then.assertions } : {}),
    };

    runtimeResult = runRuntimeScenario(rtScenario);
    for (const err of runtimeResult.parseErrors) {
      parseDiffs.push(`parse error line ${err.line}: ${err.message}`);
    }
    for (const step of runtimeResult.steps) {
      for (const diff of step.diffs) {
        stepDiffs.push({
          stepIndex: step.stepIndex,
          action: formatActionToken(step.action),
          diff,
        });
      }
    }
    assertionDiffs = runtimeResult.assertionDiffs;
  }

  // ── Stage 3: SqlStorage Persistence, Lifecycle & WQL QueryService ─────────
  const elapsedMs = runtimeResult?.steps.at(-1)?.clockMs ?? 0;
  const outputs = runtimeResult?.outputs ?? [];
  const { queryResults, lifecycleDiffs } = await runStorageLifecycleAndQueries(
    scenario,
    outputs,
    elapsedMs,
  );
  const queryDiffs = queryResults.flatMap((q) => q.diffs);

  const passed =
    parseDiffs.length === 0 &&
    stepDiffs.length === 0 &&
    assertionDiffs.length === 0 &&
    lifecycleDiffs.length === 0 &&
    queryDiffs.length === 0;

  return {
    scenario,
    parseDiffs,
    runtimeResult,
    stepDiffs,
    assertionDiffs,
    lifecycleDiffs,
    queryResults,
    queryDiffs,
    passed,
  };
}

/**
 * Execute a `UnifiedScenario` and throw a readable multi-stage failure report if any assertion fails.
 */
export async function assertUnifiedScenario(
  scenario: UnifiedScenario,
): Promise<UnifiedScenarioResult> {
  const result = await runUnifiedScenario(scenario);
  if (!result.passed) {
    const lines: string[] = [`Scenario "${scenario.title}" failed:`];
    for (const d of result.parseDiffs) {
      lines.push(`  [Parse] ${d}`);
    }
    for (const s of result.stepDiffs) {
      lines.push(
        `  [Step ${s.stepIndex} ${s.action}] ${s.diff.field}: expected ${s.diff.expected}, got ${s.diff.actual}`,
      );
    }
    for (const a of result.assertionDiffs) {
      lines.push(`  [Analytics] "${a.expression}": expected ${a.expected}, got ${a.actual}`);
    }
    for (const lc of result.lifecycleDiffs) {
      lines.push(`  [Lifecycle] ${lc}`);
    }
    for (const q of result.queryDiffs) {
      lines.push(`  [WQL ${q.wql}] expected ${q.expected}, got ${q.actual}`);
    }
    throw new Error(lines.join('\n'));
  }
  return result;
}
