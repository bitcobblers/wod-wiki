import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, userEvent, within } from 'storybook/test';
import type { ProbedFeedManifest } from '@/services/feed/feedCatalog';
import type { FeedSource } from '@/services/feed/feedSources';
import {
  FeedInspectCard,
  FeedIntakeBanner,
} from '@app/views/notebook-gallery/FeedIntakeBanner';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

const SAMPLE_MANIFEST: ProbedFeedManifest = {
  url: 'https://feeds.wod.wiki/sport-crossfit/',
  name: 'CrossFit Benchmarks & Programming',
  description: 'Classic Girls, Hero WODs, and daily functional conditioning rotations with optional offline bundles.',
  repositoryUrl: 'https://github.com/bitcobblers/wod-wiki-sport-crossfit',
  version: 14,
  schema: 2,
  builtAt: '2026-10-28T12:00:00Z',
  notebookCount: 3,
  itemCount: 92,
  indexBytes: 42_800,
  chunkBytes: 512_400,
  hasOfflineChunks: true,
  notebooks: [
    {
      notebookId: 'notebook.crossfit-girls',
      label: 'CrossFit Girls',
      indexPath: 'indexes/crossfit-girls.json',
      version: 14,
      commit: 'abc1234',
      builtAt: '2026-10-28T12:00:00Z',
      sha256: 'deadbeef01',
      bytes: 184_000,
      indexBytes: 12_400,
      chunkBytes: 184_000,
      count: 28,
      overrideCount: 2,
    },
    {
      notebookId: 'notebook.crossfit-heroes',
      label: 'CrossFit Heroes',
      indexPath: 'indexes/crossfit-heroes.json',
      version: 14,
      commit: 'abc1234',
      builtAt: '2026-10-28T12:00:00Z',
      sha256: 'deadbeef02',
      bytes: 210_000,
      indexBytes: 18_200,
      chunkBytes: 210_000,
      count: 34,
      overrideCount: 0,
    },
    {
      notebookId: 'notebook.crossfit-programming',
      label: 'Daily Programming',
      indexPath: 'indexes/crossfit-programming.json',
      version: 14,
      commit: 'abc1234',
      builtAt: '2026-10-28T12:00:00Z',
      sha256: 'deadbeef03',
      bytes: 118_400,
      indexBytes: 12_200,
      chunkBytes: 118_400,
      count: 30,
      overrideCount: 1,
    },
  ],
  manifest: {
    name: 'CrossFit Benchmarks & Programming',
    description: 'Classic Girls, Hero WODs, and daily functional conditioning rotations with optional offline bundles.',
    repositoryUrl: 'https://github.com/bitcobblers/wod-wiki-sport-crossfit',
    schema: 2,
    version: 14,
    builtAt: '2026-10-28T12:00:00Z',
    indexBytes: 42_800,
    chunkBytes: 512_400,
    chunks: [
      { id: 'notebook.crossfit-girls', path: 'chunks/crossfit-girls.jsonl', sha256: 'deadbeef01', bytes: 184_000, count: 28 },
      { id: 'notebook.crossfit-heroes', path: 'chunks/crossfit-heroes.jsonl', sha256: 'deadbeef02', bytes: 210_000, count: 34 },
      { id: 'notebook.crossfit-programming', path: 'chunks/crossfit-programming.jsonl', sha256: 'deadbeef03', bytes: 118_400, count: 30 },
    ],
  },
};

const REGISTERED_FEED: FeedSource = {
  id: 'sport-crossfit',
  label: 'CrossFit Benchmarks & Programming',
  url: 'https://feeds.wod.wiki/sport-crossfit/',
  repositoryUrl: 'https://github.com/bitcobblers/wod-wiki-sport-crossfit',
  description: 'Published benchmark notebooks maintained by the community.',
  tier: 'community',
};

type IntakeMode = 'inspect-custom' | 'inspect-registered' | 'unregistered-banner' | 'probe-error';

