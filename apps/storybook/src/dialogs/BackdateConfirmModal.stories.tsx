import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { BackdateConfirmModal } from '@app/components/organisms/journal/BackdateConfirmModal';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface BackdateStoryArgs {
  open: boolean;
  dateKey: string;
  isLoading: boolean;
}

function BackdateHarness({
  open: initialOpen,
  dateKey,
  isLoading,
}: BackdateStoryArgs) {
  const [open, setOpen] = useState(initialOpen);
  const [status, setStatus] = useState<'idle' | 'confirmed' | 'cancelled'>('idle');

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  return (
    <WorkbenchStage
      title="BackdateConfirmModal"
      description="Confirmation modal guarding creation of a backdated journal entry on a past calendar date."
      maxWidth="lg"
      toolbar={
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setStatus('idle');
            setOpen(true);
          }}
        >
          Open Backdate Confirmation
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'primary' : 'default' },
            { label: 'dateKey', value: dateKey },
            { label: 'loading', value: String(isLoading) },
            {
              label: 'status',
              value: <span data-testid="backdate-status">Status: {status}</span>,
              tone: status === 'confirmed' ? 'success' : status === 'cancelled' ? 'warning' : 'default',
            },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        Adjust <code>dateKey</code> or toggle <code>isLoading</code> in Controls to inspect ready vs. submitting modal states.
      </p>
      {open && (
        <BackdateConfirmModal
          dateKey={dateKey}
          isLoading={isLoading}
          onConfirm={async () => {
            setStatus('confirmed');
            setOpen(false);
          }}
          onCancel={() => {
            setStatus('cancelled');
            setOpen(false);
          }}
        />
      )}
    </WorkbenchStage>
  );
}

function MatrixBackdateLauncher({
  label,
  dateKey,
  isLoading,
}: {
  label: string;
  dateKey: string;
  isLoading: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2 w-full">
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <BackdateConfirmModal
          dateKey={dateKey}
          isLoading={isLoading}
          onConfirm={async () => setOpen(false)}
          onCancel={() => setOpen(false)}
        />
      )}
    </div>
  );
}

const meta: Meta<BackdateStoryArgs> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/BackdateConfirmModal',
  component: BackdateHarness,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
  args: {
    open: true,
    dateKey: '2026-10-14',
    isLoading: false,
  },
  argTypes: {
    open: { control: 'boolean', description: 'Whether the confirmation modal is visible' },
    dateKey: { control: 'text', description: 'ISO YYYY-MM-DD date key in the past' },
    isLoading: { control: 'boolean', description: 'Shows submitting progress state on the primary CTA' },
  },
};

export default meta;
type Story = StoryObj<BackdateStoryArgs>;

export const Workbench: Story = {
  render: (args) => <BackdateHarness {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="BackdateConfirmModal States"
      description="Launch idle confirmation vs. in-flight loading state."
      columns={2}
    >
      <MatrixCell label="Idle Confirmation" meta="isLoading={false}" align="stretch">
        <MatrixBackdateLauncher label="Open Idle Modal (2026-10-14)" dateKey="2026-10-14" isLoading={false} />
      </MatrixCell>
      <MatrixCell label="Submitting State" meta="isLoading={true}" align="stretch">
        <MatrixBackdateLauncher label="Open Loading Modal (2026-09-01)" dateKey="2026-09-01" isLoading />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const CancelBackdateTest: Story = {
  tags: ['!dev'],
  args: {
    open: true,
    dateKey: '2026-10-14',
    isLoading: false,
  },
  render: (args) => <BackdateHarness {...args} />,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByText('Backdate Journal Entry')).toBeInTheDocument();
    const cancelBtn = body.getByRole('button', { name: 'Cancel' });
    await userEvent.click(cancelBtn);
    await waitFor(async () => {
      await expect(within(canvasElement).getByTestId('backdate-status')).toHaveTextContent(
        'Status: cancelled',
      );
    });
  },
};
