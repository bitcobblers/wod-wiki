import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { BootRecovery } from '@app/BootRecovery';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface BootRecoveryWorkbenchArgs {
  errorMessage: string;
  asErrorInstance: boolean;
  showStateBar: boolean;
}

const meta: Meta = {
  title: '5. Pages/BootRecovery',
  component: BootRecovery,
  tags: ['autodocs'],
  parameters: {
    domainState: 'empty',
    layout: 'fullscreen',
  },
};

export default meta;

function BootRecoveryWorkbenchHost({
  errorMessage,
  asErrorInstance,
  showStateBar,
}: BootRecoveryWorkbenchArgs) {
  const [retries, setRetries] = useState(0);
  const errorValue = asErrorInstance ? new Error(errorMessage) : errorMessage;

  return (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="BootRecovery"
        description="Local database or API bootstrap failure recovery screen."
        maxWidth="lg"
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'errorKind', value: asErrorInstance ? 'Error' : 'string' },
                { label: 'retryClicks', value: retries, tone: retries > 0 ? 'primary' : 'default' },
              ]}
            />
          ) : undefined
        }
      >
        <div className="min-h-[420px]">
          <BootRecovery error={errorValue} onRetry={() => setRetries((c) => c + 1)} />
        </div>
      </WorkbenchStage>
    </div>
  );
}

export const Workbench: StoryObj<BootRecoveryWorkbenchArgs> = {
  args: {
    errorMessage: 'IndexedDB blocked: another tab holds an older schema version (v7).',
    asErrorInstance: true,
    showStateBar: true,
  },
  argTypes: {
    errorMessage: {
      control: 'text',
      description: 'Diagnostic error text surfaced in the boot alert',
    },
    asErrorInstance: {
      control: 'boolean',
      description: 'Pass an Error object instead of a plain string',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show retry counter and error kind in the footer StateBar',
    },
  },
  render: (args) => <BootRecoveryWorkbenchHost {...args} />,
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'empty',
  },
  render: () => (
    <VariantMatrix
      title="BootRecovery — Failure Scenarios"
      description="Compare storage migration block against quota/permission failure copy."
      columns={2}
    >
      <MatrixCell label="Version Lock Error" meta="Error instance" align="stretch">
        <div className="max-h-[380px] overflow-auto rounded-md border border-border bg-background">
          <BootRecovery
            error={new Error('IndexedDB upgrade blocked by another open browser tab.')}
            onRetry={() => {}}
          />
        </div>
      </MatrixCell>
      <MatrixCell label="Quota / Private Mode" meta="String error" align="stretch">
        <div className="max-h-[380px] overflow-auto rounded-md border border-border bg-background">
          <BootRecovery
            error="QuotaExceededError: Browser storage quota exceeded in private window."
            onRetry={() => {}}
          />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

const handleRetrySpy = fn();

export const RetryCallbackInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'empty',
    layout: 'fullscreen',
  },
  render: () => (
    <BootRecovery
      error={new Error('Migration v7 -> v8 interrupted')}
      onRetry={handleRetrySpy}
    />
  ),
  play: async ({ canvasElement }) => {
    handleRetrySpy.mockClear();
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('boot-recovery-error')).toHaveTextContent(
      'Migration v7 -> v8 interrupted',
    );
    await userEvent.click(canvas.getByTestId('boot-recovery-retry'));
    await expect(handleRetrySpy).toHaveBeenCalledTimes(1);
  },
};