interface FeedIntakeBannerWorkbenchArgs {
  mode: IntakeMode;
  initialLabel: string;
  initialNotebookSlug: 'all' | 'crossfit-girls' | 'crossfit-heroes';
  showPreviewLink: boolean;
  showUrlInputWhenInvalid: boolean;
  cancelLabel: string;
}

function FeedIntakeWorkbench({
  mode,
  initialLabel,
  initialNotebookSlug,
  showPreviewLink,
  showUrlInputWhenInvalid,
  cancelLabel,
}: FeedIntakeBannerWorkbenchArgs) {
  const [status, setStatus] = useState<'idle' | 'subscribed' | 'dismissed'>('idle');
  const [lastFeedId, setLastFeedId] = useState<string>('—');

  const failingDeps = useMemo(
    () => ({
      probeFeedManifest: async () => {
        throw new Error('HTTP 404 loading manifest.json.');
      },
      subscribeFeed: async () => 'imported' as const,
      readFeedCatalogManifest: async () => undefined,
    }),
    [],
  );

  const mockSubscribeDeps = useMemo(
    () => ({
      probeFeedManifest: async () => SAMPLE_MANIFEST,
      subscribeFeed: async () => 'imported' as const,
      readFeedCatalogManifest: async () => SAMPLE_MANIFEST.manifest,
    }),
    [],
  );

  const slugParam = initialNotebookSlug === 'all' ? null : initialNotebookSlug;

  return (
    <WorkbenchStage
      title="FeedIntakeBanner & FeedInspectCard"
      description="Inspects published feed manifests, lets athletes cherry-pick notebooks and offline download policy, or recovers from unregistered feed slugs."
      footer={
        <StateBar
          items={[
            { label: 'mode', value: mode, tone: 'primary' },
            {
              label: 'status',
              value: status,
              tone: status === 'subscribed' ? 'success' : status === 'dismissed' ? 'warning' : 'default',
            },
            { label: 'lastFeedId', value: lastFeedId },
          ]}
        />
      }
    >
      {mode === 'unregistered-banner' ? (
        <FeedIntakeBanner
          feedParam={initialLabel || 'garage-barbell-club'}
          initialNotebookSlug={slugParam}
          showUrlInputWhenInvalid={showUrlInputWhenInvalid}
          onDismiss={() => setStatus('dismissed')}
          onSubscribed={(feedId) => {
            setLastFeedId(feedId);
            setStatus('subscribed');
          }}
        />
      ) : mode === 'probe-error' ? (
        <FeedInspectCard
          key="probe-error"
          url="https://offline.example.test/workouts/"
          cancelLabel={cancelLabel}
          deps={failingDeps}
          onCancel={() => setStatus('dismissed')}
          onSubscribed={(feedId) => {
            setLastFeedId(feedId);
            setStatus('subscribed');
          }}
        />
      ) : (
        <FeedInspectCard
          key={`${mode}-${initialNotebookSlug}`}
          registeredFeed={mode === 'inspect-registered' ? REGISTERED_FEED : null}
          preProbed={SAMPLE_MANIFEST}
          initialLabel={mode === 'inspect-custom' ? initialLabel : undefined}
          initialNotebookSlug={slugParam}
          previewHref={showPreviewLink ? '/feed?source=https%3A%2F%2Ffeeds.wod.wiki%2Fsport-crossfit%2F' : undefined}
          cancelLabel={cancelLabel}
          deps={mockSubscribeDeps}
          onCancel={() => setStatus('dismissed')}
          onSubscribed={(feedId) => {
            setLastFeedId(feedId);
            setStatus('subscribed');
          }}
        />
      )}
    </WorkbenchStage>
  );
}

