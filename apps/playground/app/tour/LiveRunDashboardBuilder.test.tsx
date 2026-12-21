import { afterEach, describe, expect, it, spyOn } from 'bun:test'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { parseQuery, type RowsRun } from '@bitcobblers/wod-wiki-wql'
import { dashboardNotes } from '../services/dashboardNotes'
import {
  GRAPH_RECIPES,
  LiveRunDashboardBuilder,
  buildLiveRunWidgetSpecs,
  rowsRunToLiveSnapshot,
  type LiveRunSnapshot,
} from './LiveRunDashboardBuilder'

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="router-location">{location.pathname}</output>
}

function makeMetricRun(overrides: Partial<RowsRun> = {}): RowsRun {
  return {
    resultId: 'res-metric-1',
    noteId: 'note-metric-1',
    timestamp: 1_735_689_600_000,
    durationMs: 195_000,
    events: [
      {
        id: 'ev-1',
        resultId: 'res-metric-1',
        noteId: 'note-metric-1',
        timestamp: 1_735_689_600_000,
        grain: 'event',
        outputType: 'segment',
        sourceBlockKey: 'seg-1',
        timeSpan: { started: 1_735_689_600_000, ended: 1_735_689_700_000 },
        metrics: [
          { type: 'effort', value: 'thruster', image: 'Thrusters', origin: 'parser' },
          { type: 'rep', value: 21, unit: 'reps', origin: 'runtime' },
          { type: 'resistance', value: 42.5, unit: 'kg', origin: 'parser' },
        ],
      },
      {
        id: 'ev-2',
        resultId: 'res-metric-1',
        noteId: 'note-metric-1',
        timestamp: 1_735_689_700_000,
        grain: 'event',
        outputType: 'segment',
        sourceBlockKey: 'seg-2',
        timeSpan: { started: 1_735_689_700_000, ended: 1_735_689_795_000 },
        metrics: [
          { type: 'effort', value: 'pull-up', origin: 'parser' },
          { type: 'rep', value: 21, unit: 'reps', origin: 'runtime' },
        ],
      },
    ],
    summary: {
      elapsedMs: 195_000,
      totalReps: 42,
      totalVolume: 892.5,
      volumeUnit: 'kg',
      totalDistance: 0,
      roundsCompleted: 2,
      splitCount: 2,
      efforts: ['thruster', 'pull-up'],
      noteTitle: 'Fran Metric',
      completed: true,
    },
    ...overrides,
  } as unknown as RowsRun
}

