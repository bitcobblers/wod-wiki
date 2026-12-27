import { useMemo, useState } from 'react'
import { ArrowRight, Plus, RotateCcw, X } from 'lucide-react'
import {
  blockContentId,
  reconcileNoteBlocks,
  type EventRecord,
  type Session,
  type StoredOutputStatement,
} from '@bitcobblers/wod-wiki-core'
import {
  dashboardSlug,
  toSummaryEventRows,
  type QueryBlockObject,
  type RowsRun,
  type WidgetSpec,
} from '@bitcobblers/wod-wiki-wql'
import { parseFrontmatter } from '@/lib/frontmatter'
import { dashboardViewPath } from '@/lib/routes'
import { TEST_IDS } from '@/lib/testIds'
import { cn } from '@/lib/utils'
import { useOptionalNavigate } from '@/hooks/useOptionalNavigate'
import { storageService } from '@/services/storage'
import { dashboardNotes } from '../services/dashboardNotes'

export interface LiveRunRoundSplit {
  readonly round: number
  readonly durationSec: number
}

export interface LiveRunMovementSplit {
  readonly name: string
  readonly reps: number
  readonly volume: number
  readonly durationSec: number
}

export interface LiveRunSnapshot {
  readonly id: string
  readonly label: string
  readonly workout: string
  readonly completedAt: string
  readonly totalSec: number
  readonly totalReps: number
  readonly totalVolume: number
  readonly volumeUnit: string
  readonly rounds: readonly LiveRunRoundSplit[]
  readonly movements: readonly LiveRunMovementSplit[]
  readonly isSample: boolean
}

const INITIAL_SAMPLE_RUNS: readonly LiveRunSnapshot[] = [
  {
    id: 'sample-1',
    label: 'Run 1',
    workout: 'Fran Sprint',
    completedAt: 'Sample · 10m ago',
    totalSec: 222,
    totalReps: 60,
    totalVolume: 2850,
    volumeUnit: 'lb',
    rounds: [
      { round: 1, durationSec: 66 },
      { round: 2, durationSec: 76 },
      { round: 3, durationSec: 80 },
    ],
    movements: [
      { name: 'Thrusters 95 lb', reps: 30, volume: 2850, durationSec: 128 },
      { name: 'Pull-ups', reps: 30, volume: 0, durationSec: 94 },
    ],
    isSample: true,
  },
  {
    id: 'sample-2',
    label: 'Run 2',
    workout: 'Fran Sprint',
    completedAt: 'Sample · Just now',
    totalSec: 208,
    totalReps: 60,
    totalVolume: 2850,
    volumeUnit: 'lb',
    rounds: [
      { round: 1, durationSec: 63 },
      { round: 2, durationSec: 71 },
      { round: 3, durationSec: 74 },
    ],
    movements: [
      { name: 'Thrusters 95 lb', reps: 30, volume: 2850, durationSec: 118 },
      { name: 'Pull-ups', reps: 30, volume: 0, durationSec: 90 },
    ],
    isSample: true,
  },
]

const LB_PER_KG = 2.2046226218

function formatRunClock(sec: number): string {
  const safe = Math.max(0, Math.round(sec))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

function readNumericValue(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'object' && value !== null) {
    const rec = value as Record<string, unknown>
    if (typeof rec.amount === 'number' && Number.isFinite(rec.amount)) return rec.amount
    if (typeof rec.value === 'number' && Number.isFinite(rec.value)) return rec.value
  }
  return 0
}

function readUnitValue(metric: { readonly unit?: unknown; readonly value?: unknown }): string | undefined {
  if (typeof metric.unit === 'string' && metric.unit.trim()) return metric.unit.trim()
  if (typeof metric.value === 'object' && metric.value !== null) {
    const rec = metric.value as Record<string, unknown>
    if (typeof rec.unit === 'string' && rec.unit.trim()) return rec.unit.trim()
  }
  return undefined
}

function convertVolume(amount: number, fromUnit: string, toUnit: string): number {
  const from = fromUnit.trim().toLowerCase()
  const to = toUnit.trim().toLowerCase()
  if (!Number.isFinite(amount) || from === to) return amount
  if (from === 'kg' && (to === 'lb' || to === 'lbs')) return amount * LB_PER_KG
  if ((from === 'lb' || from === 'lbs') && to === 'kg') return amount / LB_PER_KG
  return amount
}

