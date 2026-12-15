/**
 * Interactive Runtime Scenario Builder (workflow-first layout).
 *
 * Focuses the main canvas on the 3-step loop:
 *   1. Edit Whiteboard Script & Trace Assertions (left)
 *   2. Step deterministically with MockClock & scrub the timeline (top right)
 *   3. Inspect the active step, Wall Clock, and Dual-Lens Trace/Analytics (right & bottom)
 *
 * Secondary details (Parsed Statement Metrics, Scenario Options, Extra Step
 * Controls, and Unified `.scenario.md` Export) live cleanly inside popovers & dialogs.
 */

import { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  FastForward,
  FileCode2,
  Flag,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  SkipForward,
  Square,
  Undo2,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatActionToken,
  formatDurationToken,
  parseDurationToken,
  runRuntimeScenario,
  type RuntimeScenario,
  type RuntimeScenarioAction,
  type RuntimeScenarioStep,
  type RuntimeStepExpectation,
} from '@bitcobblers/wod-wiki-engine';
import type { RuntimeScenarioDialect } from '@bitcobblers/wod-wiki-lang';
import { useCodeMirror } from '../workbench/LanguageWorkbench';
import { ScenarioDialog, ScenarioPopover } from './OverlayPrimitives';
import {
  buildPresetScenarios,
  formatUnifiedScenarioMarkdown,
  parseScenarioForBuilder,
  resolveInitialPreset,
  sanitizeScenarioFilename,
  type ExtraScenarioSection,
  type ParsedBuilderScenario,
  type ScenarioPresetEntry,
  type UnifiedScenarioCapability,
} from './scenarioCodec';
import { StepInspector } from './StepInspector';
import { StepUiPreview } from './StepUiPreview';

const UNIFIED_SCENARIO_MODULES = import.meta.glob<string>(
  '../../../../packages/engine/tests/scenarios/**/*.scenario.md',
  { query: '?raw', import: 'default', eager: true },
);

const LEGACY_RUNTIME_MODULES = import.meta.glob<string>(
  '../../../../packages/lang/tests/fixtures/runtime/*.md',
  { query: '?raw', import: 'default', eager: true },
);

const PRESET_SCENARIOS: ScenarioPresetEntry[] = buildPresetScenarios(
  UNIFIED_SCENARIO_MODULES,
  LEGACY_RUNTIME_MODULES,
);

const CAPABILITY_LABELS: Record<ScenarioPresetEntry['capability'], string> = {
  protocols: 'Protocols (packages/engine/tests/scenarios/protocols)',
  analytics: 'Analytics (packages/engine/tests/scenarios/analytics)',
  queries: 'Queries (packages/engine/tests/scenarios/queries)',
  language: 'Language / Parse-Only (packages/engine/tests/scenarios/language)',
  lifecycle: 'Lifecycle (packages/engine/tests/scenarios/lifecycle)',
  runtime: 'Runtime Fixtures (legacy)',
};

const PRESET_GROUPS: Array<{
  capability: ScenarioPresetEntry['capability'];
  label: string;
  items: ScenarioPresetEntry[];
}> = (() => {
  const byCap = new Map<ScenarioPresetEntry['capability'], ScenarioPresetEntry[]>();
  for (const preset of PRESET_SCENARIOS) {
    const list = byCap.get(preset.capability) ?? [];
    list.push(preset);
    byCap.set(preset.capability, list);
  }
  return Array.from(byCap.entries()).map(([capability, items]) => ({
    capability,
    label: CAPABILITY_LABELS[capability],
    items,
  }));
})();

const DEFAULT_SCRIPT = '(3) :60 EMOM\n  5 Pullups';

export interface RuntimeScenarioBuilderProps {
  initialPreset?: string;
  /** Optional raw `.scenario.md` or `.md` content to preload. */
  initialRaw?: string;
  /** Optional target filename when revising an existing fixture. */
  initialFile?: string;
  /** Optional callback to exit Revise mode. */
  onExitRevise?: () => void;
  'data-testid'?: string;
}

