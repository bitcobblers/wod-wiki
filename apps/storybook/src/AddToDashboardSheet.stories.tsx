import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import type { SessionActionContext } from '@bitcobblers/wod-wiki-ui';
import { AddToDashboardSheet } from '@app/views/analytics/AddToDashboardSheet';
import { TEST_IDS } from '@/lib/testIds';
import { storyActions } from './testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from './testing/workbench';

function buildSampleContext(overrides?: {
  noteTitle?: string;
  roundsCompleted?: number;
  totalReps?: number;
  totalVolume?: number;
  volumeUnit?: 'lb' | 'kg';
}): SessionActionContext {
  const noteTitle = overrides?.noteTitle ?? 'Fran (21-15-9)';
  const totalReps = overrides?.totalReps ?? 90;
  const totalVolume = overrides?.totalVolume ?? 4275;
  const volumeUnit = overrides?.volumeUnit ?? 'lb';
  const roundsCompleted = overrides?.roundsCompleted ?? 3;

  return {
    resultId: 'res-story-fran',
    noteId: 'note-fran',
    noteTitle,
    blockContentId: 'bc-fran-wod',
    notebooks: ['notebook/benchmarks'],
    summary: {
      noteTitle,
      blockContentId: 'bc-fran-wod',
      notebooks: ['notebook/benchmarks'],
      elapsedMs: 185_000,
      totalReps,
      totalVolume,
      volumeUnit,
      totalDistance: 0,
      distanceUnit: 'm',
      tis: 68,
      roundsCompleted,
      splitCount: 6,
      efforts: ['thruster', 'pull-up'],
      movementRollup: [
        {
          effortSlug: 'thruster',
          label: 'Thruster',
          splits: 3,
          totalReps: Math.round(totalReps / 2),
          totalVolume,
          volumeUnit,
          totalDistance: 0,
          totalElapsedMs: 95_000,
        },
        {
          effortSlug: 'pull-up',
          label: 'Pull-up',
          splits: 3,
          totalReps: Math.floor(totalReps / 2),
          totalVolume: 0,
          volumeUnit,
          totalDistance: 0,
          totalElapsedMs: 90_000,
        },
      ],
    },
  };
}

interface AddToDashboardStoryArgs {
  open: boolean;
  noteTitle: string;
  totalReps: number;
  totalVolume: number;
  volumeUnit: 'lb' | 'kg';
}

function AddToDashboardSheetHarness(args: AddToDashboardStoryArgs) {
  const [open, setOpen] = useState(args.open);
  const [status, setStatus] = useState('Sheet ready');

  useEffect(() => {
    setOpen(args.open);
  }, [args.open]);

  const context = buildSampleContext({
    noteTitle: args.noteTitle,
    totalReps: args.totalReps,
    totalVolume: args.totalVolume,
    volumeUnit: args.volumeUnit,
  });

  return (
    <WorkbenchStage
      title="AddToDashboardSheet"
      description="Two-step sheet for converting a completed workout session into a reusable WQL dashboard widget."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Open Add to Dashboard
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'primary' : 'default' },
            { label: 'workout', value: args.noteTitle },
            { label: 'volume', value: `${args.totalVolume} ${args.volumeUnit}` },
            { label: 'lastAction', value: status },
          ]}
        />
      }
    >
      <p data-testid="story-add-dash-status" className="text-xs text-muted-foreground">
        Configure a metric and destination dashboard from a recorded session summary.
      </p>
      <AddToDashboardSheet
        open={open}
        onOpenChange={setOpen}
        context={context}
        onNavigateDashboard={(slug) => setStatus(`Navigated to /dashboard/${slug}`)}
        onOpenInStudio={(wql) => setStatus(`Opened Studio with: ${wql}`)}
      />
    </WorkbenchStage>
  );
}

function MatrixLauncher({
  label,
  context,
}: {
  label: string;
  context: SessionActionContext;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2 w-full">
      <div className="text-xs text-muted-foreground">
        {context.noteTitle} · {context.summary?.totalReps ?? 0} reps · {context.summary?.totalVolume ?? 0}{' '}
        {context.summary?.volumeUnit ?? 'lb'}
      </div>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {label}
      </Button>
      <AddToDashboardSheet
        open={open}
        onOpenChange={setOpen}
        context={context}
        onNavigateDashboard={() => setOpen(false)}
        onOpenInStudio={() => setOpen(false)}
      />
    </div>
  );
}

const meta: Meta<AddToDashboardStoryArgs> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/AddToDashboardSheet',
  component: AddToDashboardSheetHarness,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'padded',
  },
  args: {
    open: true,
    noteTitle: 'Fran (21-15-9)',
    totalReps: 90,
    totalVolume: 4275,
    volumeUnit: 'lb',
  },
  argTypes: {
    open: { control: 'boolean', description: 'Controls whether the slide-over sheet is open' },
    noteTitle: { control: 'text', description: 'Source workout note title shown in the sheet header' },
    totalReps: { control: { type: 'number', min: 0, step: 5 }, description: 'Total reps recorded in the session' },
    totalVolume: { control: { type: 'number', min: 0, step: 250 }, description: 'Total tonnage recorded in the session' },
    volumeUnit: { control: 'inline-radio', options: ['lb', 'kg'], description: 'Volume unit for derived WQL preview' },
  },
};

export default meta;
type Story = StoryObj<AddToDashboardStoryArgs>;

export const Workbench: Story = {
  render: (args) => <AddToDashboardSheetHarness {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="AddToDashboardSheet Session Contexts"
      description="Launch the sheet with benchmark metcon (lb) or heavy strength (kg) session telemetry."
      columns={2}
    >
      <MatrixCell label="Benchmark Metcon (lb)" meta="Fran · 90 reps · 4,275 lb" align="stretch">
        <MatrixLauncher label="Open Fran Sheet" context={buildSampleContext()} />
      </MatrixCell>
      <MatrixCell label="Strength Volume Block (kg)" meta="Back Squat 5x5 · 25 reps · 3,000 kg" align="stretch">
        <MatrixLauncher
          label="Open Squat Sheet"
          context={buildSampleContext({
            noteTitle: 'Back Squat 5×5',
            roundsCompleted: 5,
            totalReps: 25,
            totalVolume: 3000,
            volumeUnit: 'kg',
          })}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const TwoStepConfigurationFlow: Story = {
  tags: ['!dev'],
  render: (args) => <AddToDashboardSheetHarness {...args} />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const body = within(canvasElement.ownerDocument.body);

    const sheet = await body.findByTestId(TEST_IDS.ADD_DASHBOARD_SHEET);
    await expect(sheet).toBeVisible();

    await userEvent.click(body.getByTestId(TEST_IDS.ADD_DASHBOARD_WQL_DISCLOSURE));
    await userEvent.click(await within(sheet).findByTestId('query-builder-yaml-toggle'));
    await expect(await within(sheet).findByText(/view:\s*timeseries/i)).toBeVisible();

    await userEvent.click(body.getByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    await userEvent.click(await body.findByTestId(TEST_IDS.ADD_DASHBOARD_MODE_NEW));
    await expect(body.getByTestId(TEST_IDS.ADD_DASHBOARD_NEW_TITLE)).toBeVisible();
  },
};
