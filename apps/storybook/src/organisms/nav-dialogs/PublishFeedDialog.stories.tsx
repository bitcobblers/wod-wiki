import { useEffect, useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  SEED_SCHEMA,
  type PublishFeedReport,
  type PublishTargetKind,
} from '@bitcobblers/wod-wiki-engine';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  PublishFeedDialog,
  type PublishFeedDialogDeps,
} from '@/components/organisms/feed/PublishFeedDialog';
import type { OutboundFeedStatus } from '@/hooks/useWorkbenchServices';
import { TEST_IDS } from '@/lib/testIds';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type PublishPlanePreset = 'github-zip' | 'self-hosted' | 'cloud' | 'no-public-content';

interface PublishFeedWorkbenchArgs {
  open: boolean;
  plane: PublishPlanePreset;
  dirty: boolean;
  notebookSlug: string;
  supportsFolderExport: boolean;
}

const SAMPLE_REPORT: PublishFeedReport = {
  manifest: {
    schema: SEED_SCHEMA,
    version: 4,
    builtAt: '2026-09-24T15:30:00.000Z',
    chunks: [],
  },
  notebooks: ['notebook/benchmarks', 'notebook/fall-conditioning'],
  totalNotes: 18,
  totalPublicSessions: 7,
  manifestSha256: 'a8f3d21c9b04e71c5f32d10a8c901b4e',
};

function buildMockStatus(plane: PublishPlanePreset, dirty: boolean): OutboundFeedStatus {
  if (plane === 'no-public-content') {
    return {
      mode: 'browser-repo',
      activeTarget: 'github-zip',
      hasPublicContent: false,
      publishedVersion: null,
      builtAt: null,
      dirty: false,
      publicNotebooks: 0,
      publicNotes: 0,
      publicSessions: 0,
      changes: [],
      targets: [
        { kind: 'github-zip', label: 'GitHub Pages (.zip)', available: true, active: true },
        { kind: 'self-hosted', label: 'Self-Hosted Server', available: false },
        { kind: 'cloud', label: 'Cloud (@username)', available: false },
      ],
    };
  }

  const activeTarget: PublishTargetKind = plane;
  return {
    mode: plane === 'cloud' ? 'cloud' : plane === 'self-hosted' ? 'self-hosted' : 'browser-repo',
    activeTarget,
    hasPublicContent: true,
    publishedVersion: dirty ? 3 : 4,
    builtAt: '2026-09-24T15:30:00.000Z',
    lastExportedAt: '2026-09-24T15:30:00.000Z',
    manifestSha256: SAMPLE_REPORT.manifestSha256,
    dirty,
    publicNotebooks: 2,
    publicNotes: 18,
    publicSessions: 7,
    changes: dirty
      ? [
          { notebookId: 'notebook.benchmarks', status: 'modified' },
          { notebookId: 'notebook.fall-conditioning', status: 'added' },
        ]
      : [],
    feedUrl: 'https://gym.example.com/feed/manifest.json',
    subscribeUrl: 'https://wod.wiki/feeds?subscribe=https%3A%2F%2Fgym.example.com%2Ffeed%2Fmanifest.json',
    username: plane === 'cloud' ? 'coach-alex' : undefined,
    targets: [
      {
        kind: 'self-hosted',
        label: 'Self-Hosted Server',
        available: plane === 'self-hosted',
        active: plane === 'self-hosted',
        feedUrl: 'https://gym.example.com/feed/manifest.json',
        subscribeUrl: 'https://wod.wiki/feeds?subscribe=https%3A%2F%2Fgym.example.com%2Ffeed%2Fmanifest.json',
      },
      {
        kind: 'github-zip',
        label: 'GitHub Pages (.zip)',
        available: true,
        active: plane === 'github-zip',
      },
      {
        kind: 'cloud',
        label: 'Cloud (@username)',
        available: plane === 'cloud',
        active: plane === 'cloud',
        origin: 'https://wod.wiki',
      },
    ],
  };
}

function buildMockDeps(
  plane: PublishPlanePreset,
  dirty: boolean,
  supportsFolderExport: boolean,
): PublishFeedDialogDeps {
  return {
    getOutboundFeedStatus: async () => buildMockStatus(plane, dirty),
    publishSelfHostedFeed: async () => ({
      report: SAMPLE_REPORT,
      feedUrl: 'https://gym.example.com/feed/manifest.json',
      subscribeUrl: 'https://wod.wiki/feeds?subscribe=https%3A%2F%2Fgym.example.com%2Ffeed%2Fmanifest.json',
    }),
    exportFeedRepositoryZip: async () => SAMPLE_REPORT,
    exportFeedRepositoryToDirectory: async () => SAMPLE_REPORT,
    supportsDirectoryPicker: () => supportsFolderExport,
    copyText: async () => {},
  };
}