export function rowsRunToLiveSnapshot(run: RowsRun, index: number): LiveRunSnapshot {
  const movementMap = new Map<string, { reps: number; volume: number; durationMs: number }>()
  const segmentDurationsMs: number[] = []
  const milestoneDurationsMs: number[] = []
  let detectedVolumeUnit: string | undefined

  for (const event of run.events) {
    const durationMs =
      event.timeSpan && event.timeSpan.ended !== undefined
        ? Math.max(0, event.timeSpan.ended - event.timeSpan.started)
        : 0

    if (event.outputType === 'milestone') {
      if (durationMs > 0) milestoneDurationsMs.push(durationMs)
      continue
    }

    if (event.outputType === 'segment') {
      segmentDurationsMs.push(Math.max(1000, durationMs))
      let effortLabel = event.effortSlug ?? ''
      let reps = 0
      let load = 0

      for (const m of event.metrics ?? []) {
        const type = String(m.type ?? '').toLowerCase()
        if ((type === 'effort' || type === 'action') && !effortLabel) {
          const rawLabel = 'image' in m && m.image !== undefined ? m.image : m.value
          effortLabel = String(rawLabel ?? '').trim()
        } else if (type === 'rep' || type === 'reps') {
          reps += readNumericValue(m.value)
        } else if (type === 'resistance' || type === 'weight' || type === 'load') {
          load = Math.max(load, readNumericValue(m.value))
          if (!detectedVolumeUnit) {
            detectedVolumeUnit = readUnitValue(m)
          }
        }
      }

      const name = effortLabel || event.text?.trim() || 'Movement'
      const prev = movementMap.get(name) ?? { reps: 0, volume: 0, durationMs: 0 }
      movementMap.set(name, {
        reps: prev.reps + reps,
        volume: prev.volume + (reps > 0 && load > 0 ? reps * load : 0),
        durationMs: prev.durationMs + Math.max(1000, durationMs),
      })
    }
  }

  const rawDurationSec = Math.round(run.durationMs / 1000)
  const fallbackSumSec = Math.round(
    segmentDurationsMs.reduce((sum, ms) => sum + ms, 0) / 1000,
  )
  const totalSec = Math.max(1, rawDurationSec || fallbackSumSec)

  const roundSourceMs =
    milestoneDurationsMs.length > 0
      ? milestoneDurationsMs
      : segmentDurationsMs.length > 0
        ? segmentDurationsMs
        : [totalSec * 1000]

  const rounds: LiveRunRoundSplit[] = roundSourceMs.slice(0, 12).map((ms, idx) => ({
    round: idx + 1,
    durationSec: Math.max(1, Math.round(ms / 1000)),
  }))

  const movements: LiveRunMovementSplit[] = Array.from(movementMap.entries()).map(([name, agg]) => ({
    name,
    reps: agg.reps,
    volume: Math.round(agg.volume),
    durationSec: Math.max(1, Math.round(agg.durationMs / 1000)),
  }))

  return {
    id: `live-${run.timestamp}-${index}`,
    label: `Run ${index}`,
    workout: run.summary.noteTitle || 'Live Workout',
    completedAt: 'Completed just now',
    totalSec,
    totalReps: run.summary.totalReps,
    totalVolume: Math.round(run.summary.totalVolume),
    volumeUnit: run.summary.volumeUnit?.trim() || detectedVolumeUnit || 'lb',
    rounds,
    movements,
    isSample: false,
  }
}

function createSimulatedFollowUpRun(existing: readonly LiveRunSnapshot[]): LiveRunSnapshot {
  const n = existing.length + 1
  const prev = existing[existing.length - 1]
  const baseSec = prev ? Math.max(45, Math.round(prev.totalSec * 0.94) + ((n % 3) * 3 - 2)) : 210
  const roundCount = Math.max(1, prev?.rounds.length ?? 3)
  const rounds: LiveRunRoundSplit[] = Array.from({ length: roundCount }, (_, idx) => ({
    round: idx + 1,
    durationSec: Math.max(5, Math.round((baseSec / roundCount) * (0.9 + idx * 0.08))),
  }))
  const volumeScale = n % 2 === 0 ? 1 : 1.1
  const movements: LiveRunMovementSplit[] =
    prev && prev.movements.length > 0
      ? prev.movements.map((mv) => ({
          name: mv.name,
          reps: mv.reps,
          volume: Math.round(mv.volume * volumeScale),
          durationSec: Math.max(5, Math.round((mv.durationSec / Math.max(prev.totalSec, 1)) * baseSec)),
        }))
      : [
          { name: 'Thrusters 95 lb', reps: 30, volume: Math.round(2850 * volumeScale), durationSec: Math.round(baseSec * 0.56) },
          { name: 'Pull-ups', reps: 30, volume: 0, durationSec: Math.round(baseSec * 0.44) },
        ]

  return {
    id: `sim-${Date.now()}-${n}`,
    label: `Run ${n}`,
    workout: prev?.workout ?? 'Fran Sprint',
    completedAt: 'Simulated',
    totalSec: baseSec,
    totalReps: prev?.totalReps ?? 60,
    totalVolume: Math.round((prev?.totalVolume ?? 2850) * volumeScale),
    volumeUnit: prev?.volumeUnit ?? 'lb',
    rounds,
    movements,
    isSample: true,
  }
}

