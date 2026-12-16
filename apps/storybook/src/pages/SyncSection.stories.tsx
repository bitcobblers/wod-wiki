import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { SyncSection, type SyncSectionDeps } from '@app/pages/SyncSection';
import type { FeedStatus } from '@/services/feed/feedSync';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

const POPULATED_FEED_STATUS: FeedStatus = {
  sources: [
    {
      id: 'core',
      label: 'Core',
      url: 'https://wod.wiki/seed/core/',
      description: 'Bundled efforts, equipment, guides, and starter dashboards.',
      autoImport: true,
      notebooks: [],
      stored: { version: 1790236800000, schema: 8, builtAt: '2026-09-24T12:00:00Z', importedAt: 1790236800000 },
      remote: { version: 1790236800000, schema: 8, builtAt: '2026-09-24T12:00:00Z' },
      remoteError: null,
      upToDate: true,
      indexed: true,
      count: 420,
      bytes: 185_000,
      checkedAt: 1790236800000,
      subscribed: true,
      autoSync: true,
    },
    {
      id: 'sport-crossfit',
      label: 'CrossFit Benchmarks',
      url: 'https://feeds.wod.wiki/crossfit/',
      repositoryUrl: 'https://github.com/bitcobblers/wod-feeds-crossfit',
      description: 'Classic Girls, Heroes, and Open workout catalogs.',
      autoImport: false,
      notebooks: [
        {
          id: 'crossfit-girls',
          label: 'The Girls',
          chunkId: 'crossfit-girls',
          count: 24,
          bytes: 32_000,
          chunkBytes: 32_000,
          imported: true,
          offlineReady: true,
          subscribed: true,
          overrideCount: 2,
        },
        {
          id: 'crossfit-heroes',
          label: 'Hero WODs',
          chunkId: 'crossfit-heroes',
          count: 85,
          bytes: 112_000,
          chunkBytes: 112_000,
          imported: false,
          offlineReady: false,
          subscribed: true,
        },
      ],
      stored: { version: 1790150400000, schema: 8, builtAt: '2026-09-23T12:00:00Z', importedAt: 1790150400000 },
      remote: { version: 1790236800000, schema: 8, builtAt: '2026-09-24T12:00:00Z' },
      remoteError: null,
      upToDate: false,
      indexed: true,
      count: 109,
      bytes: 144_000,
      indexBytes: 18_400,
      chunkBytes: 144_000,
      hasOfflineChunks: true,
      offlinePolicy: 'index-only',
      checkedAt: 1790236800000,
      subscribed: true,
      autoSync: false,
    },
    {
      id: 'kettlebell-hardstyle',
      label: 'Kettlebell Hardstyle',
      url: 'https://feeds.wod.wiki/kettlebell/',
      description: 'Simple & Sinister, Armor Building Complex, and ballistic progressions.',
      autoImport: false,
      notebooks: [
        {
          id: 'kb-foundations',
          label: 'KB Foundations',
          chunkId: 'kb-foundations',
          count: 18,
          bytes: 24_000,
          imported: false,
          subscribed: false,
        },
      ],
      stored: null,
      remote: { version: 1790236800000, schema: 8, builtAt: '2026-09-24T12:00:00Z' },
      remoteError: null,
      upToDate: false,
      indexed: false,
      count: 18,
      bytes: 24_000,
      checkedAt: 1790236800000,
      subscribed: false,
      autoSync: false,
    },
  ],
};

const EMPTY_FEED_STATUS: FeedStatus = {
  sources: [POPULATED_FEED_STATUS.sources[0]!],
};

function makeDeps(status: FeedStatus): SyncSectionDeps {
  return {
    readFeedStatus: async () => status,
    syncFeedSource: async () => 'current',
    subscribeFeed: async () => 'imported',
    runFeedSync: async () => 'current',
  };
}

interface SyncSectionWorkbenchArgs {
  preset: 'populated' | 'coreOnly';
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

const meta: Meta = {
  title: '5. Pages/SyncSection',
  component: SyncSection,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/settings/sync',
    routePath: '/settings/sync',
  },
};

export default meta;

export const Workbench: StoryObj<SyncSectionWorkbenchArgs> = {
  args: {
    preset: 'populated',
    frameWidth: 'xl',
    showStateBar: true,
  },
  argTypes: {
    preset: {
      control: 'inline-radio',
      options: ['populated', 'coreOnly'],
      description: 'Injected feed status snapshot (multi-feed with pending update vs Core-only)',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the sync settings stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show feed source count in the footer StateBar',
    },
  },
  render: ({ preset, frameWidth, showStateBar }) => {
    const status = preset === 'populated' ? POPULATED_FEED_STATUS : EMPTY_FEED_STATUS;
    return (
      <div className="min-h-screen bg-background p-4">
        <WorkbenchStage
          title="SyncSection"
          description="Content feed sync manager (/settings/sync) showing Core, subscribed, and available community catalogs."
          maxWidth={frameWidth}
          footer={
            showStateBar ? (
              <StateBar
                items={[
                  { label: 'preset', value: preset, tone: 'primary' },
                  { label: 'sources', value: status.sources.length },
                ]}
              />
            ) : undefined
          }
        >
          <SyncSection key={preset} deps={makeDeps(status)} />
        </WorkbenchStage>
      </div>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'populatedJournal',
    route: '/settings/sync',
    routePath: '/settings/sync',
  },
  render: () => (
    <VariantMatrix
      title="SyncSection — Multi-Feed vs Core-Only"
      description="Compare a populated multi-source feed catalog against a fresh Core-only setup."
      columns={2}
    >
      <MatrixCell label="Multi-Feed Catalog" meta="3 sources · update available" align="stretch">
        <div className="max-h-[540px] overflow-auto rounded-md border border-border bg-background p-4">
          <SyncSection deps={makeDeps(POPULATED_FEED_STATUS)} />
        </div>
      </MatrixCell>
      <MatrixCell label="Core-Only Default" meta="1 core source · up to date" align="stretch">
        <div className="max-h-[540px] overflow-auto rounded-md border border-border bg-background p-4">
          <SyncSection deps={makeDeps(EMPTY_FEED_STATUS)} />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersInjectedFeedSources: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'padded',
    route: '/settings/sync',
    routePath: '/settings/sync',
  },
  render: () => <SyncSection deps={makeDeps(POPULATED_FEED_STATUS)} />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.findByTestId('feed-source-core')).resolves.toBeVisible();
    await expect(canvas.getByTestId('feed-source-sport-crossfit')).toBeVisible();
    await expect(canvas.getByTestId('feed-source-kettlebell-hardstyle')).toBeVisible();
  },
};