function PublishFeedWorkbenchHarness({
  open: initialOpen,
  plane,
  dirty,
  notebookSlug,
  supportsFolderExport,
}: PublishFeedWorkbenchArgs) {
  const [open, setOpen] = useState(initialOpen);
  const [publishedCount, setPublishedCount] = useState(0);

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  const deps = useMemo(
    () => buildMockDeps(plane, dirty, supportsFolderExport),
    [plane, dirty, supportsFolderExport],
  );

  return (
    <WorkbenchStage
      title="PublishFeedDialog"
      description="Three-plane feed publishing modal covering Self-Hosted Server (/feed/), GitHub Pages (.zip/Folder), and Cloud @username routing."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Open Publish Feed
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'success' : 'default' },
            { label: 'plane', value: plane, tone: 'primary' },
            { label: 'dirty', value: String(dirty), tone: dirty ? 'warning' : 'success' },
            { label: 'published', value: publishedCount },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        Uses injected <code className="font-mono text-foreground">deps</code> so all three hosting planes, incremental artifact summaries, and copyable feed URLs run deterministically without a live server.
      </p>
      <PublishFeedDialog
        key={`${plane}-${String(dirty)}-${notebookSlug}-${String(supportsFolderExport)}`}
        open={open}
        onOpenChange={setOpen}
        notebookSlug={notebookSlug.trim() || undefined}
        deps={deps}
        onPublished={() => setPublishedCount((c) => c + 1)}
      />
    </WorkbenchStage>
  );
}

function PublishFeedMatrixHarness() {
  const [active, setActive] = useState<{ plane: PublishPlanePreset; dirty: boolean } | null>(null);

  const deps = useMemo(
    () => (active ? buildMockDeps(active.plane, active.dirty, true) : undefined),
    [active],
  );

  return (
    <>
      <VariantMatrix
        title="PublishFeedDialog — Three-Plane Hosting Scenarios"
        description="Launch each hosting plane to inspect status badges, incremental artifact previews, and target-specific actions."
        columns={2}
      >
        <MatrixCell label="GitHub Pages (.zip + Folder)" meta="plane='github-zip' · dirty">
          <p className="text-xs text-muted-foreground">
            Browser-only static archive export with pending notebook changes and directory picker enabled.
          </p>
          <Button size="sm" onClick={() => setActive({ plane: 'github-zip', dirty: true })}>
            Launch GitHub Pages
          </Button>
        </MatrixCell>

        <MatrixCell label="Self-Hosted Server (/feed/)" meta="plane='self-hosted' · up to date">
          <p className="text-xs text-muted-foreground">
            Direct server snapshot publishing with copyable feed manifest and subscribe links.
          </p>
          <Button size="sm" variant="secondary" onClick={() => setActive({ plane: 'self-hosted', dirty: false })}>
            Launch Self-Hosted
          </Button>
        </MatrixCell>

        <MatrixCell label="Cloud (@username Routing)" meta="plane='cloud' · dirty">
          <p className="text-xs text-muted-foreground">
            Live account handle validation with generated Cloud feed, notebook, and subscribe URLs.
          </p>
          <Button size="sm" variant="outline" onClick={() => setActive({ plane: 'cloud', dirty: true })}>
            Launch Cloud Plane
          </Button>
        </MatrixCell>

        <MatrixCell label="No Public Notebooks" meta="hasPublicContent={false}">
          <p className="text-xs text-muted-foreground">
            Displays the empty-public-content status badge and disables publish/export triggers.
          </p>
          <Button size="sm" variant="outline" onClick={() => setActive({ plane: 'no-public-content', dirty: false })}>
            Launch Empty State
          </Button>
        </MatrixCell>
      </VariantMatrix>

      {active && deps && (
        <PublishFeedDialog
          key={`${active.plane}-${String(active.dirty)}`}
          open
          onOpenChange={(next) => {
            if (!next) setActive(null);
          }}
          deps={deps}
        />
      )}
    </>
  );
}

const meta: Meta<typeof PublishFeedDialog> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/PublishFeedDialog',
  component: PublishFeedDialog,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<PublishFeedWorkbenchArgs> = {
  args: {
    open: true,
    plane: 'github-zip',
    dirty: true,
    notebookSlug: '',
    supportsFolderExport: true,
  },
  argTypes: {
    open: {
      control: 'boolean',
      description: 'Controls visibility of the Publish Feed sheet',
    },
    plane: {
      control: 'select',
      options: ['github-zip', 'self-hosted', 'cloud', 'no-public-content'],
      description: 'Simulated active hosting plane and public-content availability',
    },
    dirty: {
      control: 'boolean',
      description: 'Toggles between unpublished changes and up-to-date snapshot status',
    },
    notebookSlug: {
      control: 'text',
      description: 'Optional single-notebook slug scope shown in the title and Cloud preview URL',
    },
    supportsFolderExport: {
      control: 'boolean',
      description: 'Simulates File System Access API support for Export to Folder',
    },
  },
  render: (args) => <PublishFeedWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <PublishFeedMatrixHarness />,
};

export const SwitchTabsAndExportZip: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <PublishFeedWorkbenchHarness
      open
      plane="github-zip"
      dirty
      notebookSlug=""
      supportsFolderExport
    />
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const cloudTab = await body.findByTestId(TEST_IDS.PUBLISH_FEED_TAB_CLOUD);
    await userEvent.click(cloudTab);
    const handleInput = await body.findByTestId(TEST_IDS.PUBLISH_FEED_CLOUD_USERNAME_INPUT);
    await userEvent.type(handleInput, 'coach-alex');
    await expect(await body.findByTestId(TEST_IDS.PUBLISH_FEED_CLOUD_URL_PREVIEW)).toBeVisible();

    const zipTab = body.getByTestId(TEST_IDS.PUBLISH_FEED_TAB_GITHUB_ZIP);
    await userEvent.click(zipTab);
    const exportBtn = await body.findByTestId(TEST_IDS.PUBLISH_FEED_ZIP_EXPORT_BTN);
    await userEvent.click(exportBtn);
    await expect(within(canvasElement).getByTestId('workbench-state-bar')).toHaveTextContent(
      'published:1',
    );
  },
};