export type RecipeCardId = 'pace' | 'rounds' | 'volume' | 'movements'

export interface GraphRecipeSpec {
  readonly id: RecipeCardId
  readonly label: string
  readonly description: string
  readonly wql: string
  readonly metricTone: string
}

export const GRAPH_RECIPES: readonly GraphRecipeSpec[] = [
  {
    id: 'pace',
    label: 'Run Pace',
    description: 'Average elapsed time per workout session',
    wql: 'avg:elapsed{} by {session}',
    metricTone: 'text-metric-time',
  },
  {
    id: 'rounds',
    label: 'Round Splits',
    description: 'Average elapsed split duration by round',
    wql: 'avg:elapsed{} by {round}',
    metricTone: 'text-metric-rounds',
  },
  {
    id: 'volume',
    label: 'Barbell Volume',
    description: 'Total resistance volume per workout session',
    wql: 'sum:totalVolume{} by {session}',
    metricTone: 'text-metric-resistance',
  },
  {
    id: 'movements',
    label: 'Movement Split',
    description: 'Total reps completed grouped by movement',
    wql: 'sum:reps{} by {effort}',
    metricTone: 'text-metric-effort',
  },
]

function toEffortSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'movement'
}

function buildLiveRunSummaryRecords(
  run: LiveRunSnapshot,
  session: Session,
): EventRecord[] {
  const startTime = session.startTime
  const endTime = session.endTime
  const logs: StoredOutputStatement[] = []
  let nextLogId = 1

  const pushAnalytics = (
    canonicalKey: string,
    value: number,
    unit: string,
    metadata?: Record<string, unknown>,
  ) => {
    logs.push({
      id: nextLogId++,
      outputType: 'analytics',
      timeSpan: { started: startTime, ended: endTime },
      metrics: [
        { type: 'label', value: canonicalKey, origin: 'runtime' },
        {
          type: canonicalKey,
          value,
          unit,
          origin: 'runtime',
          metadata: { canonicalKey, ...metadata },
        },
      ],
    })
  }

  if (run.totalSec > 0) {
    pushAnalytics('elapsed', Math.round(run.totalSec * 1000), 'ms')
  }

  if (run.totalVolume > 0) {
    pushAnalytics('totalVolume', run.totalVolume, run.volumeUnit || 'lb')
  }

  for (const round of run.rounds) {
    if (round.durationSec > 0) {
      pushAnalytics('elapsed', Math.round(round.durationSec * 1000), 'ms', {
        groupTags: { round: String(round.round) },
      })
    }
  }

  for (const movement of run.movements) {
    if (movement.reps > 0) {
      const slug = toEffortSlug(movement.name)
      pushAnalytics('reps', movement.reps, 'reps', {
        effortSlug: slug,
      })
    }
  }

  return toSummaryEventRows(logs, {
    noteId: session.noteId,
    resultId: session.id,
    blockId: session.blockId,
    blockVersion: session.blockVersion,
    origin: session.origin,
    workoutTimestamp: endTime,
  }).map((row) => {
    const metric = row.metrics[0]
    if (metric && typeof metric.value === 'number') {
      return {
        ...row,
        reducerStats: {
          observedCount: 1,
          sum: metric.value,
          min: metric.value,
          max: metric.value,
        },
      }
    }
    return row
  })
}

const LIVE_RUN_TX_STORES = [
  'notes',
  'block_revisions',
  'block_index',
  'block_efforts',
  'block_equipment',
  'efforts',
  'equipment',
  'tags',
  'note_tags',
  'tag_types',
  'sessions',
  'events',
] as const

/**
 * Persist completed landing-page runs as real IndexedDB notes, sessions, and
 * WQL summary events so saved dashboards query non-empty telemetry (WW-334).
 */
