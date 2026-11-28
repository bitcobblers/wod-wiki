/**
 * Single-scenario visual viewer for an individual `.md` runtime fixture.
 *
 * Rendered automatically for every file in `packages/lang/tests/fixtures/runtime/*.md`
 * via the Storybook runtime fixture indexer + Vite plugin.
 */

import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  FileText,
  XCircle,
} from 'lucide-react';
import {
  formatActionToken,
  formatDurationToken,
  parseRuntimeScenarioMarkdown,
  runRuntimeScenario,
} from '@bitcobblers/wod-wiki-engine';
import { StatementStrip } from '../workbench/LanguageWorkbench';
import { ScenarioDialog } from './OverlayPrimitives';
import { StepInspector } from './StepInspector';
import { StepUiPreview } from './StepUiPreview';

export interface RuntimeScenarioViewProps {
  file: string;
  raw: string;
}

export function RuntimeScenarioView({ file, raw }: RuntimeScenarioViewProps) {
  const result = useMemo(() => {
    const scenario = parseRuntimeScenarioMarkdown(raw, file);
    return runRuntimeScenario(scenario);
  }, [file, raw]);

  const maxStepIdx = Math.max(0, result.steps.length - 1);
  const firstFailedStep = result.steps.find((s) => s.status === 'fail');

  const [selectedStep, setSelectedStep] = useState<number>(
    () => firstFailedStep?.stepIndex ?? maxStepIdx,
  );
  const [scriptDialogOpen, setScriptDialogOpen] = useState(false);
  const [rawMdDialogOpen, setRawMdDialogOpen] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

  const safeStep = Math.max(0, Math.min(maxStepIdx, selectedStep));
  const snap = result.steps[safeStep];

  const activeIds = useMemo(
    () => new Set(snap?.stack.flatMap((b) => [...b.sourceIds]) ?? []),
    [snap],
  );
  const completedIds = useMemo(
    () =>
      new Set(
        (snap?.rawOutputs ?? [])
          .map((o) => o.sourceStatementId)
          .filter((id): id is number => id != null),
      ),
    [snap],
  );

  return (
    <div
      className="mx-auto max-w-5xl space-y-4 p-4 text-slate-900 dark:text-slate-100"
      data-testid="runtime-scenario-view"
    >
      {/* Focused Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/50 px-4 py-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            {result.status === 'pass' ? (
              <CheckCircle2 size={16} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <XCircle size={16} className="shrink-0 text-red-600 dark:text-red-400" />
            )}
            <h2 className="text-sm font-semibold">{result.scenario.title}</h2>
            <span className="font-mono text-[11px] text-slate-400">{file}</span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                result.status === 'pass'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/15 text-red-700 dark:text-red-300'
              }`}
              data-testid="runtime-scenario-status"
            >
              {result.status === 'pass'
                ? `${result.passedChecks} checks passed`
                : `${result.failedChecks} failed · ${result.passedChecks} passed`}
            </span>
          </div>
          {result.scenario.description && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {result.scenario.description}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {firstFailedStep && (
            <button
              type="button"
              onClick={() => setSelectedStep(firstFailedStep.stepIndex)}
              className="inline-flex items-center gap-1 rounded-md bg-red-500/15 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-500/25"
            >
              <AlertCircle size={12} /> Jump to failure
            </button>
          )}
          <button
            type="button"
            onClick={() => setScriptDialogOpen(true)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
            data-testid="scenario-open-script"
          >
            <Code2 size={12} /> Script ({result.parsedStatements.length})
          </button>
          <button
            type="button"
            onClick={() => setRawMdDialogOpen(true)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
            data-testid="scenario-open-raw-md"
          >
            <FileText size={12} /> Raw .md
          </button>
        </div>
      </div>

      {/* Compiled Statements (Parsed Workout Tree synced to selected step) */}
      <StatementStrip
        statements={result.statements}
        blockLabel={result.scenario.title}
        activeIds={activeIds}
        completedIds={completedIds}
      />

      {/* Scrubbable Timeline */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Timeline ({result.steps.length} steps)
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedStep((s) => Math.max(0, s - 1))}
              disabled={safeStep <= 0}
              aria-label="Previous step"
              className="rounded border border-slate-300 dark:border-slate-600 p-1 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <ChevronLeft size={12} />
            </button>
            <span className="px-1 font-mono text-[11px]">
              {safeStep + 1} / {Math.max(1, result.steps.length)}
            </span>
            <button
              type="button"
              onClick={() => setSelectedStep((s) => Math.min(maxStepIdx, s + 1))}
              disabled={safeStep >= maxStepIdx}
              aria-label="Next step"
              className="rounded border border-slate-300 dark:border-slate-600 p-1 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <ChevronRight size={12} />
            </button>
          </div>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {result.steps.map((s) => {
            const active = s.stepIndex === safeStep;
            const dot =
              s.status === 'pass'
                ? 'bg-emerald-500'
                : s.status === 'fail'
                  ? 'bg-red-500'
                  : 'bg-slate-400';
            return (
              <button
                key={s.stepIndex}
                type="button"
                onClick={() => setSelectedStep(s.stepIndex)}
                className={`flex shrink-0 flex-col items-start rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                  active
                    ? 'border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/30'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${dot}`} />
                  <span className="font-mono text-[11px] font-medium">
                    {s.stepIndex}. {formatActionToken(s.action)}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-slate-400">
                  T+{formatDurationToken(s.clockMs)} · d={s.depth}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Focused Step Inspector */}
      {snap && <StepInspector snapshot={snap} />}

      {/* Real Wall Clock & Analytics Preview at this step */}
      {snap && <StepUiPreview snapshot={snap} />}

      {/* Script & Parsed Metrics Dialog */}
      <ScenarioDialog
        open={scriptDialogOpen}
        onClose={() => setScriptDialogOpen(false)}
        title={`Script — ${result.scenario.title}`}
        subtitle={`${result.parsedStatements.length} parsed statements`}
        data-testid="scenario-script-dialog"
      >
        <div className="space-y-3">
          <pre className="overflow-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-xs">
            {result.scenario.script}
          </pre>
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Parsed Metrics
            </div>
            {result.parsedStatements.map((stmt, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-2 text-xs"
              >
                <div className="font-mono">
                  <span className="mr-2 text-slate-400">L{stmt.line}</span>
                  {stmt.raw}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {stmt.metrics.map((m, mi) => (
                    <span
                      key={mi}
                      className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 font-mono text-[10px]"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </ScenarioDialog>

      {/* Raw .md Dialog */}
      <ScenarioDialog
        open={rawMdDialogOpen}
        onClose={() => setRawMdDialogOpen(false)}
        title={file}
        subtitle={`packages/lang/tests/fixtures/runtime/${file}`}
        data-testid="scenario-raw-md-dialog"
      >
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(raw).then(() => {
                setCopiedMd(true);
                setTimeout(() => setCopiedMd(false), 1500);
              });
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
          >
            {copiedMd ? <Check size={12} /> : <Copy size={12} />}
            {copiedMd ? 'Copied .md' : 'Copy .md'}
          </button>
          <pre className="max-h-96 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 font-mono text-[11px]">
            {raw}
          </pre>
        </div>
      </ScenarioDialog>
    </div>
  );
}
