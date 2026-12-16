import { useEffect, useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MetricType } from '@bitcobblers/wod-wiki-engine';
import type { ScriptBlock } from '@/components/Editor/types';
import { createRuntimeForBlock } from '@/app/editor/runtimeTimerModel';
import type { CollectionItem } from '@/hooks/useCollectionMetrics';
import { CollectionWizard } from '@/components/organisms/review/CollectionWizard';
import { SessionSource } from '@/components/organisms/review/SessionSource';
import { BlockDebugDialog } from '@/components/organisms/track/BlockDebugDialog';
import { MetricTrackerCard } from '@/components/organisms/track/MetricTrackerCard';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../../testing/workbench';

const SAMPLE_BLOCK: ScriptBlock = {
  id: 'track-debug-block',
  dialect: 'time',
  startLine: 0,
  endLine: 4,
  content: '(3)\n  21 Thrusters 95lb\n  12 Pull-ups',
  state: 'parsed',
  widgetIds: {},
  version: 1,
  createdAt: 0,
};

const SAMPLE_COLLECTION_ITEMS: CollectionItem[] = [
  {
    kind: 'value',
    blockKey: 'blk-thrusters-1',
    exerciseLabel: 'Thrusters',
    metricType: MetricType.Resistance,
    hint: 'Enter barbell weight (lb)',
    origin: 'hinted',
    intent: 'target',
    statementIndex: 1,
    unit: 'lb',
    deferrable: true,
  },
  {
    kind: 'value',
    blockKey: 'blk-pullups-1',
    exerciseLabel: 'Pull-ups',
    metricType: MetricType.Rep,
    hint: 'Completed reps',
    origin: 'hinted',
    intent: 'actual',
    statementIndex: 2,
    deferrable: true,
  },
];

const SAMPLE_SUMMARIES = [
  { key: 'reps', label: 'Reps', value: 90, unit: 'reps', metricType: 'rep' },
  { key: 'volume', label: 'Volume', value: 4275, unit: 'lb', metricType: 'resistance' },
  { key: 'distance', label: 'Distance', value: 1200, unit: 'm', metricType: 'distance' },
  { key: 'elapsed', label: 'Elapsed', value: 245_000, unit: 'ms', metricType: 'duration' },
] as const;

interface TrackAndReviewArgs {
  surface: 'collectionWizard' | 'metricTrackerCard' | 'blockDebugDialog' | 'sessionSource';
  wizardMode: 'pre-run' | 'post-run';
  debugOpen: boolean;
}

function TrackAndReviewWorkbench({ surface, wizardMode, debugOpen }: TrackAndReviewArgs) {
  const [openDebug, setOpenDebug] = useState(debugOpen);
  const [savedLog, setSavedLog] = useState('none');

  const runtime = useMemo(() => createRuntimeForBlock(SAMPLE_BLOCK), []);
  useEffect(() => () => runtime?.dispose(), [runtime]);

  const activeBlock = runtime?.stack.current ?? runtime?.stack.blocks[0];

  return (
    <WorkbenchStage
      title="Track & Review Modules"
      description="CollectionWizard (pre-run & post-run), MetricTrackerCard telemetry strip, BlockDebugDialog, and SessionSource."
      maxWidth="xl"
      footer={
        <StateBar
          items={[
            { label: 'Surface', value: surface, tone: 'primary' },
            { label: 'Wizard Mode', value: wizardMode },
            { label: 'Last Save', value: savedLog },
          ]}
        />
      }
    >
      {surface === 'collectionWizard' && (
        <div className="max-w-md">
          <CollectionWizard
            key={wizardMode}
            mode={wizardMode}
            items={SAMPLE_COLLECTION_ITEMS}
            onSave={(item, val) => setSavedLog(`${item.exerciseLabel}=${String(val)}`)}
            onSkip={(item) => setSavedLog(`skipped:${item.exerciseLabel}`)}
            onStart={() => setSavedLog('started')}
            onClose={() => setSavedLog('closed')}
          />
        </div>
      )}

      {surface === 'metricTrackerCard' && (
        <MetricTrackerCard summariesOverride={SAMPLE_SUMMARIES} />
      )}

      {surface === 'blockDebugDialog' && runtime && activeBlock && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setOpenDebug(true)}
            className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
          >
            Open BlockDebugDialog ({activeBlock.label})
          </button>
          <BlockDebugDialog
            open={openDebug}
            onOpenChange={setOpenDebug}
            block={activeBlock}
            runtime={runtime}
          />
        </div>
      )}

      {surface === 'sessionSource' && (
        <SessionSource sessionId="sess-preview-missing" />
      )}
    </WorkbenchStage>
  );
}