export async function persistLiveRunsToStorage(
  liveRuns: readonly LiveRunSnapshot[],
): Promise<void> {
  const realRuns = liveRuns.filter((r) => !r.isSample)
  if (realRuns.length === 0) return

  const now = Date.now()
  for (let idx = 0; idx < realRuns.length; idx++) {
    const run = realRuns[idx]!
    const sessionId = `tour-live-${run.id}`
    if (await storageService.getSessionById(sessionId)) continue

    const parsedCompleted =
      typeof run.completedAt === 'number' && Number.isFinite(run.completedAt)
        ? run.completedAt
        : Date.parse(String(run.completedAt))
    const endTime = Number.isFinite(parsedCompleted) ? parsedCompleted : now + idx
    const durationMs = Math.max(0, Math.round(run.totalSec * 1000))
    const noteId = `tour-live-note-${run.id}`
    const blockId = 'landing-showcase'
    const movementLines =
      run.movements.length > 0
        ? run.movements.map((m) => (m.reps > 0 ? `${m.reps} ${m.name}` : m.name)).join('\n')
        : `${Math.max(1, run.totalReps)} ${run.workout || 'Workout'}`
    const rawContent = `# ${run.workout || 'Workout'}\n\n\`\`\`wod\n${movementLines}\n\`\`\`\n`
    const blocks = reconcileNoteBlocks(rawContent, {
      sourceRevision: 1,
      createId: () => blockId,
    })
    const contentId = blockContentId(movementLines)
    const session: Session = {
      id: sessionId,
      noteId,
      blockId,
      blockVersion: 1,
      blockContentId: contentId,
      origin: 'playground',
      status: 'completed',
      startTime: endTime - durationMs,
      endTime,
      duration: durationMs,
      roundsCompleted: run.rounds.length || undefined,
      totalRounds: run.rounds.length || undefined,
      repsCompleted: run.totalReps || undefined,
      completed: true,
      createdAt: endTime,
    }
    const summaries = buildLiveRunSummaryRecords(run, session)

    await storageService.withTransaction([...LIVE_RUN_TX_STORES], async (scoped) => {
      await scoped.saveNoteSource({
        noteId,
        rawContent,
        blocks,
        expectedSourceRevision: 0,
        metadata: { title: run.workout || 'Workout' },
        noteType: 'playground',
        createdAt: endTime,
      })
      await scoped.saveSession(session)
      if (summaries.length > 0) {
        await scoped.finalizeSummaries(session.id, summaries)
      }
    })
  }
}

export function buildLiveRunWidgetSpecs(
  activeCards: readonly RecipeCardId[],
  chartModes: Readonly<Record<RecipeCardId, 'bar' | 'line'>>,
): WidgetSpec[] {
  return activeCards.map((cardId) => {
    const recipe = GRAPH_RECIPES.find((r) => r.id === cardId)!
    const view: 'bar' | 'timeseries' =
      (cardId === 'pace' || cardId === 'rounds') && chartModes[cardId] === 'line'
        ? 'timeseries'
        : 'bar'
    const queryObject: QueryBlockObject = {
      view,
      title: recipe.label,
      description: recipe.description,
      query: recipe.wql,
    }
    return {
      title: recipe.label,
      question: recipe.description,
      type: view,
      wql: recipe.wql,
      queryObject,
    }
  })
}

export interface LiveRunDashboardBuilderProps {
  readonly liveRuns: readonly LiveRunSnapshot[]
  readonly onClearLiveRuns?: () => void
}

const METRIC_DOT_CLASS: Readonly<Record<RecipeCardId, string>> = {
  pace: 'bg-metric-time',
  rounds: 'bg-metric-rounds',
  volume: 'bg-metric-resistance',
  movements: 'bg-metric-effort',
}

const SVG_WIDTH = 560
const SVG_HEIGHT = 116
const PLOT_BASELINE_Y = 92
const PLOT_MID_Y = 54
const PLOT_TOP_Y = 26
const PLOT_HEIGHT = PLOT_BASELINE_Y - PLOT_TOP_Y
const LINE_PAD_X = 48
const AXIS_LABEL_Y = 110

