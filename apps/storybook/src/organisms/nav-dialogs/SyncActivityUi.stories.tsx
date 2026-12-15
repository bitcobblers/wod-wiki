import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  SyncActivityIndicators,
  SyncActivityNotifier,
} from '@app/nav/SyncActivityUi';
import {
  beginSyncActivity,
  reportSyncError,
  reportSyncProgress,
  reportSyncResult,
  type SyncProgressItem,
} from '@/services/syncActivity';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type ProgressPhase = SyncProgressItem['phase'];

interface SyncActivityWorkbenchArgs {
  downloadingCount: number;
  uploadingCount: number;
  label: string;
  showProgress: boolean;
  chunkId: string;
  phase: ProgressPhase;
  completedRecords: number;
  totalRecords: number;
}

function SyncActivityWorkbenchHarness({
  downloadingCount,
  uploadingCount,
  label,
  showProgress,
  chunkId,
  phase,
  completedRecords,
  totalRecords,
}: SyncActivityWorkbenchArgs) {
  const [lastEvent, setLastEvent] = useState('Active store synced');

  useEffect(() => {
    const enders: Array<() => void> = [];
    for (let i = 0; i < downloadingCount; i += 1) {
      enders.push(beginSyncActivity('download', label));
    }
    for (let i = 0; i < uploadingCount; i += 1) {
      enders.push(beginSyncActivity('upload', label));
    }
    if (showProgress && (downloadingCount > 0 || uploadingCount > 0)) {
      reportSyncProgress({
        sourceId: 'core-seed',
        sourceLabel: label,
        chunkId,
        phase,
        completedRecords,
        totalRecords,
      });
    } else {
      reportSyncProgress(null);
    }

    return () => {
      for (const end of enders) end();
      reportSyncProgress(null);
    };
  }, [
    downloadingCount,
    uploadingCount,
    label,
    showProgress,
    chunkId,
    phase,
    completedRecords,
    totalRecords,
  ]);

  return (
    <MemoryRouter initialEntries={['/journal']}>
      <SyncActivityNotifier />
      <WorkbenchStage
        title="SyncActivityUi"
        description="Header upload/download spinners (SyncActivityIndicators) paired with the toast observer (SyncActivityNotifier)."
        maxWidth="lg"
        footer={
          <StateBar
            items={[
              { label: 'Downloading', value: downloadingCount, tone: downloadingCount > 0 ? 'primary' : 'default' },
              { label: 'Uploading', value: uploadingCount, tone: uploadingCount > 0 ? 'primary' : 'default' },
              { label: 'Phase', value: showProgress ? phase : 'none' },
              { label: 'Event', value: lastEvent },
            ]}
          />
        }
      >
        <div className="space-y-4">
          <div className="flex min-h-12 items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-4 py-2">
            <span className="text-xs font-semibold text-foreground">App Header Sync Slot</span>
            <div className="flex items-center gap-2">
              <SyncActivityIndicators />
              {downloadingCount === 0 && uploadingCount === 0 && (
                <span className="font-mono text-xs text-muted-foreground">Idle (renders null)</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                reportSyncResult({ source: label || 'Core Feed', added: 14, updated: 3 });
                setLastEvent('Reported sync result toast');
              }}
            >
              Trigger Completion Toast
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => {
                reportSyncError('Unable to reach feed manifest endpoint.');
                setLastEvent('Reported sync error toast');
              }}
            >
              Trigger Error Toast
            </Button>
          </div>
        </div>
      </WorkbenchStage>
    </MemoryRouter>
  );
}

type MatrixPreset = 'idle' | 'download-progress' | 'dual-concurrent' | 'upload-only';