const meta: Meta<typeof FeedIntakeBanner> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/FeedIntakeBanner',
  component: FeedIntakeBanner,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <MemoryRouter initialEntries={['/feeds']}>
        <Story />
      </MemoryRouter>
    ),
  ],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<FeedIntakeBannerWorkbenchArgs> = {
  args: {
    mode: 'inspect-custom',
    initialLabel: 'CrossFit Benchmarks & Programming',
    initialNotebookSlug: 'all',
    showPreviewLink: true,
    showUrlInputWhenInvalid: true,
    cancelLabel: 'Decline',
  },
  argTypes: {
    mode: {
      control: 'select',
      options: ['inspect-custom', 'inspect-registered', 'unregistered-banner', 'probe-error'],
      description: 'Switches between FeedInspectCard states and the unregistered FeedIntakeBanner fallback',
    },
    initialLabel: { control: 'text', description: 'Display name or unregistered feed slug' },
    initialNotebookSlug: {
      control: 'inline-radio',
      options: ['all', 'crossfit-girls', 'crossfit-heroes'],
      description: 'Pre-selects all notebooks or a single requested notebook slug',
    },
    showPreviewLink: { control: 'boolean' },
    showUrlInputWhenInvalid: { control: 'boolean' },
    cancelLabel: { control: 'text' },
  },
  render: (args) => <FeedIntakeWorkbench {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const offlineCheckbox = canvas.getByRole('checkbox', { name: /Download for offline/i });
    await expect(offlineCheckbox).not.toBeChecked();
    await userEvent.click(offlineCheckbox);
    await expect(offlineCheckbox).toBeChecked();
    await expect(canvas.getByRole('button', { name: /Subscribe & Download/i })).toBeVisible();
  },
};

const NOOP_DEPS = {
  probeFeedManifest: async () => SAMPLE_MANIFEST,
  subscribeFeed: async () => 'imported' as const,
  readFeedCatalogManifest: async () => SAMPLE_MANIFEST.manifest,
};

const ERROR_DEPS = {
  probeFeedManifest: async () => {
    throw new TypeError('Failed to fetch');
  },
  subscribeFeed: async () => 'imported' as const,
  readFeedCatalogManifest: async () => undefined,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="FeedIntakeBanner & FeedInspectCard States"
      description="Covers probed manifest inspection, single-notebook deep links, probe failure alerts, and unregistered feed URL intake."
      columns={2}
    >
      <MatrixCell label="FeedInspectCard — Ready to Subscribe" meta="3 notebooks · 512 KB offline" align="stretch">
        <FeedInspectCard
          preProbed={SAMPLE_MANIFEST}
          previewHref="/feeds/sport-crossfit"
          testId="matrix-inspect-ready"
          subscribeButtonTestId="matrix-subscribe-ready"
          deps={NOOP_DEPS}
          onCancel={() => {}}
          onSubscribed={() => {}}
        />
      </MatrixCell>

      <MatrixCell label="FeedInspectCard — Single Notebook Pre-selected" meta="initialNotebookSlug=crossfit-girls" align="stretch">
        <FeedInspectCard
          registeredFeed={REGISTERED_FEED}
          preProbed={SAMPLE_MANIFEST}
          initialNotebookSlug="crossfit-girls"
          testId="matrix-inspect-partial"
          subscribeButtonTestId="matrix-subscribe-partial"
          deps={NOOP_DEPS}
          onCancel={() => {}}
          onSubscribed={() => {}}
        />
      </MatrixCell>

      <MatrixCell label="FeedInspectCard — Probe Failed" meta="role=alert" align="stretch">
        <FeedInspectCard
          url="https://unreachable.example.test/feed/"
          testId="matrix-inspect-error"
          deps={ERROR_DEPS}
          onCancel={() => {}}
          onSubscribed={() => {}}
        />
      </MatrixCell>

      <MatrixCell label="FeedIntakeBanner — Unregistered Feed Slug" meta="showUrlInputWhenInvalid=true" align="stretch">
        <FeedIntakeBanner
          feedParam="garage-barbell-club"
          showUrlInputWhenInvalid
          onDismiss={() => {}}
          onSubscribed={() => {}}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};