export function LiveRunDashboardBuilder({
  liveRuns,
  onClearLiveRuns,
}: LiveRunDashboardBuilderProps) {
  const navigate = useOptionalNavigate()
  const [sampleRuns, setSampleRuns] = useState<readonly LiveRunSnapshot[]>(INITIAL_SAMPLE_RUNS)
  const [simulatedExtras, setSimulatedExtras] = useState<readonly LiveRunSnapshot[]>([])
  const [activeCards, setActiveCards] = useState<readonly RecipeCardId[]>(['pace', 'rounds'])
  const [chartModes, setChartModes] = useState<Record<RecipeCardId, 'bar' | 'line'>>({
    pace: 'bar',
    rounds: 'line',
    volume: 'bar',
    movements: 'bar',
  })
  const [savingDashboard, setSavingDashboard] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const hasLiveRuns = liveRuns.length > 0
  const runs = useMemo(
    () => (hasLiveRuns ? [...liveRuns, ...simulatedExtras] : sampleRuns),
    [hasLiveRuns, liveRuns, simulatedExtras, sampleRuns],
  )

  const toggleCard = (id: RecipeCardId) => {
    setSaveError(null)
    setActiveCards((prev) => (prev.includes(id) ? prev.filter((k) => k !== id) : [...prev, id]))
  }

  const setCardChartMode = (id: RecipeCardId, mode: 'bar' | 'line') => {
    setChartModes((prev) => (prev[id] === mode ? prev : { ...prev, [id]: mode }))
  }

  const handleLogSimulatedRun = () => {
    if (hasLiveRuns) {
      setSimulatedExtras((prev) => [...prev, createSimulatedFollowUpRun([...liveRuns, ...prev])])
    } else {
      setSampleRuns((prev) => [...prev, createSimulatedFollowUpRun(prev)])
    }
  }

  const handleResetRuns = () => {
    setSimulatedExtras([])
    setSampleRuns(INITIAL_SAMPLE_RUNS)
    setSaveError(null)
    onClearLiveRuns?.()
  }

  const latest = runs[runs.length - 1]!
  const volumeUnit = latest.volumeUnit || 'lb'
  const normalizedRunVolumes = runs.map((r) => convertVolume(r.totalVolume, r.volumeUnit || volumeUnit, volumeUnit))
  const cumulativeVolume = Math.round(normalizedRunVolumes.reduce((sum, vol) => sum + vol, 0))
  const maxRunSec = Math.max(...runs.map((r) => r.totalSec), 1)
  const maxVol = Math.max(...normalizedRunVolumes, 1)
  const maxRoundSec = Math.max(...latest.rounds.map((r) => r.durationSec), 1)
  const roundDrift =
    latest.rounds.length > 1
      ? latest.rounds[latest.rounds.length - 1]!.durationSec - latest.rounds[0]!.durationSec
      : 0

  const handleSaveToDashboards = async () => {
    if (savingDashboard || activeCards.length === 0) return
    setSavingDashboard(true)
    setSaveError(null)
    try {
      await persistLiveRunsToStorage(liveRuns)
      const title = `${latest.workout || 'Workout'} Dashboard`
      const widgets = buildLiveRunWidgetSpecs(activeCards, chartModes)
      const created = await dashboardNotes.createDashboard(title, { widgets })
      const { meta } = parseFrontmatter(created.rawContent)
      const resolvedSlug =
        typeof created.slug === 'string' && created.slug
          ? dashboardSlug(created.slug)
          : typeof meta.slug === 'string' && meta.slug
            ? dashboardSlug(meta.slug)
            : dashboardSlug(title)
      if (navigate) {
        void navigate(dashboardViewPath(resolvedSlug))
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save dashboard. Please try again.')
    } finally {
      setSavingDashboard(false)
    }
  }

  const compactRunLabel = (run: LiveRunSnapshot, idx: number) =>
    runs.length > 6 ? `R${idx + 1}` : run.label

  return (
    <div
      id="tour-live-dashboard"
      className="mt-6 w-full max-w-7xl border-t border-border pt-5 text-left"
    >
      <div className="flex flex-col gap-3 pb-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold tracking-tight text-foreground">
              Build charts from your runs
            </h2>
            <span
              className={cn(
                'rounded-full border px-2 py-0.5 font-mono text-xs tabular-nums',
                hasLiveRuns
                  ? 'border-metric-effort/40 bg-metric-effort/12 text-metric-effort'
                  : 'border-border bg-muted/50 text-muted-foreground',
              )}
            >
              {hasLiveRuns
                ? `${liveRuns.length} live ${liveRuns.length === 1 ? 'run' : 'runs'}${simulatedExtras.length > 0 ? ` + ${simulatedExtras.length} simulated` : ''}`
                : `${runs.length} sample runs`}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {hasLiveRuns
              ? 'Recorded from your sessions above. Pick recipes below or save directly to Dashboards.'
              : 'Complete the workout above to replace sample data, or simulate additional runs to inspect trends.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(hasLiveRuns || sampleRuns.length > INITIAL_SAMPLE_RUNS.length) && (
            <button
              type="button"
              onClick={handleResetRuns}
              aria-label="Reset dashboard runs"
              className="inline-flex min-h-11 lg:min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleLogSimulatedRun}
            className="inline-flex min-h-11 lg:min-h-9 items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Simulate Run #{runs.length + 1}</span>
          </button>
          <button
            type="button"
            data-testid={TEST_IDS.TOUR_SAVE_TO_DASHBOARDS}
            disabled={savingDashboard || activeCards.length === 0}
            onClick={() => void handleSaveToDashboards()}
            className="inline-flex min-h-11 lg:min-h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span>{savingDashboard ? 'Saving…' : 'Save to Dashboards'}</span>
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {saveError && (
        <p role="alert" className="mb-3 text-xs font-medium text-destructive">
          {saveError}
        </p>
      )}

      {/* Compact Ruled Recipe Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-y border-border bg-muted/35 px-3 py-2">
        <div
          className="grid w-full grid-cols-2 gap-1.5 sm:flex sm:w-auto sm:flex-wrap"
          role="group"
          aria-label="Dashboard chart recipes"
        >
          {GRAPH_RECIPES.map((recipe) => {
            const active = activeCards.includes(recipe.id)
            return (
              <button
                key={recipe.id}
                type="button"
                onClick={() => toggleCard(recipe.id)}
                aria-pressed={active}
                className={cn(
                  'inline-flex min-h-11 lg:min-h-[34px] items-center justify-center gap-1.5 rounded-lg border px-3 text-xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  active
                    ? 'border-border bg-card font-semibold text-foreground'
                    : 'border-transparent font-medium text-muted-foreground hover:bg-card/70 hover:text-foreground',
                )}
              >
                <span
                  className={cn('size-2 shrink-0 rounded-full', METRIC_DOT_CLASS[recipe.id])}
                  aria-hidden="true"
                />
                <span className="truncate">{recipe.label}</span>
              </button>
            )
          })}
        </div>
        <span className="hidden font-mono text-xs text-muted-foreground tabular-nums lg:inline">
          {latest.workout} · {latest.label} ({formatRunClock(latest.totalSec)})
        </span>
      </div>

      {/* Horizontal Ruled Ledger Bands */}
      {activeCards.length === 0 ? (
        <div className="border-b border-border py-10 text-center text-xs text-muted-foreground">
          Select a metric recipe in the bar above to display its readout band.
        </div>
      ) : (
        <div>
          {activeCards.map((cardId) => {
            const meta = GRAPH_RECIPES.find((r) => r.id === cardId)!
            const mode = chartModes[cardId]
            const kpi =
              cardId === 'pace'
                ? formatRunClock(latest.totalSec)
                : cardId === 'rounds'
                  ? latest.rounds.length > 1
                    ? `${roundDrift >= 0 ? '+' : ''}${roundDrift}s`
                    : `${latest.rounds[0]?.durationSec ?? 0}s`
                  : cardId === 'volume'
                    ? `${cumulativeVolume.toLocaleString()} ${volumeUnit}`
                    : `${latest.totalReps} reps`
            const detail =
              cardId === 'pace'
                ? `${latest.label} · ${latest.workout}`
                : cardId === 'rounds'
                  ? latest.rounds.length > 1
                    ? `Split 1 → ${latest.rounds.length} drift`
                    : 'Single split'
                  : cardId === 'volume'
                    ? 'Cumulative resistance'
                    : `${latest.label} movement share`

            return (
              <article
                key={cardId}
                className="grid grid-cols-1 items-center gap-2.5 border-b border-border/75 px-1 py-3 md:grid-cols-[230px_minmax(0,1fr)] md:gap-6 md:px-2"
              >
                <div className="flex items-start justify-between gap-2 md:flex-col md:gap-1">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn('size-2 shrink-0 rounded-full', METRIC_DOT_CLASS[cardId])}
                        aria-hidden="true"
                      />
                      <h3 className="truncate text-sm font-semibold text-foreground">{meta.label}</h3>
                    </div>
                    <div className="mt-1 flex items-baseline gap-2 md:flex-col md:gap-0.5">
                      <span className="font-mono text-2xl font-bold tracking-tight text-foreground tabular-nums">
                        {kpi}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">{detail}</span>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5 md:mt-2">
                    {(cardId === 'pace' || cardId === 'rounds') && (
                      <div
                        role="group"
                        aria-label={`${meta.label} chart mode`}
                        className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5"
                      >
                        <button
                          type="button"
                          aria-pressed={mode === 'bar'}
                          onClick={() => setCardChartMode(cardId, 'bar')}
                          className={cn(
                            'inline-flex min-h-11 lg:min-h-7 items-center rounded-md px-2 font-mono text-xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                            mode === 'bar'
                              ? 'bg-card text-foreground font-semibold'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          Bars
                        </button>
                        <button
                          type="button"
                          aria-pressed={mode === 'line'}
                          onClick={() => setCardChartMode(cardId, 'line')}
                          className={cn(
                            'inline-flex min-h-11 lg:min-h-7 items-center rounded-md px-2 font-mono text-xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                            mode === 'line'
                              ? 'bg-card text-foreground font-semibold'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          Line
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleCard(cardId)}
                      aria-label={`Remove ${meta.label} chart`}
                      className="inline-flex min-h-11 min-w-11 lg:min-h-7 lg:min-w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/70 hover:text-foreground cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="min-w-0 py-1">
                  {cardId === 'pace' && (
                    <svg
                      viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                      className="h-28 w-full"
                      role="img"
                      aria-label="Run pace across completed runs"
                    >
                      <line
                        x1="0"
                        y1={PLOT_MID_Y}
                        x2={SVG_WIDTH}
                        y2={PLOT_MID_Y}
                        stroke="hsl(var(--border) / 0.5)"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                      />
                      <line
                        x1="0"
                        y1={PLOT_BASELINE_Y}
                        x2={SVG_WIDTH}
                        y2={PLOT_BASELINE_Y}
                        stroke="hsl(var(--border))"
                        strokeWidth="1"
                      />
                      {mode === 'bar' ? (
                        runs.map((run, idx) => {
                          const slot = SVG_WIDTH / Math.max(runs.length, 1)
                          const barW = Math.min(54, slot * 0.48)
                          const x = idx * slot + (slot - barW) / 2
                          const h = Math.max(12, (run.totalSec / maxRunSec) * PLOT_HEIGHT)
                          const y = PLOT_BASELINE_Y - h
                          return (
                            <g key={run.id}>
                              <rect
                                x={x}
                                y={y}
                                width={barW}
                                height={h}
                                rx="4"
                                fill={
                                  idx === runs.length - 1
                                    ? 'hsl(var(--metric-time))'
                                    : 'hsl(var(--primary) / 0.32)'
                                }
                              />
                              <text
                                x={x + barW / 2}
                                y={AXIS_LABEL_Y}
                                textAnchor="middle"
                                fontSize="12"
                                fill="hsl(var(--muted-foreground))"
                                fontFamily="'JetBrains Mono', ui-monospace, monospace"
                              >
                                {compactRunLabel(run, idx)}
                              </text>
                              <text
                                x={x + barW / 2}
                                y={Math.max(14, y - 6)}
                                textAnchor="middle"
                                fontSize="12"
                                fill="hsl(var(--foreground))"
                                fontFamily="'JetBrains Mono', ui-monospace, monospace"
                              >
                                {formatRunClock(run.totalSec)}
                              </text>
                            </g>
                          )
                        })
                      ) : (
                        <>
                          <polyline
                            fill="none"
                            stroke="hsl(var(--metric-time))"
                            strokeWidth="2.2"
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            points={runs
                              .map((run, idx) => {
                                const x =
                                  runs.length === 1
                                    ? SVG_WIDTH / 2
                                    : LINE_PAD_X + (idx / (runs.length - 1)) * (SVG_WIDTH - LINE_PAD_X * 2)
                                const y = PLOT_BASELINE_Y - 6 - (run.totalSec / maxRunSec) * (PLOT_HEIGHT - 8)
                                return `${x},${y}`
                              })
                              .join(' ')}
                          />
                          {runs.map((run, idx) => {
                            const x =
                              runs.length === 1
                                ? SVG_WIDTH / 2
                                : LINE_PAD_X + (idx / (runs.length - 1)) * (SVG_WIDTH - LINE_PAD_X * 2)
                            const y = PLOT_BASELINE_Y - 6 - (run.totalSec / maxRunSec) * (PLOT_HEIGHT - 8)
                            return (
                              <g key={run.id}>
                                <circle cx={x} cy={y} r="4.5" fill="hsl(var(--metric-time))" />
                                <text
                                  x={x}
                                  y={Math.max(14, y - 9)}
                                  textAnchor="middle"
                                  fontSize="12"
                                  fill="hsl(var(--foreground))"
                                  fontFamily="'JetBrains Mono', ui-monospace, monospace"
                                >
                                  {formatRunClock(run.totalSec)}
                                </text>
                                <text
                                  x={x}
                                  y={AXIS_LABEL_Y}
                                  textAnchor="middle"
                                  fontSize="12"
                                  fill="hsl(var(--muted-foreground))"
                                  fontFamily="'JetBrains Mono', ui-monospace, monospace"
                                >
                                  {compactRunLabel(run, idx)}
                                </text>
                              </g>
                            )
                          })}
                        </>
                      )}
                    </svg>
                  )}

                  {cardId === 'rounds' && (
                    <svg
                      viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                      className="h-28 w-full"
                      role="img"
                      aria-label="Split durations for latest run"
                    >
                      <line
                        x1="0"
                        y1={PLOT_MID_Y}
                        x2={SVG_WIDTH}
                        y2={PLOT_MID_Y}
                        stroke="hsl(var(--border) / 0.5)"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                      />
                      <line
                        x1="0"
                        y1={PLOT_BASELINE_Y}
                        x2={SVG_WIDTH}
                        y2={PLOT_BASELINE_Y}
                        stroke="hsl(var(--border))"
                        strokeWidth="1"
                      />
                      {mode === 'line' ? (
                        <>
                          <polyline
                            fill="none"
                            stroke="hsl(var(--metric-rounds))"
                            strokeWidth="2.2"
                            strokeLinejoin="round"
                            points={latest.rounds
                              .map((r, idx) => {
                                const x =
                                  latest.rounds.length === 1
                                    ? SVG_WIDTH / 2
                                    : LINE_PAD_X + (idx / (latest.rounds.length - 1)) * (SVG_WIDTH - LINE_PAD_X * 2)
                                const y = PLOT_BASELINE_Y - 6 - (r.durationSec / maxRoundSec) * (PLOT_HEIGHT - 8)
                                return `${x},${y}`
                              })
                              .join(' ')}
                          />
                          {latest.rounds.map((r, idx) => {
                            const x =
                              latest.rounds.length === 1
                                ? SVG_WIDTH / 2
                                : LINE_PAD_X + (idx / (latest.rounds.length - 1)) * (SVG_WIDTH - LINE_PAD_X * 2)
                            const y = PLOT_BASELINE_Y - 6 - (r.durationSec / maxRoundSec) * (PLOT_HEIGHT - 8)
                            return (
                              <g key={r.round}>
                                <circle cx={x} cy={y} r="4.5" fill="hsl(var(--metric-rounds))" />
                                <text
                                  x={x}
                                  y={Math.max(14, y - 9)}
                                  textAnchor="middle"
                                  fontSize="12"
                                  fill="hsl(var(--foreground))"
                                  fontFamily="'JetBrains Mono', ui-monospace, monospace"
                                >
                                  {r.durationSec}s
                                </text>
                                <text
                                  x={x}
                                  y={AXIS_LABEL_Y}
                                  textAnchor="middle"
                                  fontSize="12"
                                  fill="hsl(var(--muted-foreground))"
                                  fontFamily="'JetBrains Mono', ui-monospace, monospace"
                                >
                                  S{r.round}
                                </text>
                              </g>
                            )
                          })}
                        </>
                      ) : (
                        latest.rounds.map((r, idx) => {
                          const slot = SVG_WIDTH / Math.max(latest.rounds.length, 1)
                          const barW = Math.min(54, slot * 0.48)
                          const x = idx * slot + (slot - barW) / 2
                          const h = Math.max(12, (r.durationSec / maxRoundSec) * PLOT_HEIGHT)
                          const y = PLOT_BASELINE_Y - h
                          return (
                            <g key={r.round}>
                              <rect
                                x={x}
                                y={y}
                                width={barW}
                                height={h}
                                rx="4"
                                fill="hsl(var(--metric-rounds) / 0.8)"
                              />
                              <text
                                x={x + barW / 2}
                                y={Math.max(14, y - 6)}
                                textAnchor="middle"
                                fontSize="12"
                                fill="hsl(var(--foreground))"
                                fontFamily="'JetBrains Mono', ui-monospace, monospace"
                              >
                                {r.durationSec}s
                              </text>
                              <text
                                x={x + barW / 2}
                                y={AXIS_LABEL_Y}
                                textAnchor="middle"
                                fontSize="12"
                                fill="hsl(var(--muted-foreground))"
                                fontFamily="'JetBrains Mono', ui-monospace, monospace"
                              >
                                S{r.round}
                              </text>
                            </g>
                          )
                        })
                      )}
                    </svg>
                  )}

                  {cardId === 'volume' && (
                    <div className="space-y-2">
                      {runs.map((run, idx) => {
                        const normalized = normalizedRunVolumes[idx] ?? 0
                        return (
                          <div
                            key={run.id}
                            className="flex items-center gap-3 font-mono text-xs tabular-nums"
                          >
                            <span className="w-12 shrink-0 text-muted-foreground">{run.label}</span>
                            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted/65">
                              <div
                                className="h-full rounded-full bg-metric-resistance"
                                style={{ width: `${Math.round((normalized / maxVol) * 100)}%` }}
                              />
                            </div>
                            <span className="w-24 shrink-0 text-right text-foreground">
                              {run.totalVolume > 0
                                ? `${run.totalVolume.toLocaleString()} ${run.volumeUnit}`
                                : '—'}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {cardId === 'movements' && (
                    <div className="space-y-2.5">
                      {latest.movements.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          No movement splits emitted yet.
                        </p>
                      ) : (
                        latest.movements.map((mv) => {
                          const totalMovReps = latest.movements.reduce((acc, item) => acc + item.reps, 0)
                          const totalMovSec = Math.max(
                            1,
                            latest.movements.reduce((acc, item) => acc + item.durationSec, 0),
                          )
                          const pct =
                            totalMovReps > 0
                              ? Math.round((mv.reps / totalMovReps) * 100)
                              : Math.round((mv.durationSec / totalMovSec) * 100)
                          return (
                            <div key={mv.name} className="space-y-1">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="truncate font-medium text-foreground">
                                  {mv.name}
                                </span>
                                <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                                  {mv.reps > 0 ? `${mv.reps} reps (${pct}%) · ` : ''}
                                  {formatRunClock(mv.durationSec)}
                                </span>
                              </div>
                              <div className="h-2 overflow-hidden rounded-full bg-muted/65">
                                <div
                                  className="h-full rounded-full bg-metric-effort"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          )
                        })
                      )}
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
