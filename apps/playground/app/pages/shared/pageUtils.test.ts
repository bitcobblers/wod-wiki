
import { describe, expect, it, mock } from 'bun:test'
import { mapIndexToL3, applyTemplate, extractPageIndex, appendTimerBlock } from './pageUtils'
import type { PageNavLink } from '@/components/organisms/layout/PageNavDropdown'

describe('appendTimerBlock', () => {
  it('appends one runnable timer when note only has a title', () => {
    expect(appendTimerBlock('# Note\n')).toBe('# Note\n\n```time\n10:00\n```\n')
  })

  it('wraps populated unwrapped workout body instead of appending empty 10:00 block (WW-223)', () => {
    const raw = '# Tuesday\n\n10:00 AMRAP\n10 Push-ups\n15 Air Squats\n'
    expect(appendTimerBlock(raw)).toBe('# Tuesday\n\n```time\n10:00 AMRAP\n10 Push-ups\n15 Air Squats\n```\n')
  })

  it('wraps explicit selection inside unwrapped markdown body', () => {
    const raw = '# Session\n\nWarmup jog\n\n10:00 AMRAP\n10 Push-ups\n'
    const from = raw.indexOf('10:00 AMRAP')
    const to = raw.indexOf('10 Push-ups') + '10 Push-ups'.length
    expect(appendTimerBlock(raw, { from, to })).toBe(
      '# Session\n\nWarmup jog\n\n```time\n10:00 AMRAP\n10 Push-ups\n```\n',
    )
  })

  it('appends starter 10:00 block when all workout content is already fenced', () => {
    const raw = '# Done\n\n```time\n5:00 EMOM\n10 Burpees\n```\n'
    expect(appendTimerBlock(raw)).toBe(
      '# Done\n\n```time\n5:00 EMOM\n10 Burpees\n```\n\n```time\n10:00\n```\n',
    )
  })
})

describe('mapIndexToL3', () => {
  it('maps a plain heading link to a scroll action', () => {
    const index: PageNavLink[] = [{ id: 'intro', label: 'Intro', type: 'heading' }]
    const l3 = mapIndexToL3(index)

    expect(l3).toHaveLength(1)
    expect(l3[0].action).toEqual({ type: 'scroll', sectionId: 'intro' })
    expect(l3[0].secondaryAction).toBeUndefined()
  })

  it('keeps a heading with a runtime action as a scroll primary action', () => {
    const onRun = mock(() => {})
    const index: PageNavLink[] = [{ id: 'warm-up', label: 'Warm Up', type: 'heading', onRun, runIcon: 'play' }]
    const l3 = mapIndexToL3(index)

    expect(l3[0].action).toEqual({ type: 'scroll', sectionId: 'warm-up' })
    expect(l3[0].secondaryAction?.action).toEqual({ type: 'call', handler: onRun })
  })

  it('navigates on primary click for collection workout links with the link icon', () => {
    const onRun = mock(() => {})
    const index: PageNavLink[] = [
      {
        id: 'workout-../../markdown/collections/girls/Fran.md',
        label: 'Fran',
        type: 'time',
        onRun,
        runIcon: 'link',
      },
    ]
    const l3 = mapIndexToL3(index)

    expect(l3[0].action).toEqual({ type: 'call', handler: onRun })
    expect(l3[0].secondaryAction?.action).toEqual({ type: 'call', handler: onRun })
  })
  it('gives display-only log links no secondary Run action (#891)', () => {
    const index: PageNavLink[] = [{ id: 'log-line-7', label: 'Workout 1', type: 'log' }]
    const l3 = mapIndexToL3(index)

    expect(l3[0].action).toEqual({ type: 'scroll', sectionId: 'log-line-7' })
    expect(l3[0].secondaryAction).toBeUndefined()
  })
  it('maps heading with edit runIcon to secondary edit action', () => {
    const onEdit = mock(() => {})
    const index: PageNavLink[] = [{ id: 'fran', label: 'Fran', type: 'heading', onRun: onEdit, runIcon: 'edit' }]
    const l3 = mapIndexToL3(index)

    expect(l3[0].action).toEqual({ type: 'scroll', sectionId: 'fran' })
    expect(l3[0].secondaryAction?.id).toBe('fran-edit')
    expect(l3[0].secondaryAction?.label).toBe('Edit')
    expect(l3[0].secondaryAction?.action).toEqual({ type: 'call', handler: onEdit })
    expect(l3[0].secondaryRunIcon).toBe('edit')
  })
})

describe('extractPageIndex', () => {
  it('emits time and log link types for workout fences (#891)', () => {
    const links = extractPageIndex(['# Note', '', '```time', '10:00 AMRAP', '```', '', '```log:climbing', '5x Boulder', '```'].join('\n'))

    const timeLink = links.find(l => l.type === 'time')
    const logLink = links.find(l => l.type === 'log')
    expect(timeLink).toBeDefined()
    expect(logLink).toBeDefined()
    // Neither carries onRun here — useNotePageNav wires Run for time only.
    expect(timeLink?.onRun).toBeUndefined()
    expect(logLink?.onRun).toBeUndefined()
  })

  it('normalizes wod, whiteboard, and time:sport-slug fences to time-line-* links', () => {
    const links = extractPageIndex([
      '# Mixed Fences',
      '',
      '```wod',
      '5x5 Squat',
      '```',
      '',
      '```whiteboard',
      '10:00 EMOM',
      '```',
      '',
      '```time:crossfit-open',
      '21-15-9',
      '```',
    ].join('\n'))

    const timeLinks = links.filter(l => l.type === 'time')
    expect(timeLinks).toEqual([
      { id: 'time-line-3', label: 'Workout 1', type: 'time' },
      { id: 'time-line-7', label: 'Workout 2', type: 'time' },
      { id: 'time-line-11', label: 'Workout 3', type: 'time' },
    ])
  })
})

describe('applyTemplate', () => {
  it('removes the $CURSOR token and reports the offset', () => {
    const result = applyTemplate('Hello $CURSOR world')
    expect(result.content).toBe('Hello  world')
    expect(result.cursorOffset).toBe(6)
  })

  it('returns the full string when no cursor token is present', () => {
    const result = applyTemplate('Hello world')
    expect(result.content).toBe('Hello world')
    expect(result.cursorOffset).toBe(11)
  })
})
