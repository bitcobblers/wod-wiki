/**
 * Parser test builder (ParserTests/Test Builder story).
 *
 * Workflow-first layout:
 *  1. Edit Whiteboard Script (left)
 *  2. Curate expected metric chips per line (right)
 *  3. Secondary options (sport, match mode, raw/error flags), Diff preview,
 *     and .md / JSON export live cleanly in popovers and dialogs.
 */

import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eraser,
  FileCode2,
  GitCompare,
  Plus,
  Save,
  SlidersHorizontal,
  Wand2,
  X,
} from 'lucide-react';
import { parseScript } from '@bitcobblers/wod-wiki-engine';
import { useCodeMirror } from '../workbench/LanguageWorkbench';
import { ScenarioDialog, ScenarioPopover } from '../runtime-scenarios/OverlayPrimitives';
import { MetricComposer } from './MetricComposer';
import { decomposeDsl, type ComposerMetric } from './dslComposer';
import {
  expectedFromStatements,
  pairExpectedToStatements,
  runCase,
  validateMetricDsl,
  type CaseResult,
  type StatementDiff,
} from './runnerCore';
import { DiffView } from './DiffView';
import type { ExpectedError, ExpectedLine, ParserTestCase, ParserTestFile } from './types';

const SAMPLE_SCRIPT = '10 Burpees\n*:30 Rest\n10 Burpees';
const KNOWN_SPORTS = ['crossfit', 'climb', 'yoga', 'cardio', 'habits'];

const CHIP_CLASS =
  'inline-flex items-center gap-1 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[11px]';

export interface ParserTestBuilderProps {
  initialScript?: string;
  fileTitle?: string;
  'data-testid'?: string;
}

/** Stored DSL should always parse; a hand-edited file may not — fall back to a fresh draft. */
function decomposeOrNull(dsl: string): ComposerMetric | null {
  try {
    return decomposeDsl(dsl);
  } catch {
    return null;
  }
}

/**
 * Format a single ParserTestCase into the Vitest Markdown fixture format
 * (`packages/lang/tests/fixtures/parser/*.md`).
 */
function formatParserCaseMarkdown(testCase: ParserTestCase): string {
  const out: string[] = ['---', `title: "${testCase.name.replace(/"/g, '\\"')}"`];
  if (testCase.matchMode && testCase.matchMode !== 'closed') out.push(`match: ${testCase.matchMode}`);
  if (testCase.sport) out.push(`sport: ${testCase.sport}`);
  if (testCase.withoutDialects) out.push('withoutDialects: true');
  out.push('---', '', '## Script', '', '```wod', testCase.script, '```', '');

  if (testCase.errors && testCase.errors.length > 0) {
    out.push('## Errors', '');
    for (const err of testCase.errors) {
      out.push(`- line ${err.line}: "${err.message.replace(/"/g, '\\"')}"`);
    }
  } else {
    out.push('## Expected');
    for (const entry of testCase.expected) {
      out.push('', `### Line ${entry.line}`);
      for (const m of entry.metrics) {
        out.push(`- ${m}`);
      }
    }
  }
  out.push('');
  return out.join('\n');
}

