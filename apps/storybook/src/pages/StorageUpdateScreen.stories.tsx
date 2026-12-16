import { useEffect } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { StorageUpdateScreen } from '@app/StorageUpdateScreen';
import {
  beginStorageUpgrade,
  markStorageChecking,
  markStorageIdle,
  markStorageUpdating,
} from '@/services/storage/storageUpdate';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface StorageUpdateScreenWorkbenchArgs {
  phase: 'checking' | 'updating';
  fromVersion: number;
  toVersion: number;
  message: string;
}

function StorageUpdateHost({
  phase,
  fromVersion,
  toVersion,
  message,
}: StorageUpdateScreenWorkbenchArgs) {
  useEffect(() => {
    if (phase === 'updating') {
      markStorageUpdating(message, fromVersion, toVersion);
    } else {
      markStorageChecking(message);
    }
    return () => {
      markStorageIdle(toVersion);
    };
  }, [phase, fromVersion, toVersion, message]);

  return (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="StorageUpdateScreen"
        description="Blocking local-first schema check / migration status screen backed by storageUpdate external store."
        maxWidth="lg"
        padding="none"
        footer={
          <StateBar
            items={[
              { label: 'phase', value: phase, tone: phase === 'updating' ? 'warning' : 'primary' },
              { label: 'schema', value: `v${fromVersion} -> v${toVersion}` },
            ]}
          />
        }
      >
        <div className="min-h-[360px]">
          <StorageUpdateScreen />
        </div>
      </WorkbenchStage>
    </div>
  );
}

const meta: Meta<StorageUpdateScreenWorkbenchArgs> = {
  title: '5. Pages/StorageUpdateScreen',
  component: StorageUpdateScreen,
  tags: ['autodocs'],
  parameters: {
    domainState: 'empty',
    layout: 'fullscreen',
  },
};

export default meta;

export const Workbench: StoryObj<StorageUpdateScreenWorkbenchArgs> = {
  args: {
    phase: 'updating',
    fromVersion: 7,
    toVersion: 8,
    message: 'Migrating notes and workout sessions to unified local schema…',
  },
  argTypes: {
    phase: {
      control: 'inline-radio',
      options: ['checking', 'updating'],
      description: 'Lifecycle phase emitted by the storageUpdate store',
    },
    fromVersion: {
      control: { type: 'number', min: 1, max: 20 },
      description: 'Previous local schema version',
    },
    toVersion: {
      control: { type: 'number', min: 1, max: 20 },
      description: 'Target schema version',
    },
    message: {
      control: 'text',
      description: 'Human-readable migration progress message',
    },
  },
  render: (args) => <StorageUpdateHost {...args} />,
};

function MatrixUpgradePreview() {
  useEffect(() => {
    beginStorageUpgrade(7, 8);
    return () => {
      markStorageIdle(8);
    };
  }, []);

  return (
    <VariantMatrix
      title="StorageUpdateScreen — Responsive Framing"
      description="Schema migration status screen framed at desktop and compact phone widths."
      columns={2}
    >
      <MatrixCell label="Desktop Stage" meta="phase='updating' · v7 → v8" align="stretch">
        <div className="max-h-[300px] overflow-hidden rounded-md border border-border bg-background">
          <StorageUpdateScreen />
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone Stage" meta="375px · aria-live='polite'" align="stretch">
        <div className="mx-auto max-h-[300px] w-[375px] max-w-full overflow-hidden rounded-md border border-border bg-background">
          <StorageUpdateScreen />
        </div>
      </MatrixCell>
    </VariantMatrix>
  );
}

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'empty',
  },
  render: () => <MatrixUpgradePreview />,
};

function SchemaUpgradeTestHost() {
  useEffect(() => {
    beginStorageUpgrade(7, 8);
    return () => {
      markStorageIdle(8);
    };
  }, []);
  return <StorageUpdateScreen />;
}

export const AnnouncesSchemaUpgrade: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'empty',
    layout: 'fullscreen',
  },
  render: () => <SchemaUpgradeTestHost />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.findByText('Updating local database…')).resolves.toBeVisible();
    await expect(canvas.getByText('Schema v7 → v8')).toBeVisible();
  },
};
