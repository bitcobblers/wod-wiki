import { MetricType } from '@bitcobblers/wod-wiki-core'
import { parseScript } from '@bitcobblers/wod-wiki-lang'

export type DetectedWorkoutDialect = 'time' | 'log' | null

export interface NoteBodyAnalysis {
  readonly isEmpty: boolean
  readonly hasFence: boolean
  readonly hasWorkoutSyntax: boolean
  readonly detectedDialect: DetectedWorkoutDialect
}

const ANY_FENCE_LINE_RE = /^\s*`{3,}/m
const WORKOUT_FENCE_TAG_RE = /^\s*`{3,}(time|log|wod|whiteboard)(?:[:\s]|$)/im

const STRUCTURED_WORKOUT_METRIC_TYPES: readonly MetricType[] = [
  MetricType.Duration,
  MetricType.Rep,
  MetricType.Rounds,
  MetricType.Resistance,
  MetricType.Distance,
  MetricType.Action,
]

/**
 * Inspect note body text using the canonical Whiteboard Language parser
 * (`parseScript`) with zero React/DOM dependencies.
 *
 * Returns `hasWorkoutSyntax: true` only when the body has no existing fenced
 * block and `parseScript(body)` extracts at least one structured workout metric
 * (`duration`, `rep`, `rounds`, `resistance`, `distance`, or `action`).
 */
export function analyzeNoteBody(body: string): NoteBodyAnalysis {
  const trimmed = body.trim()
  if (!trimmed) {
    return {
      isEmpty: true,
      hasFence: false,
      hasWorkoutSyntax: false,
      detectedDialect: null,
    }
  }

  const hasFence = ANY_FENCE_LINE_RE.test(body)
  if (hasFence) {
    const tagMatch = body.match(WORKOUT_FENCE_TAG_RE)
    const rawTag = tagMatch?.[1]?.toLowerCase()
    const detectedDialect: DetectedWorkoutDialect =
      rawTag === 'log'
        ? 'log'
        : rawTag === 'time' || rawTag === 'wod' || rawTag === 'whiteboard'
          ? 'time'
          : null
    return {
      isEmpty: false,
      hasFence: true,
      hasWorkoutSyntax: false,
      detectedDialect,
    }
  }

  const parsed = parseScript(trimmed)
  const hasWorkoutSyntax = parsed.statements.some((stmt) =>
    STRUCTURED_WORKOUT_METRIC_TYPES.some((metricType) => stmt.hasMetric(metricType)),
  )

  return {
    isEmpty: false,
    hasFence: false,
    hasWorkoutSyntax,
    detectedDialect: hasWorkoutSyntax ? 'time' : null,
  }
}

/**
 * Pure, idempotent formatter applied when submitting a newly created Note.
 * Wraps trimmed content in a runnable ```time fence only when explicitly
 * requested and the body is non-empty and not already fenced.
 */
export function formatNoteBodyForCreate(
  body: string,
  options: { wrapAsTimeFence: boolean },
): string {
  if (!options.wrapAsTimeFence) return body
  const trimmed = body.trim()
  if (!trimmed) return body
  if (ANY_FENCE_LINE_RE.test(body)) return body
  return `\`\`\`time\n${trimmed}\n\`\`\``
}
