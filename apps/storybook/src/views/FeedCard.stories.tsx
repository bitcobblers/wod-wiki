/**
 * 3. Organisms / Navigation, Streams & Dialogs / FeedCard
 *
 * Community & built-in Feed subscription cards with deterministic monogram
 * covers and interactive notebook subscription chips.
 */
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, fn, within } from 'storybook/test';
import { FeedCard } from '@app/views/notebook-gallery/FeedCard';
import { SAMPLE_FEEDS } from './entryFixtures';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface FeedCardStoryArgs {
  feedIndex: number;
  installed: boolean;
  onImport: () => void;
  onToggleNotebookSubscription: () => void;
}

function FeedCardWorkbenchHarness({
  feedIndex,
  installed,
  onImport,
  onToggleNotebookSubscription,
}: FeedCardStoryArgs) {
  const baseFeed = SAMPLE_FEEDS[feedIndex] ?? SAMPLE_FEEDS[0];
  const [importedCount, setImportedCount] = useState(0);
  const feed = { ...baseFeed, installed };

  return (
    <WorkbenchStage
      title="FeedCard"
      description="Feed repository subscription card displaying deterministic artwork, metadata, and notebook toggle chips."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'slug', value: feed.slug, tone: 'primary' },
            { label: 'installed', value: String(feed.installed), tone: feed.installed ? 'success' : 'default' },
            { label: 'notebooks', value: feed.notebooks.length },
            { label: 'imports', value: importedCount },
          ]}
        />
      }
    >
      <div className="max-w-sm">
        <FeedCard
          feed={feed}
          testId={`feed-card-${feed.slug}`}
          onImport={() => {
            setImportedCount((c) => c + 1);
            onImport();
          }}
          onToggleNotebookSubscription={onToggleNotebookSubscription}
        />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<FeedCardStoryArgs> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/FeedCard',
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <MemoryRouter initialEntries={['/feeds']}>
        <Story />
      </MemoryRouter>
    ),
  ],
  args: {
    feedIndex: 0,
    installed: true,
    onImport: fn(),
    onToggleNotebookSubscription: fn(),
  },
  argTypes: {
    feedIndex: {
      control: 'select',
      options: SAMPLE_FEEDS.map((_, idx) => idx),
      mapping: Object.fromEntries(SAMPLE_FEEDS.map((_, idx) => [idx, idx])),
      description: 'Sample feed index from entryFixtures',
    },
    installed: {
      control: 'boolean',
      description: 'Toggle between subscribed/installed state and unsubscribed import prompt',
    },
  },
};

export default meta;
type Story = StoryObj<FeedCardStoryArgs>;

export const Workbench: Story = {
  render: (args) => <FeedCardWorkbenchHarness {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="Community & Built-In Feed Cards"
      description="Installed vs. uninstalled feeds with notebook subscription chips."
      columns={3}
      data-testid="feed-cards-gallery"
    >
      {SAMPLE_FEEDS.map((feed) => (
        <MatrixCell
          key={feed.slug}
          label={feed.label}
          meta={feed.installed ? 'installed' : 'available'}
          align="stretch"
        >
          <FeedCard
            feed={feed}
            testId={`feed-card-${feed.slug}`}
            onImport={() => {}}
            onToggleNotebookSubscription={() => {}}
          />
        </MatrixCell>
      ))}
    </VariantMatrix>
  ),
};

export const FeedCardsVisibilityTest: Story = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: Matrix.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('feed-card-sport-crossfit')).toBeVisible();
    await expect(canvas.getByTestId('feed-card-sport-hyrox')).toBeVisible();
  },
};
