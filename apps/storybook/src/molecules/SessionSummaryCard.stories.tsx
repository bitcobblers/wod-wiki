import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  SessionSummaryCard,
  type RowPrHighlight,
} from '@bitcobblers/wod-wiki-ui';
import type { EventRecord } from '@bitcobblers/wod-wiki-core';
import type { RowsRun } from '@bitcobblers/wod-wiki-wql';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const T0 = Date.parse('2026-10-24T10:00:00Z');

const SAMPLE_EVENTS: EventRecord[] = [
  {
    id: 'ev-story-1',
    resultId: 'res-story-1',
    noteId: 'note-fran',
    blockId: 'wod-1',
    blockVersion: 1,
    blockContentId: 'bc-fran',
    timestamp: T0,
    grain: 'event',
    outputType: 'segment',
    effortSlug: 'thruster',
    sourceBlockKey: 'seg-1',
    sourceStatementId: 1,
    stackLevel: 0,
    timeSpan: { started: T0, ended: T0 + 38_000 },
    metrics: [
      { type: 'effort', value: 'Thruster', origin: 'parser' },
      { type: 'rep', value: 21, unit: 'reps', origin: 'parser' },
      { type: 'weight', value: 95, unit: 'lb', origin: 'parser' },
      { type: 'elapsed', value: 38_000, unit: 'ms', origin: 'runtime' },
    ],
  },
  {
    id: 'ev-story-2',
    resultId: 'res-story-1',
    noteId: 'note-fran',
    blockId: 'wod-1',
    blockVersion: 1,
    blockContentId: 'bc-fran',
    timestamp: T0 + 38_000,
    grain: 'event',
    outputType: 'segment',
    effortSlug: 'pull-up',
    sourceBlockKey: 'seg-2',
    sourceStatementId: 2,
    stackLevel: 0,
    timeSpan: { started: T0 + 38_000, ended: T0 + 72_000 },
    metrics: [
      { type: 'effort', value: 'Pull-up', origin: 'parser' },
      { type: 'rep', value: 21, unit: 'reps', origin: 'parser' },
      { type: 'elapsed', value: 34_000, unit: 'ms', origin: 'runtime' },
    ],
  },
  {
    id: 'ev-story-3',
    resultId: 'res-story-1',
    noteId: 'note-fran',
    blockId: 'wod-1',
    blockVersion: 1,
    blockContentId: 'bc-fran',
    timestamp: T0 + 72_000,
    grain: 'event',
    outputType: 'segment',
    effortSlug: 'thruster',
    sourceBlockKey: 'seg-3',
    sourceStatementId: 3,
    stackLevel: 0,
    timeSpan: { started: T0 + 72_000, ended: T0 + 115_000 },
    metrics: [
      { type: 'effort', value: 'Thruster', origin: 'parser' },
      { type: 'rep', value: 15, unit: 'reps', origin: 'parser' },
      { type: 'weight', value: 95, unit: 'lb', origin: 'parser' },
      { type: 'elapsed', value: 43_000, unit: 'ms', origin: 'runtime' },
    ],
  },
] as EventRecord[];

function buildRun(rpe?: number, completed = true): RowsRun {
  return {
    resultId: 'res-story-1',
    noteId: 'note-fran',
    timestamp: T0,
    durationMs: 185_000,
    events: SAMPLE_EVENTS,
    summary: {
      noteTitle: 'Fran (21-15-9)',
      blockContentId: 'bc-fran',
      notebooks: ['notebook/benchmarks'],
      elapsedMs: 185_000,
      totalReps: 90,
      totalVolume: 4275,
      volumeUnit: 'lb',
      totalDistance: 0,
      distanceUnit: 'm',
      tis: 68,
      sessionLoad: 112,
      rpe,
      prCount: 1,
      roundsCompleted: 3,
      splitCount: 3,
      efforts: ['thruster', 'pull-up'],
      completed,
      movementRollup: [
        {
          effortSlug: 'thruster',
          label: 'Thruster',
          splits: 2,
          totalReps: 36,
          bestWeight: 95,
          totalVolume: 3420,
          volumeUnit: 'lb',
          totalDistance: 0,
          totalElapsedMs: 81_000,
        },
        {
          effortSlug: 'pull-up',
          label: 'Pull-up',
          splits: 1,
          totalReps: 21,
          totalVolume: 0,
          volumeUnit: 'lb',
          totalDistance: 0,
          totalElapsedMs: 34_000,
        },
      ],
    },
  };
}

const PR_HIGHLIGHTS = new Map<string | number, RowPrHighlight>([
  ['ev-story-1', { label: 'totalVolume', improvement: 250, unit: 'lb' }],
]);

interface SessionSummaryWorkbenchArgs {
  readOnly: boolean;
  showPrHighlight: boolean;
  completed: boolean;
  initialRpe: number;
  showActions: boolean;
}

