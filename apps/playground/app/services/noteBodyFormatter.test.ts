import { describe, expect, it } from 'bun:test'
import { analyzeNoteBody, formatNoteBodyForCreate } from './noteBodyFormatter'

describe('noteBodyFormatter (WW-223)', () => {
  describe('analyzeNoteBody', () => {
    it('treats empty or whitespace-only text as empty non-workout', () => {
      expect(analyzeNoteBody('')).toEqual({
        isEmpty: true,
        hasFence: false,
        hasWorkoutSyntax: false,
        detectedDialect: null,
      })
      expect(analyzeNoteBody('   \n\t  ')).toEqual({
        isEmpty: true,
        hasFence: false,
        hasWorkoutSyntax: false,
        detectedDialect: null,
      })
    })

    it('detects structured workout syntax across AMRAP, rep schemes, For Time, resistance, and distance', () => {
      expect(analyzeNoteBody('10:00 AMRAP\n10 Burpees\n15 Air Squats')).toMatchObject({
        isEmpty: false,
        hasFence: false,
        hasWorkoutSyntax: true,
        detectedDialect: 'time',
      })

      expect(analyzeNoteBody('21-15-9\nThrusters\nPull-ups')).toMatchObject({
        isEmpty: false,
        hasFence: false,
        hasWorkoutSyntax: true,
        detectedDialect: 'time',
      })

      expect(analyzeNoteBody('For Time:\n10 Burpees\n10 Air Squats')).toMatchObject({
        isEmpty: false,
        hasFence: false,
        hasWorkoutSyntax: true,
        detectedDialect: 'time',
      })

      expect(analyzeNoteBody('5x5 Back Squat @100kg')).toMatchObject({
        isEmpty: false,
        hasFence: false,
        hasWorkoutSyntax: true,
        detectedDialect: 'time',
      })

      expect(analyzeNoteBody('400m Run')).toMatchObject({
        isEmpty: false,
        hasFence: false,
        hasWorkoutSyntax: true,
        detectedDialect: 'time',
      })
    })

    it('ignores plain prose commentary without structured workout metrics', () => {
      expect(analyzeNoteBody('Felt strong today, good mobility warm-up')).toEqual({
        isEmpty: false,
        hasFence: false,
        hasWorkoutSyntax: false,
        detectedDialect: null,
      })

      expect(analyzeNoteBody('# Training Notes\nFocused on breathing and pacing.')).toEqual({
        isEmpty: false,
        hasFence: false,
        hasWorkoutSyntax: false,
        detectedDialect: null,
      })
    })

    it('recognizes existing fenced blocks and never flags them for wrapping', () => {
      expect(analyzeNoteBody('```time\n10:00 Run\n```')).toMatchObject({
        isEmpty: false,
        hasFence: true,
        detectedDialect: 'time',
      })

      expect(analyzeNoteBody('```log\n5x5 Back Squat @100kg\n```')).toMatchObject({
        isEmpty: false,
        hasFence: true,
        detectedDialect: 'log',
      })

      expect(analyzeNoteBody('```wod\n21-15-9\nThrusters\n```')).toMatchObject({
        isEmpty: false,
        hasFence: true,
        detectedDialect: 'time',
      })

      expect(analyzeNoteBody('## Notes\n\n```query\n:sum{metric:reps}\n```')).toMatchObject({
        isEmpty: false,
        hasFence: true,
        detectedDialect: null,
      })
    })
  })

  describe('formatNoteBodyForCreate', () => {
    it('wraps unfenced workout lines in a ```time fence when wrapAsTimeFence is true', () => {
      const formatted = formatNoteBodyForCreate('  10:00 AMRAP\n10 Burpees  ', {
        wrapAsTimeFence: true,
      })
      expect(formatted).toBe('```time\n10:00 AMRAP\n10 Burpees\n```')
    })

    it('is idempotent and never double-wraps already fenced blocks', () => {
      const once = formatNoteBodyForCreate('10:00 AMRAP\n10 Burpees', {
        wrapAsTimeFence: true,
      })
      const twice = formatNoteBodyForCreate(once, { wrapAsTimeFence: true })
      expect(twice).toBe(once)

      const existingLog = '```log\n5x5 Back Squat\n```'
      expect(formatNoteBodyForCreate(existingLog, { wrapAsTimeFence: true })).toBe(existingLog)

      const existingWod = '```wod\n10 Burpees\n```'
      expect(formatNoteBodyForCreate(existingWod, { wrapAsTimeFence: true })).toBe(existingWod)
    })

    it('preserves body verbatim when wrapAsTimeFence is false or body is empty', () => {
      expect(formatNoteBodyForCreate('10 Burpees', { wrapAsTimeFence: false })).toBe('10 Burpees')
      expect(formatNoteBodyForCreate('   ', { wrapAsTimeFence: true })).toBe('   ')
      expect(formatNoteBodyForCreate('', { wrapAsTimeFence: true })).toBe('')
    })
  })
})