describe('LiveRunDashboardBuilder', () => {
  afterEach(() => {
    cleanup()
  })

  it('uses valid, parseable WQL for every graph recipe with zero parse errors', () => {
    expect(GRAPH_RECIPES.length).toBe(4)
    for (const recipe of GRAPH_RECIPES) {
      const parsed = parseQuery(recipe.wql)
      expect('error' in parsed && parsed.error).toBeFalsy()
      expect(parsed.family).toBe('aggregate')
    }
  })

  it('converts RowsRun to LiveRunSnapshot preserving kg unit and image narrowing', () => {
    const snapshot = rowsRunToLiveSnapshot(makeMetricRun(), 1)
    expect(snapshot.workout).toBe('Fran Metric')
    expect(snapshot.totalVolume).toBe(893)
    expect(snapshot.volumeUnit).toBe('kg')
    expect(snapshot.movements[0]?.name).toBe('Thrusters')
    expect(snapshot.movements[0]?.volume).toBe(893)
    expect(snapshot.movements[1]?.name).toBe('pull-up')
  })

  it('renders kg volume honestly without masquerading as lb', () => {
    const kgSnapshot: LiveRunSnapshot = rowsRunToLiveSnapshot(makeMetricRun(), 1)
    render(
      <MemoryRouter>
        <LiveRunDashboardBuilder liveRuns={[kgSnapshot]} />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: /Barbell Volume/i }))
    expect(screen.getAllByText('893 kg').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText(/893 lb/)).toBeNull()
  })

  it('provides a 2-option segmented Bars/Line toggle with per-point labels in Run Pace Line mode and >=12px SVG text', () => {
    const { container } = render(
      <MemoryRouter>
        <LiveRunDashboardBuilder liveRuns={[]} />
      </MemoryRouter>,
    )

    const paceModeGroup = screen.getByRole('group', { name: 'Run Pace chart mode' })
    const barsBtn = within(paceModeGroup).getByRole('button', { name: 'Bars' })
    const lineBtn = within(paceModeGroup).getByRole('button', { name: 'Line' })
    expect(barsBtn.getAttribute('aria-pressed')).toBe('true')
    expect(lineBtn.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(lineBtn)
    expect(barsBtn.getAttribute('aria-pressed')).toBe('false')
    expect(lineBtn.getAttribute('aria-pressed')).toBe('true')

    const paceSvg = screen.getByRole('img', { name: 'Run pace across completed runs' })
    expect(paceSvg.textContent).toContain('3:42')
    expect(paceSvg.textContent).toContain('3:28')

    const svgTexts = Array.from(container.querySelectorAll('svg text'))
    expect(svgTexts.length).toBeGreaterThan(0)
    for (const node of svgTexts) {
      expect(Number(node.getAttribute('font-size'))).toBeGreaterThanOrEqual(12)
    }
  })

  it('saves toggled recipes as a real vault dashboard and navigates to /dashboard/:slug', async () => {
    const createSpy = spyOn(dashboardNotes, 'createDashboard').mockResolvedValue({
      id: 'dash-note-1',
      slug: 'fran-sprint-dashboard',
      title: 'Fran Sprint Dashboard',
      rawContent: '---\ndashboard: true\nslug: fran-sprint-dashboard\ntitle: Fran Sprint Dashboard\n---\n',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      type: 'dashboard',
    } as never)

    try {
      render(
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route
              path="/"
              element={
                <>
                  <LiveRunDashboardBuilder liveRuns={[]} />
                  <LocationProbe />
                </>
              }
            />
            <Route path="/dashboard/:slug" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>,
      )

      // Toggle Barbell Volume on so 3 widgets are saved
      fireEvent.click(screen.getByRole('button', { name: /Barbell Volume/i }))
      fireEvent.click(screen.getByTestId('tour-save-to-dashboards'))

      await waitFor(() => {
        expect(screen.getByTestId('router-location').textContent).toBe('/dashboard/fran-sprint-dashboard')
      })

      expect(createSpy).toHaveBeenCalledTimes(1)
      const [calledTitle, calledOpts] = createSpy.mock.calls[0]!
      expect(calledTitle).toBe('Fran Sprint Dashboard')
      expect(calledOpts?.widgets?.length).toBe(3)
      for (const widget of calledOpts?.widgets ?? []) {
        const parsed = parseQuery(widget.wql)
        expect('error' in parsed && parsed.error).toBeFalsy()
      }
    } finally {
      createSpy.mockRestore()
    }
  })

  it('surfaces an inline alert if saving to Dashboards fails and disables CTA when no recipes are active', async () => {
    const createSpy = spyOn(dashboardNotes, 'createDashboard').mockRejectedValue(
      new Error('Vault storage quota exceeded'),
    )

    try {
      render(
        <MemoryRouter>
          <LiveRunDashboardBuilder liveRuns={[]} />
        </MemoryRouter>,
      )

      const saveBtn = screen.getByTestId('tour-save-to-dashboards') as HTMLButtonElement
      fireEvent.click(saveBtn)
      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toContain('Vault storage quota exceeded')
      })

      // Remove both default cards -> Save CTA disables
      fireEvent.click(screen.getByRole('button', { name: 'Remove Run Pace graph' }))
      fireEvent.click(screen.getByRole('button', { name: 'Remove Round Splits graph' }))
      expect(saveBtn.disabled).toBe(true)
    } finally {
      createSpy.mockRestore()
    }
  })

  it('maps chart modes into valid WidgetSpec view types via buildLiveRunWidgetSpecs', () => {
    const specs = buildLiveRunWidgetSpecs(['pace', 'rounds', 'volume', 'movements'], {
      pace: 'line',
      rounds: 'bar',
      volume: 'bar',
      movements: 'bar',
    })
    expect(specs.map((s) => s.type)).toEqual(['timeseries', 'bar', 'bar', 'bar'])
    expect(specs.map((s) => s.wql)).toEqual([
      'avg:elapsed{} by {session}',
      'avg:elapsed{} by {round}',
      'sum:totalVolume{} by {session}',
      'sum:reps{} by {effort}',
    ])
  })
})
