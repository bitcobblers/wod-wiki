/**
 * 5. Pages / Session Detail & Diagnostics
 *
 * Session detail surfaces over isolated, deterministic states:
 * 1. `Workbench` — interactive Controls switching between Completed Hero,
 *    Active In-Progress, and Skipped-Dependency Diagnostic sessions.
 * 2. `Matrix` — side-by-side comparison of Completed Hero vs Diagnostic states.
 * 3. Behavioral regression stories (`!dev`) pinning filter pills, diagnostic
 *    banner rendering, and spreadsheet rollups.
 */
import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  DEFAULT_OUTPUT_FILTERS,
  OutputFilterPills,
  OutputStatementsTable,
  ResultsSpreadsheetGrid,
  SessionSummaryCard,
  normalizeOutputFilter,
  type OutputStatementRow,
} from '@bitcobblers/wod-wiki-ui';
import type { EventRecord, Session } from '@bitcobblers/wod-wiki-core';
import type { RowsRun } from '@bitcobblers/wod-wiki-wql';
import { notePersistence } from '@/services/persistence';
import { storageService } from '@/services/storage';
import { storyActions } from './testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from './testing/workbench';
import sessionDetailFixture from './screens/data/session-detail';

/** ms → h:mm:ss, or mm:ss under an hour. */
function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
}

/** Compiler-emitted skipped-work diagnostics from stored EventRecord metrics. */
function diagnosticTexts(events: readonly EventRecord[]): string[] {
  return events.flatMap((event) =>
    event.metrics
      .filter((metric) => metric.type === 'diagnostic')
      .map((metric) => (typeof metric.value === 'string' ? metric.value : String(metric.value ?? ''))),
  );
}

interface SessionDetailCardProps {
  title: string;
  session: Session;
  events: readonly EventRecord[];
  showEventStream?: boolean;
}

