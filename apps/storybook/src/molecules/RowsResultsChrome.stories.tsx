import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import type { EventRecord } from '@bitcobblers/wod-wiki-core';
import type { RowsQueryResult } from '@bitcobblers/wod-wiki-wql';
import { RowsResultsChrome } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const T0 = Date.parse('2026-10-24T10:00:00Z');

const BASE_EVENTS: EventRecord[] = [
  {
    id: 'row-ev-1',
    resultId: 'res-chrome-1',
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
      { type: 'effort', value: 'Thruster', image: 'Thruster', origin: 'parser' },
      { type: 'rep', value: 21, unit: 'reps', image: '21', origin: 'parser' },
      { type: 'resistance', value: 95, unit: 'lb', image: '95 lb', origin: 'parser' },
      { type: 'elapsed', value: 38_000, unit: 'ms', origin: 'runtime' },
    ],
  },
  {
    id: 'row-ev-2',
    resultId: 'res-chrome-1',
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
      { type: 'effort', value: 'Pull-up', image: 'Pull-up', origin: 'parser' },
      { type: 'rep', value: 21, unit: 'reps', image: '21', origin: 'parser' },
      { type: 'elapsed', value: 34_000, unit: 'ms', origin: 'runtime' },
    ],
  },
] as EventRecord[];

function buildSessionResult(rpe?: number): RowsQueryResult {
  const events: EventRecord[] =
    rpe !== undefined
      ? [
          ...BASE_EVENTS,
          {
            id: 'row-rpe',
            resultId: 'res-chrome-1',
            noteId: 'note-fran',
            blockId: 'wod-1',
            blockVersion: 1,
            timestamp: T0 + 75_000,
            grain: 'summary',
            outputType: 'completion',
            metrics: [{ type: 'session_rpe', value: rpe, origin: 'user' }],
          } as unknown as EventRecord,
        ]
      : BASE_EVENTS;

  return {
    parsed: {
      family: 'find',
      target: 'session',
      raw: ':session{result:res-chrome-1}',
      filters: [{ key: 'result', values: [{ value: 'res-chrome-1', wildcard: false }] }],
      groupBy: [],
    },
    runs: [
      {
        resultId: 'res-chrome-1',
        noteId: 'note-fran',
        timestamp: T0,
        durationMs: 185_000,
        events,
        summary: {
          noteTitle: 'Fran (21-15-9)',
          blockContentId: 'bc-fran',
          elapsedMs: 185_000,
          totalReps: 42,
          totalVolume: 1995,
          volumeUnit: 'lb',
          totalDistance: 0,
          distanceUnit: 'm',
          rpe,
          roundsCompleted: 1,
          splitCount: 2,
          efforts: ['thruster', 'pull-up'],
          movementRollup: [],
        },
      },
    ],
    totalEvents: events.length,
  } as unknown as RowsQueryResult;
}

interface RowsChromeWorkbenchArgs {
  initialRpe: number;
  allowEdits: boolean;
  comparePr: boolean;
}

function RowsChromeWorkbench({ initialRpe, allowEdits, comparePr }: RowsChromeWorkbenchArgs) {
  const [rpe, setRpe] = useState<number | undefined>(initialRpe || undefined);
  const [lastAction, setLastAction] = useState('none');

  return (
    <WorkbenchStage
      title="RowsResultsChrome"
      description="Session results chrome wrapping RowsTable with inline RPE capture, PR comparison, and quick actions."
      maxWidth="xl"
      footer={
        <StateBar
          items={[
            { label: 'rpe', value: rpe !== undefined ? `${rpe}/10` : 'unrated' },
            { label: 'lastAction', value: lastAction, tone: lastAction !== 'none' ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <RowsResultsChrome
        resultId="res-chrome-1"
        sessionResult={buildSessionResult(rpe)}
        comparePr={comparePr}
        onCaptureRpe={
          allowEdits
            ? async (_id, nextRpe) => {
                setRpe(nextRpe);
                setLastAction(`Captured RPE ${nextRpe}`);
              }
            : undefined
        }
        onOpenResults={() => setLastAction('Open Results')}
        onAddToDashboard={() => setLastAction('Add to Dashboard')}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof RowsResultsChrome> = {
  title: '2. Molecules/RowsResultsChrome',
  component: RowsResultsChrome,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<RowsChromeWorkbenchArgs> = {
  args: {
    initialRpe: 8,
    allowEdits: true,
    comparePr: true,
  },
  argTypes: {
    initialRpe: { control: { type: 'range', min: 0, max: 10, step: 1 } },
    allowEdits: { control: 'boolean' },
    comparePr: { control: 'boolean' },
  },
  render: (args) => (
    <RowsChromeWorkbench key={`${args.initialRpe}-${args.allowEdits}`} {...args} />
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="RowsResultsChrome Modes"
      description="Editable session rows with RPE capture vs read-only archive rows."
      columns={1}
    >
      <MatrixCell label="Interactive Session Rows" meta="onCaptureRpe enabled" align="stretch">
        <RowsResultsChrome
          resultId="res-chrome-1"
          sessionResult={buildSessionResult(8)}
          onCaptureRpe={async () => {}}
          onOpenResults={() => {}}
          onAddToDashboard={() => {}}
        />
      </MatrixCell>
      <MatrixCell label="Read-Only Session Rows" meta="readOnly" align="stretch">
        <RowsResultsChrome
          resultId="res-chrome-1"
          sessionResult={buildSessionResult(7)}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RenderAndRpeCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <RowsChromeWorkbench initialRpe={7} allowEdits comparePr={false} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Thruster/i)).toBeVisible();
    const trigger = canvas.getByTestId('rpe-chip-res-chrome-1');
    await userEvent.click(trigger);
    await userEvent.click(canvas.getByTestId('rpe-option-res-chrome-1-9'));
    await expect(canvas.getByTestId('rpe-chip-res-chrome-1')).toHaveTextContent('RPE 9/10');
  },
};