export function RuntimeScenarioBuilder({
  initialPreset = 'emom-basic',
  initialRaw,
  initialFile,
  onExitRevise,
  'data-testid': testId = 'runtime-scenario-builder',
}: RuntimeScenarioBuilderProps) {
  const initialEntry = useMemo(
    () => (initialRaw === undefined ? resolveInitialPreset(PRESET_SCENARIOS, initialPreset) : undefined),
    [initialRaw, initialPreset],
  );

  const initialParsed: ParsedBuilderScenario = useMemo(() => {
    if (initialRaw !== undefined) {
      return parseScenarioForBuilder(initialRaw, initialFile ?? 'custom.scenario.md');
    }
    if (initialEntry) {
      return initialEntry.parsed;
    }
    return {
      runtime: {
        title: 'Custom Runtime Scenario',
        dialect: 'time',
        script: DEFAULT_SCRIPT,
        steps: [{ action: { kind: 'start' } }],
      },
      hasTimeline: true,
      meta: { capability: 'protocols', extraSections: [] },
    };
  }, [initialRaw, initialFile, initialEntry]);

  const initialScenario = initialParsed.runtime;

  const [selectedPresetId, setSelectedPresetId] = useState<string>(() => initialEntry?.id ?? '');
  const [activeFile, setActiveFile] = useState<string | null>(
    () => initialFile ?? initialEntry?.file ?? null,
  );
  const [capability, setCapability] = useState<UnifiedScenarioCapability | ''>(
    initialParsed.meta.capability ?? '',
  );
  const [matchMode, setMatchMode] = useState<'closed' | 'subset' | undefined>(
    initialParsed.meta.match,
  );
  const [withoutDialects, setWithoutDialects] = useState<boolean | undefined>(
    initialParsed.meta.withoutDialects,
  );
  const [startedAt, setStartedAt] = useState<string | undefined>(initialParsed.meta.startedAt);
  const [extraSections, setExtraSections] = useState<ExtraScenarioSection[]>(
    initialParsed.meta.extraSections,
  );
  const [hasTimeline, setHasTimeline] = useState<boolean>(initialParsed.hasTimeline);

  const [title, setTitle] = useState(initialScenario.title);
  const [description, setDescription] = useState(initialScenario.description ?? '');
  const [dialect, setDialect] = useState<RuntimeScenarioDialect>(initialScenario.dialect ?? 'time');
  const [sport, setSport] = useState(initialScenario.sport ?? '');
  const [tagsText, setTagsText] = useState((initialScenario.tags ?? []).join(', '));
  const [propertySources, setPropertySources] = useState(initialScenario.propertySources);
  const [userProfile, setUserProfile] = useState(initialScenario.userProfile);
  const [references, setReferences] = useState(initialScenario.references);
  const [script, setScript] = useState(initialScenario.script);
  const [steps, setSteps] = useState<RuntimeScenarioStep[]>(initialScenario.steps);
  const [assertions, setAssertions] = useState<string[]>(initialScenario.assertions ?? []);
  const [newAssertion, setNewAssertion] = useState('');
  const [selectedStep, setSelectedStep] = useState<number>(
    Math.max(0, initialScenario.steps.length - 1),
  );
  const [customTick, setCustomTick] = useState('45s');
  const [tickError, setTickError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Progressive-disclosure overlays
  const [parsedDialogOpen, setParsedDialogOpen] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [moreStepsOpen, setMoreStepsOpen] = useState(false);

  const editorHost = useRef<HTMLDivElement>(null);
  const { setDoc } = useCodeMirror(editorHost, initialScenario.script, 'whiteboard', setScript);

  const parsedTags = useMemo(
    () =>
      tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    [tagsText],
  );

  const scenario: RuntimeScenario = useMemo(
    () => ({
      title: title.trim() || 'Untitled Scenario',
      ...(description.trim() ? { description: description.trim() } : {}),
      dialect,
      ...(sport ? { sport } : {}),
      ...(parsedTags.length > 0 ? { tags: parsedTags } : {}),
      ...(propertySources && propertySources.length > 0 ? { propertySources } : {}),
      ...(userProfile ? { userProfile } : {}),
      ...(references ? { references } : {}),
      script,
      steps,
      ...(assertions.length > 0 ? { assertions } : {}),
    }),
    [
      title,
      description,
      dialect,
      sport,
      parsedTags,
      propertySources,
      userProfile,
      references,
      script,
      steps,
      assertions,
    ],
  );

  const result = useMemo(() => runRuntimeScenario(scenario), [scenario]);
  const markdownText = useMemo(
    () =>
      formatUnifiedScenarioMarkdown(scenario, {
        ...(capability ? { capability } : {}),
        ...(matchMode ? { match: matchMode } : {}),
        ...(withoutDialects ? { withoutDialects } : {}),
        ...(startedAt ? { startedAt } : {}),
        extraSections,
      }),
    [scenario, capability, matchMode, withoutDialects, startedAt, extraSections],
  );

  const safeSelected = Math.min(selectedStep, Math.max(0, result.steps.length - 1));
  const currentSnapshot = result.steps[safeSelected];

  const appendStep = (action: RuntimeScenarioAction) => {
    setHasTimeline(true);
    setSteps((prev) => {
      const next = [...prev, { action }];
      setSelectedStep(next.length - 1);
      return next;
    });
  };

  const undoStep = () => {
    setSteps((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.slice(0, -1);
      setSelectedStep(Math.min(safeSelected, next.length - 1));
      return next;
    });
  };

  const resetSteps = () => {
    setSteps([{ action: { kind: 'start' }, note: 'Initial waiting state' }]);
    setSelectedStep(0);
  };

  const loadPreset = (id: string) => {
    const found = PRESET_SCENARIOS.find((p) => p.id === id);
    if (!found) return;
    const loaded = found.parsed;
    setSelectedPresetId(found.id);
    setActiveFile(found.file);
    setCapability(loaded.meta.capability ?? '');
    setMatchMode(loaded.meta.match);
    setWithoutDialects(loaded.meta.withoutDialects);
    setStartedAt(loaded.meta.startedAt);
    setExtraSections(loaded.meta.extraSections);
    setHasTimeline(loaded.hasTimeline);
    setTitle(loaded.runtime.title);
    setDescription(loaded.runtime.description ?? '');
    setDialect(loaded.runtime.dialect ?? 'time');
    setSport(loaded.runtime.sport ?? '');
    setTagsText((loaded.runtime.tags ?? []).join(', '));
    setPropertySources(loaded.runtime.propertySources);
    setUserProfile(loaded.runtime.userProfile);
    setReferences(loaded.runtime.references);
    setScript(loaded.runtime.script);
    setDoc(loaded.runtime.script);
    setSteps(loaded.runtime.steps);
    setAssertions(loaded.runtime.assertions ?? []);
    setSelectedStep(Math.max(0, loaded.runtime.steps.length - 1));
  };

  const updateStepNote = (idx: number, note: string) => {
    setSteps((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, ...(note ? { note } : { note: undefined }) } : s)),
    );
  };

  const updateStepExpect = (idx: number, expect: RuntimeStepExpectation | undefined) => {
    setSteps((prev) =>
      prev.map((s, i) => {
        if (i !== idx) return s;
        const next = { ...s };
        if (expect && Object.keys(expect).length > 0) {
          next.expect = expect;
        } else {
          delete next.expect;
        }
        return next;
      }),
    );
  };

  const pinTraceAssertion = (expr: string) => {
    const trimmed = expr.trim();
    if (!trimmed) return;
    setAssertions((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
  };

  const removeTraceAssertion = (expr: string) => {
    setAssertions((prev) => prev.filter((a) => a !== expr));
  };

  const handleAddAssertion = () => {
    if (!newAssertion.trim()) return;
    pinTraceAssertion(newAssertion);
    setNewAssertion('');
  };

  const handleCustomTick = () => {
    try {
      const ms = parseDurationToken(customTick);
      setTickError(null);
      appendStep({ kind: 'tick', ms });
      setMoreStepsOpen(false);
    } catch (e) {
      setTickError(e instanceof Error ? e.message : String(e));
    }
  };

  const fileName = activeFile ? sanitizeScenarioFilename(activeFile) : sanitizeScenarioFilename(title);
  const targetFolder = capability ? `packages/engine/tests/scenarios/${capability}` : 'packages/engine/tests/scenarios/protocols';

  const handleCopyScenarioMarkdown = () => {
    void navigator.clipboard?.writeText(markdownText).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const failedAssertionSet = useMemo(
    () => new Set(result.assertionDiffs.map((d) => d.expression)),
    [result.assertionDiffs],
  );

  return (
    <div className="space-y-4 p-4 bg-background text-foreground" data-testid={testId}>
      {/* Calm Header Bar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5">
        {onExitRevise && (
          <button
            type="button"
            onClick={onExitRevise}
            data-testid="scenario-exit-revise"
            className="inline-flex items-center gap-1 rounded-md border border-field-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
          >
            <ArrowLeft size={12} /> View Mode
          </button>
        )}

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="Scenario title"
          className="w-60 rounded-md border border-field-border bg-background px-2.5 py-1 text-xs font-semibold text-foreground"
        />

        {!onExitRevise && (
          <select
            aria-label="Load preset scenario"
            onChange={(e) => {
              if (e.target.value) loadPreset(e.target.value);
            }}
            value={selectedPresetId}
            className="rounded-md border border-field-border bg-background px-2 py-1 text-xs text-foreground"
            data-testid="scenario-preset-select"
          >
            {PRESET_GROUPS.map((group) => (
              <optgroup key={group.capability} label={group.label}>
                {group.items.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.file}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        )}

        {capability && (
          <span
            className="rounded-full bg-primary/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-primary"
            data-testid="scenario-capability-badge"
          >
            {capability}
          </span>
        )}

        {!hasTimeline && (
          <span
            className="rounded-full bg-warning/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-warning"
            data-testid="scenario-parse-only-badge"
            title="This fixture has no ## Timeline section; step interactively with MockClock to build one."
          >
            parse-only
          </span>
        )}

        <span
          className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
            dialect === 'log'
              ? 'bg-metric-rounds/15 text-metric-rounds'
              : 'bg-metric-time/15 text-metric-time'
          }`}
          data-testid="scenario-dialect-badge"
        >
          {dialect}
        </span>

        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            result.status === 'pass'
              ? 'bg-success/15 text-success'
              : 'bg-destructive/15 text-destructive'
          }`}
          data-testid="scenario-status-pill"
        >
          {result.passedChecks} passed · {result.failedChecks} failed
        </span>

        {/* Secondary details tucked behind Popovers & Dialogs */}
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setParsedDialogOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-field-border bg-card px-2.5 py-1 text-xs text-foreground hover:bg-muted"
            data-testid="open-parsed-dialog"
          >
            <Code2 size={13} />
            Parsed ({result.parsedStatements.length})
          </button>

          <ScenarioPopover
            open={optionsOpen}
            onOpenChange={setOptionsOpen}
            widthClass="w-80"
            trigger={
              <button
                type="button"
                onClick={() => setOptionsOpen((o) => !o)}
                aria-expanded={optionsOpen}
                aria-haspopup="dialog"
                className="inline-flex items-center gap-1.5 rounded-md border border-field-border bg-card px-2.5 py-1 text-xs text-foreground hover:bg-muted"
                data-testid="open-options-popover"
              >
                <SlidersHorizontal size={12} />
                Options
              </button>
            }
          >
            <div className="space-y-2.5 text-xs">
              <div className="font-semibold text-foreground">
                Scenario Options
              </div>
              <label className="block space-y-1">
                <span className="text-[11px] text-muted-foreground">
                  Capability suite
                </span>
                <select
                  aria-label="Capability suite"
                  value={capability}
                  onChange={(e) => setCapability(e.target.value as UnifiedScenarioCapability | '')}
                  data-testid="scenario-capability-select"
                  className="w-full rounded border border-field-border bg-background px-2 py-1 text-xs text-foreground"
                >
                  <option value="">None (unscoped)</option>
                  <option value="protocols">protocols</option>
                  <option value="analytics">analytics</option>
                  <option value="queries">queries</option>
                  <option value="language">language</option>
                  <option value="lifecycle">lifecycle</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-muted-foreground">
                  Block dialect
                </span>
                <select
                  aria-label="Block dialect"
                  value={dialect}
                  onChange={(e) => setDialect(e.target.value as RuntimeScenarioDialect)}
                  data-testid="scenario-dialect-select"
                  className="w-full rounded border border-field-border bg-background px-2 py-1 text-xs text-foreground"
                >
                  <option value="time">time (timed workouts: wod / time)</option>
                  <option value="log">log (strength / rep logging)</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-muted-foreground">
                  Sport dialect
                </span>
                <select
                  aria-label="Sport dialect"
                  value={sport}
                  onChange={(e) => setSport(e.target.value)}
                  className="w-full rounded border border-field-border bg-background px-2 py-1 text-xs text-foreground"
                >
                  <option value="">Default (all dialects)</option>
                  <option value="crossfit">crossfit</option>
                  <option value="climb">climb</option>
                  <option value="yoga">yoga</option>
                  <option value="cardio">cardio</option>
                  <option value="habits">habits</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-muted-foreground">
                  Tags (comma-separated)
                </span>
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="e.g. strength, barbell"
                  aria-label="Scenario tags"
                  data-testid="scenario-tags-input"
                  className="w-full rounded border border-field-border bg-background px-2 py-1 text-xs text-foreground placeholder:text-field-placeholder"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-muted-foreground">
                  Description (for reviewers)
                </span>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what this scenario validates…"
                  aria-label="Scenario description"
                  className="w-full rounded border border-field-border bg-background px-2 py-1 text-xs text-foreground placeholder:text-field-placeholder"
                />
              </label>
            </div>
          </ScenarioPopover>

          <button
            type="button"
            onClick={handleCopyScenarioMarkdown}
            className="inline-flex items-center gap-1.5 rounded-md border border-field-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
            data-testid="scenario-quick-copy-md"
            title={`Copy unified .scenario.md for ${targetFolder}/${fileName}`}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? 'Copied .scenario.md' : 'Copy as .scenario.md'}
          </button>

          <button
            type="button"
            onClick={() => setExportDialogOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            data-testid="open-export-dialog"
          >
            <FileCode2 size={13} />
            Export .scenario.md
          </button>
        </div>
      </div>

      {/* Main 2-column workflow */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Focused Script Editor + Scenario Trace Assertions */}
        <div className="lg:col-span-4 space-y-3">
          <div className="rounded-xl border border-border overflow-hidden bg-card">
            <div className="flex items-center justify-between border-b border-border bg-muted/50 px-3 py-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                1. Whiteboard Script
              </span>
              <div className="flex items-center gap-1">
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                  ```{dialect === 'log' ? 'log' : 'wod'}
                </span>
                {sport && (
                  <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                    :{sport}
                  </span>
                )}
              </div>
            </div>
            <div ref={editorHost} className="min-h-[180px] text-xs" />
            <div className="flex items-center justify-between border-t border-border bg-muted/40 px-3 py-1.5 text-[11px] text-muted-foreground">
              <span>{result.parsedStatements.length} statements parsed</span>
              <button
                type="button"
                onClick={() => setParsedDialogOpen(true)}
                className="font-medium text-primary hover:underline"
              >
                Inspect metrics
              </button>
            </div>
          </div>

          {result.parseErrors.length > 0 && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 font-mono text-[11px] text-destructive">
              {result.parseErrors.map((err, i) => (
                <div key={i}>
                  Line {err.line}: {err.message}
                </div>
              ))}
            </div>
          )}

          {/* Scenario-level ## Assertions editor */}
          <div
            className="rounded-xl border border-border bg-card p-3 space-y-2"
            data-testid="scenario-assertions-editor"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                ## Assertions ({assertions.length})
              </span>
              {!assertions.includes('invariants') && (
                <button
                  type="button"
                  onClick={() => pinTraceAssertion('invariants')}
                  className="text-[10px] font-medium text-primary hover:underline"
                >
                  + invariants
                </button>
              )}
            </div>

            {assertions.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                Pin metrics from the Trace &amp; Analytics panel below or add a trace query expression.
              </p>
            ) : (
              <div className="space-y-1">
                {assertions.map((expr) => {
                  const failed = failedAssertionSet.has(expr);
                  return (
                    <div
                      key={expr}
                      className={`flex items-start gap-1.5 rounded-md border px-2 py-1 font-mono text-[10px] ${
                        failed
                          ? 'border-destructive/40 bg-destructive/10 text-destructive'
                          : 'border-success/40 bg-success/10 text-success'
                      }`}
                    >
                      {failed ? (
                        <XCircle size={11} className="mt-0.5 shrink-0" />
                      ) : (
                        <CheckCircle2 size={11} className="mt-0.5 shrink-0" />
                      )}
                      <span className="flex-1 break-all">{expr}</span>
                      <button
                        type="button"
                        onClick={() => removeTraceAssertion(expr)}
                        aria-label={`Remove ${expr}`}
                        className="shrink-0 hover:opacity-80"
                      >
                        <X size={10} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex gap-1 pt-1">
              <input
                type="text"
                value={newAssertion}
                onChange={(e) => setNewAssertion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddAssertion();
                  }
                }}
                placeholder='e.g. analytics[metric="rep"] == 15'
                aria-label="Add trace assertion"
                data-testid="scenario-assertion-input"
                className="flex-1 rounded border border-field-border bg-background px-2 py-1 font-mono text-[11px] text-foreground placeholder:text-field-placeholder"
              />
              <button
                type="button"
                onClick={handleAddAssertion}
                data-testid="scenario-assertion-add"
                className="inline-flex items-center gap-0.5 rounded bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:bg-primary/90"
              >
                <Plus size={11} /> Add
              </button>
            </div>
          </div>

          {/* Unified .scenario.md extra sections (## Expect Parse, ## Expect Errors, ## Queries, ## Lifecycle) */}
          {extraSections.length > 0 && (
            <div
              className="rounded-xl border border-border bg-card p-3 space-y-2"
              data-testid="scenario-extra-sections"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Unified Spec Sections ({extraSections.length})
                </span>
                {matchMode && (
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                    match: {matchMode}
                  </span>
                )}
              </div>
              <div className="space-y-2">
                {extraSections.map((sec) => (
                  <div
                    key={sec.name}
                    className="rounded-lg border border-border bg-muted/40 p-2"
                  >
                    <div className="mb-1 font-mono text-[10px] font-semibold text-primary">
                      ## {sec.name}
                    </div>
                    <pre
                      tabIndex={0}
                      role="region"
                      aria-label={`${sec.name} section source`}
                      className="max-h-36 overflow-auto overflow-x-auto whitespace-pre-wrap break-words font-mono text-[10px] text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      {sec.body}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Stepper + Timeline + Active Step Inspector */}
        <div className="lg:col-span-8 space-y-3">
          {/* Streamlined MockClock Stepper Bar */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              2. Step
            </span>
            <button
              type="button"
              onClick={() => appendStep({ kind: 'next' })}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              data-testid="step-btn-next"
            >
              <SkipForward size={12} /> Next
            </button>
            {[
              { label: '+30s', ms: 30_000 },
              { label: '+1:00', ms: 60_000 },
            ].map((t) => (
              <button
                key={t.label}
                type="button"
                onClick={() => appendStep({ kind: 'tick', ms: t.ms })}
                className="inline-flex items-center gap-1 rounded-md border border-field-border bg-background px-2.5 py-1 font-mono text-xs text-foreground hover:bg-muted"
                data-testid={`step-btn-tick-${t.ms}`}
              >
                <FastForward size={11} /> {t.label}
              </button>
            ))}

            <ScenarioPopover
              open={moreStepsOpen}
              onOpenChange={setMoreStepsOpen}
              align="left"
              widthClass="w-72"
              trigger={
                <button
                  type="button"
                  onClick={() => setMoreStepsOpen((o) => !o)}
                  aria-expanded={moreStepsOpen}
                  aria-haspopup="menu"
                  className="inline-flex items-center gap-1 rounded-md border border-field-border bg-background px-2.5 py-1 text-xs text-foreground hover:bg-muted"
                  data-testid="step-more-trigger"
                >
                  More <ChevronDown size={11} />
                </button>
              }
            >
              <div className="space-y-2.5 text-xs">
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Quick Ticks
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[
                      { label: '+5s', ms: 5_000 },
                      { label: '+15s', ms: 15_000 },
                      { label: '+2:00', ms: 120_000 },
                    ].map((t) => (
                      <button
                        key={t.label}
                        type="button"
                        onClick={() => {
                          appendStep({ kind: 'tick', ms: t.ms });
                          setMoreStepsOpen(false);
                        }}
                        className="rounded border border-field-border bg-card px-2 py-1 font-mono text-[11px] text-foreground hover:bg-muted"
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Custom Tick
                  </div>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={customTick}
                      onChange={(e) => setCustomTick(e.target.value)}
                      aria-label="Custom tick duration"
                      placeholder="e.g. 45s or 1:30"
                      className="flex-1 rounded border border-field-border bg-background px-2 py-1 font-mono text-xs text-foreground placeholder:text-field-placeholder"
                    />
                    <button
                      type="button"
                      onClick={handleCustomTick}
                      className="rounded bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                    >
                      Tick
                    </button>
                  </div>
                  {tickError && (
                    <div className="mt-1 font-mono text-[10px] text-destructive">
                      {tickError}
                    </div>
                  )}
                </div>

                <div className="border-t border-border pt-2">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Session Actions
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        appendStep({ kind: 'pause' });
                        setMoreStepsOpen(false);
                      }}
                      data-testid="step-btn-pause"
                      className="inline-flex items-center gap-1 rounded border border-field-border bg-card px-2 py-1 text-[11px] text-foreground hover:bg-muted"
                    >
                      <Pause size={10} /> Pause
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        appendStep({ kind: 'resume' });
                        setMoreStepsOpen(false);
                      }}
                      data-testid="step-btn-resume"
                      className="inline-flex items-center gap-1 rounded border border-field-border bg-card px-2 py-1 text-[11px] text-foreground hover:bg-muted"
                    >
                      <Play size={10} /> Resume
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        appendStep({ kind: 'abort' });
                        setMoreStepsOpen(false);
                      }}
                      data-testid="step-btn-abort"
                      className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-card px-2 py-1 text-[11px] text-destructive hover:bg-destructive/10"
                    >
                      <Square size={10} /> Abort
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        appendStep({ kind: 'finalize' });
                        setMoreStepsOpen(false);
                      }}
                      data-testid="step-btn-finalize"
                      className="inline-flex items-center gap-1 rounded border border-success/40 bg-card px-2 py-1 text-[11px] text-success hover:bg-success/10"
                    >
                      <Flag size={10} /> Finalize
                    </button>
                  </div>
                </div>
              </div>
            </ScenarioPopover>

            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={undoStep}
                disabled={steps.length <= 1}
                className="inline-flex items-center gap-1 rounded-md border border-field-border bg-card px-2 py-1 text-xs text-foreground hover:bg-muted disabled:opacity-40"
                title="Undo last step"
                data-testid="step-btn-undo"
              >
                <Undo2 size={12} /> Undo
              </button>
              <button
                type="button"
                onClick={resetSteps}
                className="inline-flex items-center gap-1 rounded-md border border-field-border bg-card px-2 py-1 text-xs text-foreground hover:bg-muted"
                title="Reset timeline"
                data-testid="step-btn-reset"
              >
                <RotateCcw size={12} /> Reset
              </button>
            </div>
          </div>

          {/* Scrubbable Step Filmstrip */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Timeline ({result.steps.length} steps)
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedStep((s) => Math.max(0, s - 1))}
                  disabled={safeSelected <= 0}
                  className="rounded border border-field-border bg-card p-1 text-foreground hover:bg-muted disabled:opacity-40"
                  aria-label="Previous step"
                >
                  <ChevronLeft size={12} />
                </button>
                <span className="font-mono text-[11px] px-1 tabular-nums text-foreground">
                  {safeSelected + 1} / {Math.max(1, result.steps.length)}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedStep((s) => Math.min(result.steps.length - 1, s + 1))
                  }
                  disabled={safeSelected >= result.steps.length - 1}
                  className="rounded border border-field-border bg-card p-1 text-foreground hover:bg-muted disabled:opacity-40"
                  aria-label="Next step"
                >
                  <ChevronRight size={12} />
                </button>
              </div>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-label="Scenario timeline steps"
              className="flex gap-1.5 overflow-x-auto pb-1 focus-visible:outline-2 focus-visible:outline-ring"
              data-testid="step-filmstrip"
            >
              {result.steps.map((snap) => {
                const isSelected = snap.stepIndex === safeSelected;
                const statusDot =
                  snap.status === 'pass'
                    ? 'bg-success'
                    : snap.status === 'fail'
                      ? 'bg-destructive'
                      : 'bg-muted-foreground';
                return (
                  <button
                    key={snap.stepIndex}
                    type="button"
                    onClick={() => setSelectedStep(snap.stepIndex)}
                    data-testid={`filmstrip-step-${snap.stepIndex}`}
                    className={`flex shrink-0 flex-col items-start gap-0.5 rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                      isSelected
                        ? 'border-primary bg-primary/10 ring-1 ring-primary/40'
                        : 'border-border bg-card hover:bg-muted/60'
                    }`}
                  >
                    <div className="flex w-full items-center gap-1.5">
                      <span className={`h-2 w-2 rounded-full ${statusDot}`} />
                      <span className="font-mono text-[11px] font-semibold text-foreground">
                        {snap.stepIndex}. {formatActionToken(snap.action)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                      <span>T+{formatDurationToken(snap.clockMs)}</span>
                      <span>· d={snap.depth}</span>
                      {snap.pushedBlocks.length > 0 && (
                        <span className="text-success">
                          +{snap.pushedBlocks.length}
                        </span>
                      )}
                      {snap.poppedBlocks.length > 0 && (
                        <span className="text-destructive">
                          -{snap.poppedBlocks.length}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Focused Active Step Inspector */}
          {currentSnapshot && (
            <StepInspector
              snapshot={currentSnapshot}
              editable
              onUpdateNote={(note) => updateStepNote(safeSelected, note)}
              onUpdateExpect={(exp) => updateStepExpect(safeSelected, exp)}
            />
          )}
        </div>
      </div>

      {/* Real Wall Clock & Dual-Lens Trace/Analytics Preview */}
      {currentSnapshot && (
        <StepUiPreview
          snapshot={currentSnapshot}
          trace={result.trace}
          outputs={result.outputs}
          finalizedAnalytics={result.finalizedAnalytics}
          assertionDiffs={result.assertionDiffs}
          pinnedAssertions={assertions}
          onPinAssertion={pinTraceAssertion}
          onRemoveAssertion={removeTraceAssertion}
          onDispatchAction={appendStep}
        />
      )}

      {/* Parsed Statements & Metrics Dialog */}
      <ScenarioDialog
        open={parsedDialogOpen}
        onClose={() => setParsedDialogOpen(false)}
        title="Parsed Statements & Metrics"
        subtitle={`${result.parsedStatements.length} statements parsed${sport ? ` (sport: ${sport})` : ''}`}
        data-testid="parsed-metrics-dialog"
      >
        {result.parsedStatements.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-foreground">
            No statements parsed yet.
          </div>
        ) : (
          <div className="space-y-2">
            {result.parsedStatements.map((stmt, idx) => (
              <div
                key={idx}
                className="rounded-lg border border-border bg-muted/40 p-2.5 text-xs"
              >
                <div className="font-mono text-foreground">
                  <span className="mr-2 text-muted-foreground">L{stmt.line}</span>
                  {stmt.raw}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {stmt.metrics.map((m, mi) => (
                    <span
                      key={mi}
                      className="rounded bg-card border border-border px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </ScenarioDialog>

      {/* Export Unified Scenario Dialog */}
      <ScenarioDialog
        open={exportDialogOpen}
        onClose={() => setExportDialogOpen(false)}
        title="Export Unified Scenario (.scenario.md)"
        subtitle={`Drop into ${targetFolder}/${fileName} — discovered automatically by packages/engine Vitest & Storybook.`}
        data-testid="export-markdown-dialog"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`data:text/markdown;charset=utf-8,${encodeURIComponent(markdownText)}`}
              download={fileName}
              className="inline-flex items-center gap-1.5 rounded-md border border-field-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
              data-testid="scenario-download-md"
            >
              <Download size={13} /> Download {fileName}
            </a>
            <button
              type="button"
              onClick={handleCopyScenarioMarkdown}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              data-testid="scenario-copy-md"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copied .scenario.md' : 'Copy .scenario.md'}
            </button>
          </div>
          <pre
            tabIndex={0}
            role="region"
            aria-label="Exported scenario markdown preview"
            className="max-h-80 overflow-auto overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-muted/50 p-3 font-mono text-[11px] text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            data-testid="scenario-markdown-preview"
          >
            {markdownText}
          </pre>
        </div>
      </ScenarioDialog>
    </div>
  );
}