function SyncActivityMatrixHarness() {
  const [preset, setPreset] = useState<MatrixPreset>('download-progress');

  useEffect(() => {
    const enders: Array<() => void> = [];
    if (preset === 'download-progress') {
      enders.push(beginSyncActivity('download', 'Benchmark Feed'));
      reportSyncProgress({
        sourceId: 'benchmarks',
        sourceLabel: 'Benchmark Feed',
        chunkId: 'girls-wods.json',
        phase: 'applying',
        completedRecords: 4,
        totalRecords: 12,
      });
    } else if (preset === 'dual-concurrent') {
      enders.push(beginSyncActivity('download', 'Seed Corpus'));
      enders.push(beginSyncActivity('download', 'Community Feed'));
      enders.push(beginSyncActivity('upload', 'Turso Cloud'));
      reportSyncProgress({
        sourceId: 'seed',
        sourceLabel: 'Seed Corpus',
        chunkId: 'hero-wods.json',
        phase: 'fetching',
        completedRecords: 1,
        totalRecords: 6,
      });
    } else if (preset === 'upload-only') {
      enders.push(beginSyncActivity('upload', 'Journal Vault'));
      reportSyncProgress(null);
    } else {
      reportSyncProgress(null);
    }

    return () => {
      for (const end of enders) end();
      reportSyncProgress(null);
    };
  }, [preset]);

  const presets: ReadonlyArray<{
    id: MatrixPreset;
    label: string;
    meta: string;
    summary: string;
  }> = [
    {
      id: 'idle',
      label: 'Idle Store',
      meta: 'downloading=0, uploading=0',
      summary: 'Indicators return null so the app header stays uncluttered.',
    },
    {
      id: 'download-progress',
      label: 'Single Download + Progress',
      meta: 'chunk + record counter',
      summary: 'Shows spinning download icon with granular chunk progress badge.',
    },
    {
      id: 'dual-concurrent',
      label: 'Concurrent Upload + Downloads',
      meta: '2 downloads, 1 upload',
      summary: 'Displays directional counters beside each active spinner.',
    },
    {
      id: 'upload-only',
      label: 'Cloud Upload Only',
      meta: 'uploading=1',
      summary: 'Shows upload spinner while pushing local mutations to sync storage.',
    },
  ];

  return (
    <MemoryRouter initialEntries={['/journal']}>
      <SyncActivityNotifier />
      <div className="space-y-4">
        <div className="flex min-h-12 max-w-6xl items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-foreground">Live Shared Bus Preview:</span>
            <code className="font-mono text-xs text-primary">{preset}</code>
          </div>
          <div className="flex items-center gap-2">
            <SyncActivityIndicators />
            {preset === 'idle' && (
              <span className="font-mono text-xs text-muted-foreground">Idle</span>
            )}
          </div>
        </div>

        <VariantMatrix
          title="SyncActivityUi Store States"
          description="Select a state to drive the shared external syncActivity bus and inspect SyncActivityIndicators live."
          columns={2}
        >
          {presets.map((item) => (
            <MatrixCell
              key={item.id}
              label={item.label}
              meta={item.meta}
              align="stretch"
            >
              <p className="text-xs text-muted-foreground">{item.summary}</p>
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant={preset === item.id ? 'default' : 'outline'}
                  onClick={() => setPreset(item.id)}
                >
                  {preset === item.id ? 'Active State' : 'Activate State'}
                </Button>
              </div>
            </MatrixCell>
          ))}
        </VariantMatrix>
      </div>
    </MemoryRouter>
  );
}

const meta: Meta<typeof SyncActivityIndicators> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/SyncActivityUi',
  component: SyncActivityIndicators,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<SyncActivityWorkbenchArgs> = {
  args: {
    downloadingCount: 1,
    uploadingCount: 1,
    label: 'Benchmark Feed',
    showProgress: true,
    chunkId: 'girls-wods.json',
    phase: 'applying',
    completedRecords: 3,
    totalRecords: 10,
  },
  argTypes: {
    downloadingCount: {
      control: { type: 'number', min: 0, max: 5, step: 1 },
      description: 'Number of concurrent active download tasks',
    },
    uploadingCount: {
      control: { type: 'number', min: 0, max: 5, step: 1 },
      description: 'Number of concurrent active upload tasks',
    },
    label: {
      control: 'text',
      description: 'Human-readable sync source label shown in tooltips and aria-label',
    },
    showProgress: {
      control: 'boolean',
      description: 'Publishes granular chunk/record progress metadata',
    },
    chunkId: {
      control: 'text',
      description: 'Active chunk identifier displayed beside the spinner',
    },
    phase: {
      control: 'select',
      options: ['checking', 'fetching', 'applying', 'committed', 'finalizing'],
      description: 'Current sync pipeline phase',
    },
    completedRecords: {
      control: { type: 'number', min: 0, max: 50, step: 1 },
      description: 'Zero-based completed record count (rendered as completed+1/total)',
    },
    totalRecords: {
      control: { type: 'number', min: 1, max: 50, step: 1 },
      description: 'Total records in the active chunk',
    },
  },
  render: (args) => <SyncActivityWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <SyncActivityMatrixHarness />,
};