export function ParserTestBuilder({
  initialScript = SAMPLE_SCRIPT,
  fileTitle = 'parser-tests',
  'data-testid': testId = 'parser-test-builder',
}: ParserTestBuilderProps) {
  const [script, setScript] = useState(initialScript);
  const [name, setName] = useState('case-1');
  const [sport, setSport] = useState('');
  const [withoutDialects, setWithoutDialects] = useState(false);
  const [matchMode, setMatchMode] = useState<'closed' | 'subset'>('closed');
  const [expectErrors, setExpectErrors] = useState(false);
  const [errorsExpected, setErrorsExpected] = useState<ExpectedError[]>([]);
  const [storedExpected, setStoredExpected] = useState<ExpectedLine[] | null>(null);
  const [cases, setCases] = useState<ParserTestCase[]>([]);
  const [title, setTitle] = useState(fileTitle);
  const [copied, setCopied] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [composer, setComposer] = useState<{ entryIndex: number; metricIndex: number | null } | null>(null);

  // Progressive disclosure overlays
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportTab, setExportTab] = useState<'md' | 'json'>('md');

  const editorHost = useRef<HTMLDivElement>(null);
  const { setDoc } = useCodeMirror(editorHost, initialScript, 'whiteboard', setScript);

  const parsed = useMemo(
    () =>
      parseScript(script, {
        ...(sport ? { sport } : {}),
        ...(withoutDialects ? { withoutDialects: true } : {}),
      }),
    [script, sport, withoutDialects],
  );

  const effectiveExpected = useMemo(
    () => storedExpected ?? expectedFromStatements(parsed.statements),
    [storedExpected, parsed.statements],
  );

  const pairing = useMemo(
    () => pairExpectedToStatements(parsed.statements, effectiveExpected),
    [parsed.statements, effectiveExpected],
  );

  const currentCase: ParserTestCase = useMemo(
    () => ({
      name: name || 'case',
      script,
      ...(sport ? { sport } : {}),
      ...(withoutDialects ? { withoutDialects: true } : {}),
      matchMode,
      expected: effectiveExpected,
      ...(expectErrors ? { errors: errorsExpected } : {}),
    }),
    [name, script, sport, withoutDialects, matchMode, effectiveExpected, expectErrors, errorsExpected],
  );

  const liveResult: CaseResult = useMemo(() => {
    try {
      return runCase(currentCase);
    } catch (e) {
      return {
        name: currentCase.name,
        status: 'fail',
        parseFailed: false,
        statements: [],
        missingStatements: [],
        extraStatements: [],
        errors: [],
        thrown: e instanceof Error ? e.message : String(e),
      };
    }
  }, [currentCase]);

  const diffByStatementIndex = useMemo(() => {
    const map: Record<number, StatementDiff> = {};
    let next = 0;
    pairing.pairs.forEach(({ entryIndex }, i) => {
      if (entryIndex !== null) map[i] = liveResult.statements[next++];
    });
    return map;
  }, [pairing, liveResult]);

  const mutateExpected = (fn: (entries: ExpectedLine[]) => ExpectedLine[]) => {
    setStoredExpected(fn(effectiveExpected));
  };

  const addMetric = (entryIndex: number, dsl: string): string | null => {
    const err = validateMetricDsl(dsl);
    if (err) return err;
    mutateExpected((entries) =>
      entries.map((entry, i) => (i === entryIndex ? { ...entry, metrics: [...entry.metrics, dsl] } : entry)),
    );
    return null;
  };

  const removeMetric = (entryIndex: number, metricIndex: number) => {
    mutateExpected((entries) =>
      entries.map((entry, i) =>
        i === entryIndex ? { ...entry, metrics: entry.metrics.filter((_, j) => j !== metricIndex) } : entry,
      ),
    );
  };

  const replaceMetric = (entryIndex: number, metricIndex: number, dsl: string): string | null => {
    const err = validateMetricDsl(dsl);
    if (err) return err;
    mutateExpected((entries) =>
      entries.map((entry, i) =>
        i === entryIndex
          ? { ...entry, metrics: entry.metrics.map((m, j) => (j === metricIndex ? dsl : m)) }
          : entry,
      ),
    );
    return null;
  };

  const acceptActualForStatement = (statementIndex: number) => {
    const statement = parsed.statements[statementIndex];
    if (!statement) return;
    const fresh = expectedFromStatements([statement])[0]!;
    mutateExpected((entries) => {
      const consumed = new Set(
        pairing.pairs
          .map((p, i) => (p.entryIndex !== null && i !== statementIndex ? p.entryIndex : -1))
          .filter((i) => i >= 0),
      );
      const target = pairing.pairs[statementIndex]?.entryIndex;
      if (target !== null && target !== undefined) {
        return entries.map((entry, i) => (i === target ? fresh : entry));
      }
      const insertAt = entries.findIndex((_, i) => !consumed.has(i));
      const next = [...entries];
      next.splice(insertAt === -1 ? entries.length : insertAt, 0, fresh);
      return next;
    });
  };

  const seedAll = () => {
    setStoredExpected(expectedFromStatements(parsed.statements));
    if (expectErrors) {
      setErrorsExpected((parsed.errors ?? []).map((e) => ({ line: e.line ?? 0, message: e.message })));
    }
  };

  const loadCase = (testCase: ParserTestCase) => {
    setName(testCase.name);
    setScript(testCase.script);
    setDoc(testCase.script);
    setSport(testCase.sport ?? '');
    setWithoutDialects(testCase.withoutDialects ?? false);
    setMatchMode(testCase.matchMode ?? 'closed');
    setExpectErrors(testCase.errors !== undefined);
    setErrorsExpected(testCase.errors ?? []);
    setStoredExpected(testCase.expected);
  };

  const saveCase = () => {
    setCases((prev) => {
      const existing = prev.findIndex((c) => c.name === currentCase.name);
      if (existing === -1) return [...prev, currentCase];
      const next = [...prev];
      next[existing] = currentCase;
      return next;
    });
  };

  const file: ParserTestFile = { version: 1, title, cases };
  const jsonText = JSON.stringify(file, null, 2);
  const fileName = `${title.replace(/[^a-z0-9-]+/gi, '-').replace(/^-+|-+$/g, '') || 'parser-tests'}.json`;
  const mdText = formatParserCaseMarkdown(currentCase);
  const mdFileName = `${currentCase.name.replace(/[^a-z0-9-]+/gi, '-').replace(/^-+|-+$/g, '') || 'parser-case'}.md`;

  const passCount = liveResult.statements.filter((s) => s.status === 'pass').length;
  const activeOptionCount =
    (sport ? 1 : 0) + (matchMode !== 'closed' ? 1 : 0) + (withoutDialects ? 1 : 0) + (expectErrors ? 1 : 0);

  return (
    <div className="space-y-4 p-4 text-slate-900 dark:text-slate-100" data-testid={testId}>
      {/* Calm Workflow Header */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 px-3 py-2.5">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Case name"
          className="w-44 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs font-semibold"
          data-testid="case-name"
        />

        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            liveResult.status === 'pass'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/15 text-red-700 dark:text-red-300'
          }`}
          data-testid="builder-status"
        >
          {liveResult.status === 'pass'
            ? `Pass · ${passCount}/${parsed.statements.length} match`
            : 'Fail · see diff'}
        </span>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <ScenarioPopover
            open={optionsOpen}
            onOpenChange={setOptionsOpen}
            widthClass="w-64"
            trigger={
              <button
                type="button"
                onClick={() => setOptionsOpen((o) => !o)}
                aria-expanded={optionsOpen}
                aria-haspopup="dialog"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <SlidersHorizontal size={12} />
                Options{activeOptionCount > 0 ? ` (${activeOptionCount})` : ''}
              </button>
            }
          >
            <div className="space-y-2.5 text-xs">
              <div className="font-semibold text-slate-700 dark:text-slate-200">Parser Options</div>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Sport dialect</span>
                <input
                  value={sport}
                  onChange={(e) => setSport(e.target.value)}
                  list="parser-test-sports"
                  placeholder="default"
                  aria-label="Sport dialect"
                  className="w-full rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                />
                <datalist id="parser-test-sports">
                  {KNOWN_SPORTS.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Match mode</span>
                <select
                  value={matchMode}
                  onChange={(e) => setMatchMode(e.target.value as 'closed' | 'subset')}
                  aria-label="Match mode"
                  className="w-full rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                >
                  <option value="closed">closed (exact metrics)</option>
                  <option value="subset">subset (allow extras)</option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={withoutDialects}
                  onChange={(e) => setWithoutDialects(e.target.checked)}
                />
                Raw parser only (no dialects)
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={expectErrors}
                  onChange={(e) => setExpectErrors(e.target.checked)}
                />
                Expect parse errors
              </label>
            </div>
          </ScenarioPopover>

          <button
            type="button"
            onClick={() => setDiffOpen(true)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${
              liveResult.status === 'fail'
                ? 'border-red-300 bg-red-500/10 text-red-700 dark:border-red-800 dark:text-red-300'
                : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <GitCompare size={12} />
            Runner Diff
          </button>

          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-slate-100 px-2.5 py-1 text-xs font-medium text-white dark:text-slate-900 hover:opacity-90"
            data-testid="builder-open-export"
          >
            <FileCode2 size={12} />
            Export .md{cases.length > 0 ? ` (${cases.length})` : ''}
          </button>
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Left: Script Editor */}
        <div className="space-y-2">
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900/50">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 px-3 py-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                1. Whiteboard Script
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {parsed.statements.length} statement{parsed.statements.length === 1 ? '' : 's'}
              </span>
            </div>
            <div
              ref={editorHost}
              className="min-h-48 text-sm"
              data-testid="builder-script-editor"
            />
            <div className="flex items-center gap-1.5 border-t border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 px-3 py-1.5 text-[11px]">
              <button
                type="button"
                onClick={seedAll}
                className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800"
                data-testid="builder-seed"
              >
                <Wand2 size={11} />
                Seed from parse
              </button>
              <button
                type="button"
                onClick={() => setStoredExpected([])}
                className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Eraser size={11} />
                Clear
              </button>
              {(parsed.errors ?? []).length > 0 && (
                <span className="ml-auto text-red-600 dark:text-red-400">
                  {(parsed.errors ?? []).length} parse error{(parsed.errors ?? []).length === 1 ? '' : 's'}
                </span>
              )}
            </div>
          </div>

          {(parsed.errors ?? []).map((e, i) => (
            <div key={i} className="rounded-lg bg-red-500/10 px-2.5 py-1.5 font-mono text-[11px] text-red-700 dark:text-red-300">
              line {e.line}: {e.message}
            </div>
          ))}
        </div>

        {/* Right: Expected Statements Table */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/50 overflow-hidden" data-testid="builder-table">
          <div className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            2. Expected Metrics per Line
          </div>

          {pairing.pairs.map(({ statement, entryIndex }, statementIndex) => {
            const entry = entryIndex !== null ? effectiveExpected[entryIndex] : null;
            const diff = diffByStatementIndex[statementIndex];
            const status = diff?.status ?? 'fail';
            const composerOpen = composer?.entryIndex === entryIndex && entryIndex !== null;
            const editingMetricIndex = composerOpen ? composer!.metricIndex : null;
            return (
              <div
                key={statementIndex}
                className={`border-b border-slate-200 dark:border-slate-700 p-2.5 last:border-b-0 ${
                  entry === null ? 'bg-red-500/5' : ''
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-slate-400">
                    L{statement.line ?? 0}
                  </span>
                  <span className="truncate text-xs font-medium">{statement.text}</span>
                  <span
                    className={`ml-auto h-2 w-2 rounded-full ${
                      status === 'pass' ? 'bg-emerald-500' : 'bg-red-500'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => acceptActualForStatement(statementIndex)}
                    className="rounded border border-slate-300 dark:border-slate-600 px-1.5 py-0.5 text-[10px] hover:bg-slate-100 dark:hover:bg-slate-800"
                    title="Replace this line's expectations with what the parser produces now"
                  >
                    use actual
                  </button>
                </div>
                {entry ? (
                  <div className="mt-1.5">
                    <div className="flex flex-wrap gap-1">
                      {entry.metrics.map((dsl, metricIndex) => {
                        const editingThis = composerOpen && composer!.metricIndex === metricIndex;
                        return (
                          <span
                            key={metricIndex}
                            className={`${CHIP_CLASS}${editingThis ? ' ring-1 ring-slate-500 dark:ring-slate-300' : ''}`}
                          >
                            <button
                              type="button"
                              onClick={() => setComposer({ entryIndex: entryIndex!, metricIndex })}
                              className="hover:underline"
                              title="Edit this metric in the composer"
                              data-testid={`metric-chip-${metricIndex}`}
                            >
                              {dsl}
                            </button>
                            <button
                              type="button"
                              onClick={() => removeMetric(entryIndex!, metricIndex)}
                              className="text-slate-400 hover:text-red-500 dark:hover:text-red-400"
                              aria-label={`Remove ${dsl}`}
                            >
                              <X size={10} />
                            </button>
                          </span>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setComposer({ entryIndex: entryIndex!, metricIndex: null })}
                        className="inline-flex items-center gap-0.5 rounded border border-dashed border-slate-300 dark:border-slate-600 px-1.5 py-0.5 text-[10px] text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                        data-testid="add-metric-button"
                      >
                        <Plus size={10} />
                        add
                      </button>
                    </div>
                    {composerOpen && (
                      <MetricComposer
                        key={`${entryIndex}-${editingMetricIndex}`}
                        initial={
                          editingMetricIndex !== null
                            ? decomposeOrNull(entry.metrics[editingMetricIndex]!)
                            : null
                        }
                        actualMetrics={statement.metrics.getAll()}
                        submitLabel={editingMetricIndex !== null ? 'Save metric' : 'Add metric'}
                        onSubmit={(dsl) => {
                          const err =
                            editingMetricIndex !== null
                              ? replaceMetric(entryIndex!, editingMetricIndex, dsl)
                              : addMetric(entryIndex!, dsl);
                          if (!err) setComposer(null);
                          return err;
                        }}
                        onCancel={() => setComposer(null)}
                      />
                    )}
                  </div>
                ) : (
                  <div className="mt-1 text-[11px] text-red-700 dark:text-red-300">
                    Unmatched — click “use actual” to pin this statement.
                  </div>
                )}
              </div>
            );
          })}

          {pairing.orphanEntryIndexes.map((entryIndex) => (
            <div key={`orphan-${entryIndex}`} className="border-b border-slate-200 dark:border-slate-700 p-2.5 last:border-b-0 bg-emerald-500/5">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-slate-400">
                  L{effectiveExpected[entryIndex]!.line}
                </span>
                <span className="text-[11px] text-emerald-700 dark:text-emerald-300">
                  expected, but parser produced no statement here
                </span>
                <button
                  type="button"
                  onClick={() => mutateExpected((entries) => entries.filter((_, i) => i !== entryIndex))}
                  className="ml-auto rounded border border-slate-300 dark:border-slate-600 px-1.5 py-0.5 text-[10px] hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  drop
                </button>
              </div>
            </div>
          ))}

          {pairing.pairs.length === 0 && pairing.orphanEntryIndexes.length === 0 && (
            <div className="p-6 text-center text-xs text-slate-400">
              Type a script on the left — parsed statements appear here.
            </div>
          )}
        </div>
      </div>

      {/* Runner Diff Dialog */}
      <ScenarioDialog
        open={diffOpen}
        onClose={() => setDiffOpen(false)}
        title="Runner Diff Preview"
        subtitle={liveResult.status === 'pass' ? 'All expected metrics match actual parser output.' : 'Review mismatches between expected and actual metrics.'}
      >
        <DiffView result={liveResult} />
      </ScenarioDialog>

      {/* Export (.md / JSON) Dialog */}
      <ScenarioDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Export Parser Fixture"
        subtitle="Export the current case as a Vitest .md fixture or bundle multiple cases into a JSON catalog."
      >
        <div className="space-y-3">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-1 text-xs">
            <button
              type="button"
              onClick={() => setExportTab('md')}
              className={`flex-1 rounded-md px-3 py-1 font-medium ${
                exportTab === 'md'
                  ? 'bg-white dark:bg-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              Vitest Markdown (.md)
            </button>
            <button
              type="button"
              onClick={() => setExportTab('json')}
              className={`flex-1 rounded-md px-3 py-1 font-medium ${
                exportTab === 'json'
                  ? 'bg-white dark:bg-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              Storybook JSON Bundle ({cases.length})
            </button>
          </div>

          {exportTab === 'md' ? (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <a
                  href={`data:text/markdown;charset=utf-8,${encodeURIComponent(mdText)}`}
                  download={mdFileName}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  data-testid="builder-download-md"
                >
                  <Download size={12} /> Download {mdFileName}
                </a>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(mdText).then(() => {
                      setCopiedMd(true);
                      setTimeout(() => setCopiedMd(false), 1500);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                  data-testid="builder-copy-md"
                >
                  {copiedMd ? <Check size={12} /> : <Copy size={12} />}
                  {copiedMd ? 'Copied .md' : 'Copy .md'}
                </button>
              </div>
              <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-[11px]">
                {mdText}
              </pre>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  aria-label="File title"
                  className="w-44 rounded border border-slate-300 dark:border-slate-600 bg-transparent px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={saveCase}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                  data-testid="builder-save-case"
                >
                  <Save size={12} /> Save current case
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setName(`case-${cases.length + 1}`);
                    setStoredExpected(null);
                    setExpectErrors(false);
                    setErrorsExpected([]);
                  }}
                  className="rounded border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  New case
                </button>
              </div>

              {cases.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {cases.map((c) => (
                    <span key={c.name} className={CHIP_CLASS}>
                      <button
                        type="button"
                        onClick={() => {
                          loadCase(c);
                          setExportOpen(false);
                        }}
                        className="hover:underline"
                      >
                        {c.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCases((prev) => prev.filter((x) => x.name !== c.name))}
                        className="text-slate-400 hover:text-red-500"
                        aria-label={`Remove case ${c.name}`}
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <a
                  href={`data:application/json;charset=utf-8,${encodeURIComponent(jsonText)}`}
                  download={fileName}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                  data-testid="builder-download"
                >
                  <Download size={12} /> Download JSON
                </a>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(jsonText).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                  data-testid="builder-copy"
                >
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? 'Copied JSON' : 'Copy JSON'}
                </button>
              </div>

              <pre
                className="max-h-64 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-[11px]"
                data-testid="builder-json"
              >
                {jsonText}
              </pre>
            </div>
          )}
        </div>
      </ScenarioDialog>
    </div>
  );
}