function SessionDetailCard({
  title,
  session,
  events,
  showEventStream = true,
}: SessionDetailCardProps) {
  const [filter, setFilter] = useState('');
  const diagnostics = diagnosticTexts(events);

  return (
    <div className="max-w-5xl space-y-3" data-testid="session-detail-card">
      <header className="rounded border border-border bg-card p-3">
        <h3 className="text-base font-semibold text-foreground" data-testid="session-detail-title">{title}</h3>
        <p className="font-mono text-xs text-muted-foreground">{session.id}</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span data-testid="session-detail-duration">
            Duration: <span className="font-mono text-foreground">{formatDuration(session.duration)}</span>
          </span>
          <span data-testid="session-detail-status">
            Status:{' '}
            <span className={session.completed ? 'text-primary' : 'text-destructive'}>
              {session.completed ? 'completed' : session.status ?? 'stopped'}
            </span>
          </span>
          {session.repsCompleted !== undefined && (
            <span>
              Reps: <span className="font-mono text-foreground">{session.repsCompleted}</span>
            </span>
          )}
        </div>
      </header>

      {diagnostics.length > 0 && (
        <section
          className="rounded border border-warning/40 bg-warning/10 p-3"
          data-testid="skipped-dependency-diagnostics"
        >
          <h4 className="text-xs font-bold uppercase tracking-wider text-warning">
            Skipped-Dependency Diagnostic
          </h4>
          <ul className="mt-1 space-y-1">
            {diagnostics.map((text) => (
              <li
                key={text}
                data-testid="skipped-dependency-diagnostic-row"
                className="text-xs text-foreground"
              >
                {text}
              </li>
            ))}
          </ul>
        </section>
      )}

      <OutputFilterPills
        presets={DEFAULT_OUTPUT_FILTERS.map(normalizeOutputFilter)}
        filter={filter}
        onChange={setFilter}
      />
      <OutputStatementsTable
        outputs={events as unknown as readonly OutputStatementRow[]}
        filter={filter}
        timeOrigin={session.startTime}
        onClearFilter={() => setFilter('')}
      />

      {showEventStream && (
        <ul className="rounded border border-border bg-card" data-testid="session-event-stream">
          {events.map((event) => (
            <li
              key={event.id}
              data-testid="session-event-row"
              className="flex flex-wrap items-baseline gap-x-2 border-b border-border/50 px-3 py-1.5 text-xs last:border-b-0"
            >
              <span className="rounded bg-muted px-1 font-mono text-xs text-muted-foreground">{event.outputType}</span>
              {event.text && <span className="text-foreground">{event.text}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const ACTIVE_SESSION_FIXTURE: { title: string; session: Session; events: EventRecord[] } = {
  title: 'Fran (Live Session)',
  session: {
    id: 'sess-active-fran',
    noteId: 'note-active-fran',
    blockId: 'fran-block',
    blockVersion: 1,
    blockContentId: 'fran-block-v1',
    startTime: 1790236800000,
    endTime: 1790236895000,
    duration: 95_000,
    completed: false,
    status: 'in-progress',
    createdAt: 1790236800000,
  },
  events: [
    {
      id: 'sess-active-fran:0',
      resultId: 'sess-active-fran',
      noteId: 'note-active-fran',
      blockId: 'fran-block',
      blockVersion: 1,
      origin: 'journal',
      grain: 'event',
      outputType: 'segment',
      timestamp: 1790236845000,
      text: '21 Thrusters 95lb',
      effortSlug: 'thruster',
      metrics: [
        { type: 'rep', value: 21, origin: 'runtime' },
        { type: 'resistance', value: 95, unit: 'lb', origin: 'parser' },
      ],
    },
  ],
};

const DIAGNOSTIC_SESSION_FIXTURE: { title: string; session: Session; events: EventRecord[] } = {
  title: 'Unloaded Deadlift Diagnostic',
  session: {
    id: 'sess-diagnostic-1',
    noteId: 'note-diagnostic-deadlift',
    blockId: 'deadlift-block',
    blockVersion: 1,
    blockContentId: 'deadlift-block-v1',
    startTime: 1790240000000,
    endTime: 1790240030000,
    duration: 30_000,
    completed: true,
    createdAt: 1790240000000,
  },
  events: [
    {
      id: 'sess-diagnostic-1:0',
      resultId: 'sess-diagnostic-1',
      noteId: 'note-diagnostic-deadlift',
      blockId: 'deadlift-block',
      blockVersion: 1,
      origin: 'journal',
      grain: 'event',
      outputType: 'segment',
      timestamp: 1790240030000,
      text: '5 Deadlifts',
      effortSlug: 'deadlift',
      metrics: [
        { type: 'rep', value: 5, origin: 'parser' },
        {
          type: 'diagnostic',
          value: 'Skipped work: missing required input resistance',
          origin: 'compiler',
        },
      ],
    },
  ],
};

function buildMurphRowsRun(): RowsRun {
  return {
    resultId: sessionDetailFixture.session.id,
    noteId: sessionDetailFixture.note.id,
    timestamp: sessionDetailFixture.session.startTime,
    durationMs: sessionDetailFixture.session.duration,
    events: sessionDetailFixture.statements,
    summary: {
      noteTitle: sessionDetailFixture.workoutTitle,
      blockContentId: sessionDetailFixture.session.blockId,
      elapsedMs: sessionDetailFixture.session.duration,
      totalReps: sessionDetailFixture.session.repsCompleted ?? 600,
      totalVolume: 0,
      volumeUnit: 'lb',
      totalDistance: 3218,
      distanceUnit: 'm',
      tis: 145,
      roundsCompleted: 1,
      splitCount: 3,
      efforts: ['run', 'pull-up', 'push-up', 'squat'],
      completed: true,
      movementRollup: [
        {
          effortSlug: 'run',
          label: 'Run',
          splits: 2,
          totalReps: 0,
          totalVolume: 0,
          totalDistance: 3218,
          distanceUnit: 'm',
          totalElapsedMs: 990_000,
        },
        {
          effortSlug: 'pull-up',
          label: 'Calisthenics Partition',
          splits: 1,
          totalReps: 600,
          totalVolume: 0,
          totalDistance: 0,
          totalElapsedMs: 1_590_000,
        },
      ],
    },
  };
}

/** Murph fixture — pure component render, no storage plane involved. */
function CompletedHeroSessionView() {
  const { session, note, statements } = sessionDetailFixture;
  return <SessionDetailCard title={note.title} session={session} events={statements} />;
}

/** Reads one stored Session (hydrated via `parameters.domainState`) and its EventRecords. */
function StoredSessionDetail({ sessionId }: { sessionId: string }) {
  const [view, setView] = useState<{ title: string; session: Session; events: EventRecord[] } | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const sessions = await storageService.getRecentSessions();
      const session = sessions.find((candidate) => candidate.id === sessionId);
      if (!session) return;
      const [events, note] = await Promise.all([
        storageService.getEventsByResult(session.id),
        notePersistence.getNote(session.noteId, { projection: 'summary' }).catch(() => undefined),
      ]);
      if (active) setView({ title: note?.title ?? session.noteId, session, events });
    })();
    return () => { active = false; };
  }, [sessionId]);

  if (!view) {
    return (
      <p data-testid="session-detail-loading" className="p-4 text-xs text-muted-foreground">
        Loading session…
      </p>
    );
  }
  return <SessionDetailCard title={view.title} session={view.session} events={view.events} />;
}

type SessionScenarioKey = 'completedHero' | 'activeInProgress' | 'skippedDiagnostic';

interface SessionDetailWorkbenchArgs {
  scenario: SessionScenarioKey;
  showEventStream: boolean;
  showSpreadsheet: boolean;
}

const meta: Meta = {
  title: '5. Pages/Session Detail & Diagnostics',
  component: SessionDetailCard,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};
export default meta;

export const Workbench: StoryObj<SessionDetailWorkbenchArgs> = {
  args: {
    scenario: 'completedHero',
    showEventStream: true,
    showSpreadsheet: false,
  },
  argTypes: {
    scenario: {
      control: 'select',
      options: ['completedHero', 'activeInProgress', 'skippedDiagnostic'],
      description: 'Deterministic session telemetry state to inspect',
    },
    showEventStream: {
      control: 'boolean',
      description: 'Toggle the raw chronological EventRecord stream list',
    },
    showSpreadsheet: {
      control: 'boolean',
      description: 'Include SessionSummaryCard and ResultsSpreadsheetGrid rollup',
    },
  },
  render: ({ scenario, showEventStream, showSpreadsheet }) => {
    const active =
      scenario === 'activeInProgress'
        ? ACTIVE_SESSION_FIXTURE
        : scenario === 'skippedDiagnostic'
          ? DIAGNOSTIC_SESSION_FIXTURE
          : {
              title: sessionDetailFixture.note.title,
              session: sessionDetailFixture.session,
              events: sessionDetailFixture.statements,
            };
    const diagCount = diagnosticTexts(active.events).length;
    const run = buildMurphRowsRun();

    return (
      <WorkbenchStage
        title="Session Detail & Diagnostics"
        description="Inspect session summaries, output filter pills, compiler diagnostics, and spreadsheet rollups."
        maxWidth="xl"
        footer={
          <StateBar
            items={[
              { label: 'scenario', value: scenario, tone: 'primary' },
              { label: 'events', value: active.events.length },
              {
                label: 'diagnostics',
                value: diagCount,
                tone: diagCount > 0 ? 'warning' : 'success',
              },
            ]}
          />
        }
      >
        <div className="space-y-5">
          <SessionDetailCard
            title={active.title}
            session={active.session}
            events={active.events}
            showEventStream={showEventStream}
          />
          {showSpreadsheet && (
            <div className="space-y-4 border-t border-border pt-4">
              <SessionSummaryCard run={run} readOnly />
              <ResultsSpreadsheetGrid run={run} readOnly />
            </div>
          )}
        </div>
      </WorkbenchStage>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true }, layout: 'padded' },
  render: () => (
    <VariantMatrix
      title="Session Detail States"
      description="Side-by-side comparison of a completed Hero WOD session and a compiler skipped-dependency diagnostic session."
      columns={2}
    >
      <MatrixCell label="Completed Hero WOD" meta="Murph · 43:00 · 5 events" align="stretch">
        <SessionDetailCard
          title={sessionDetailFixture.note.title}
          session={sessionDetailFixture.session}
          events={sessionDetailFixture.statements}
          showEventStream={false}
        />
      </MatrixCell>
      <MatrixCell label="Skipped-Dependency Diagnostic" meta="warning token · 1 diagnostic" align="stretch">
        <SessionDetailCard
          title={DIAGNOSTIC_SESSION_FIXTURE.title}
          session={DIAGNOSTIC_SESSION_FIXTURE.session}
          events={DIAGNOSTIC_SESSION_FIXTURE.events}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const CompletedHeroSession: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true }, layout: 'padded' },
  render: () => <CompletedHeroSessionView />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('session-detail-title')).toHaveTextContent('Murph (Hero WOD)');
    await expect(canvas.getByTestId('session-detail-duration')).toHaveTextContent('43:00');
    await expect(canvas.getByTestId('session-detail-status')).toHaveTextContent('completed');

    const table = canvas.getByTestId('output-statements-table');
    await expect(table.querySelectorAll('tbody tr')).toHaveLength(5);
    await userEvent.click(canvas.getByTestId('output-filter-preset-segments'));
    await expect(table.querySelectorAll('tbody tr')).toHaveLength(3);

    const stream = canvas.getByTestId('session-event-stream');
    await expect(stream).toHaveTextContent('1.0 mi Run completed in 7:45');
    await expect(stream).toHaveTextContent('1.0 mi Run completed in 8:45');
    await expect(stream).toHaveTextContent('Workout finished. Total Time: 43:00');
  },
};

export const ActiveInProgressSession: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true }, layout: 'padded', domainState: 'activeSession' },
  render: () => <StoredSessionDetail sessionId="sess-active-fran" />,
};

export const SessionWithSkippedDependencyDiagnostic: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true }, layout: 'padded', domainState: 'skippedDependencyDiagnostic' },
  render: () => <StoredSessionDetail sessionId="sess-diagnostic-1" />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    const row = await canvas.findByTestId('skipped-dependency-diagnostic-row');
    await expect(row).toBeVisible();
    await expect(row).toHaveTextContent('Skipped work: missing required input resistance');
    await expect(canvas.getByTestId('session-detail-title')).toHaveTextContent('Unloaded Deadlift Diagnostic');
  },
};

export const SpreadsheetBreakdown: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true }, layout: 'padded' },
  render: () => {
    const run = buildMurphRowsRun();
    return (
      <div className="max-w-5xl space-y-5">
        <SessionSummaryCard run={run} readOnly />
        <ResultsSpreadsheetGrid run={run} readOnly />
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('session-summary-card')).toBeVisible();
    await expect(canvas.getByTestId('results-spreadsheet-grid')).toBeVisible();
  },
};