function InteractiveSummaryHarness({
  readOnly = false,
  showPrHighlight = true,
  completed = true,
  initialRpe = 7,
  showActions = true,
}: Partial<SessionSummaryWorkbenchArgs>) {
  const [rpe, setRpe] = useState<number | undefined>(initialRpe || undefined);
  const [status, setStatus] = useState('Ready');

  return (
    <WorkbenchStage
      title="SessionSummaryCard"
      description="Authoritative session completion KPIs, movement rollups, PR badges, and RPE capture."
      maxWidth="lg"
      footer={
        <StateBar
          items={[
            { label: 'rpe', value: rpe !== undefined ? `${rpe}/10` : 'unrated' },
            { label: 'readOnly', value: String(readOnly) },
            { label: 'lastAction', value: status, tone: status !== 'Ready' ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <div className="space-y-3">
        <SessionSummaryCard
          run={buildRun(rpe, completed)}
          prHighlights={showPrHighlight ? PR_HIGHLIGHTS : undefined}
          readOnly={readOnly}
          onCaptureRpe={
            readOnly
              ? undefined
              : async (_id, nextRpe) => {
                  setRpe(nextRpe);
                  setStatus(`Captured RPE ${nextRpe}/10`);
                }
          }
          onOpenResults={showActions ? () => setStatus('Opened /results/res-story-1') : undefined}
          onAddToDashboard={showActions ? () => setStatus('Opened Add to Dashboard sheet') : undefined}
          onEditSource={showActions && !readOnly ? () => setStatus('Opened source note editor') : undefined}
        />
        {status !== 'Ready' && (
          <p data-testid="story-summary-status" className="font-mono text-xs text-muted-foreground">
            {status}
          </p>
        )}
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof SessionSummaryCard> = {
  title: '2. Molecules/SessionSummaryCard',
  component: SessionSummaryCard,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<SessionSummaryWorkbenchArgs> = {
  args: {
    readOnly: false,
    showPrHighlight: true,
    completed: true,
    initialRpe: 7,
    showActions: true,
  },
  argTypes: {
    readOnly: { control: 'boolean', description: 'Disable inline RPE capture and source edits' },
    showPrHighlight: { control: 'boolean', description: 'Highlight PR rows in the summary' },
    completed: { control: 'boolean', description: 'Completed vs partial session state' },
    initialRpe: { control: { type: 'range', min: 0, max: 10, step: 1 }, description: 'Initial RPE (0 = unrated)' },
    showActions: { control: 'boolean', description: 'Show Results / Dashboard / Edit actions' },
  },
  render: (args) => (
    <InteractiveSummaryHarness
      key={`${args.initialRpe}-${args.readOnly}-${args.completed}`}
      {...args}
    />
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="SessionSummaryCard Configurations"
      description="Interactive completed session, read-only archive summary, and unrated partial session."
      columns={1}
    >
      <MatrixCell label="Interactive with PR Highlight" meta="readOnly=false rpe=7" align="stretch">
        <SessionSummaryCard
          run={buildRun(7, true)}
          prHighlights={PR_HIGHLIGHTS}
          onCaptureRpe={async () => {}}
          onOpenResults={() => {}}
          onAddToDashboard={() => {}}
          onEditSource={() => {}}
        />
      </MatrixCell>
      <MatrixCell label="Read-Only Archive" meta="readOnly=true rpe=8" align="stretch">
        <SessionSummaryCard
          run={buildRun(8, true)}
          prHighlights={PR_HIGHLIGHTS}
          readOnly
          onOpenResults={() => {}}
        />
      </MatrixCell>
      <MatrixCell label="Unrated Partial Session (375px Mobile)" meta="width=375px" align="stretch">
        <div className="w-[375px] max-w-full overflow-x-hidden rounded-lg border border-border p-3">
          <SessionSummaryCard
            run={buildRun(undefined, false)}
            onCaptureRpe={async () => {}}
            onEditSource={() => {}}
            onAddToDashboard={() => {}}
            onOpenResults={() => {}}
          />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const InteractiveRpeCaptureCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <InteractiveSummaryHarness />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = canvas.getByTestId('session-summary-card');
    await expect(card).toBeVisible();
    await expect(card).toHaveTextContent('Fran (21-15-9)');
    await expect(card).toHaveTextContent('4,275 lb');

    const rpeTrigger = canvas.getByTestId('rpe-chip-res-story-1');
    await userEvent.click(rpeTrigger);
    await userEvent.click(canvas.getByTestId('rpe-option-res-story-1-8'));
    await expect(canvas.getByTestId('rpe-chip-res-story-1')).toHaveTextContent('RPE 8/10');
    await expect(canvas.getByTestId('story-summary-status')).toHaveTextContent('Captured RPE 8/10');
  },
};

export const ReadOnlySummaryCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <InteractiveSummaryHarness readOnly />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('session-summary-card')).toBeVisible();
    await expect(canvas.getByTestId('rpe-readonly-res-story-1')).toHaveTextContent('RPE 7/10');
  },
};

export const Mobile375AllActionsNoOverflow: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div
      data-testid="mobile-375-summary-shell"
      className="w-[375px] max-w-full overflow-x-hidden rounded-lg border border-border p-4"
    >
      <SessionSummaryCard
        run={buildRun(undefined)}
        prHighlights={PR_HIGHLIGHTS}
        onCaptureRpe={async () => {}}
        onEditSource={() => {}}
        onAddToDashboard={() => {}}
        onOpenResults={() => {}}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shell = canvas.getByTestId('mobile-375-summary-shell');
    const card = canvas.getByTestId('session-summary-card');
    await expect(card).toBeVisible();
    await expect(canvas.getByRole('button', { name: /Rate RPE/i })).toBeVisible();
    await expect(canvas.getByTestId('session-summary-edit-source')).toBeVisible();
    await expect(canvas.getByTestId('session-summary-add-dashboard')).toBeVisible();
    await expect(canvas.getByTestId('session-summary-open-results')).toBeVisible();
    await expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
    await expect(shell.scrollWidth).toBeLessThanOrEqual(shell.clientWidth);
  },
};