const meta: Meta<TrackAndReviewArgs> = {
  title: '3. Organisms/Timer & Cast/Track & Review',
  component: TrackAndReviewWorkbench,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'populatedJournal',
  },
  args: {
    surface: 'collectionWizard',
    wizardMode: 'pre-run',
    debugOpen: false,
  },
  argTypes: {
    surface: {
      control: 'select',
      options: ['collectionWizard', 'metricTrackerCard', 'blockDebugDialog', 'sessionSource'],
      description: 'Track or review organism to inspect',
    },
    wizardMode: {
      control: 'inline-radio',
      options: ['pre-run', 'post-run'],
      description: 'CollectionWizard target vs post-run actual collection mode',
    },
    debugOpen: { control: 'boolean', description: 'Open BlockDebugDialog modal' },
  },
};

export default meta;
type Story = StoryObj<TrackAndReviewArgs>;

export const Workbench: Story = {
  render: (args) => <TrackAndReviewWorkbench key={`${args.debugOpen}-${args.wizardMode}`} {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => <TrackAndReviewMatrix />,
};

function TrackAndReviewMatrix() {
  const [debugOpen, setDebugOpen] = useState(false);
  const runtime = useMemo(() => createRuntimeForBlock(SAMPLE_BLOCK), []);
  useEffect(() => () => runtime?.dispose(), [runtime]);
  const activeBlock = runtime?.stack.current ?? runtime?.stack.blocks[0];

  return (
    <VariantMatrix
      title="Track & Review Organisms"
      description="Pre-run & post-run CollectionWizard, MetricTrackerCard summaries, SessionSource, and BlockDebugDialog."
      columns={2}
    >
      <MatrixCell label="CollectionWizard (Pre-Run)" meta='mode="pre-run"' align="stretch">
        <CollectionWizard
          mode="pre-run"
          items={SAMPLE_COLLECTION_ITEMS}
          onSave={() => {}}
          onSkip={() => {}}
          onStart={() => {}}
        />
      </MatrixCell>
      <MatrixCell label="MetricTrackerCard" meta="4 live summaries" align="stretch">
        <MetricTrackerCard summariesOverride={SAMPLE_SUMMARIES} />
        <MetricTrackerCard
          entriesOverride={[
            { label: 'Power', value: 312, unit: 'W', metricType: 'power' },
            { label: 'RPE', value: 8, metricType: 'rpe' },
          ]}
        />
      </MatrixCell>
      <MatrixCell label="SessionSource" meta="pinned block replay" align="stretch">
        <SessionSource sessionId="sess-preview-missing" />
      </MatrixCell>
      <MatrixCell label="BlockDebugDialog" meta="Statements · Behaviors · Memory" align="start">
        {runtime && activeBlock ? (
          <>
            <button
              type="button"
              onClick={() => setDebugOpen(true)}
              className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              Inspect Active Block
            </button>
            <BlockDebugDialog
              open={debugOpen}
              onOpenChange={setDebugOpen}
              block={activeBlock}
              runtime={runtime}
            />
          </>
        ) : null}
      </MatrixCell>
    </VariantMatrix>
  );
}
