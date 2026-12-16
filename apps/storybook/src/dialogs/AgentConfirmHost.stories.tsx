import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  AgentConfirmHost,
  requestAgentConfirmation,
} from '@app/agent/AgentConfirmHost';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface AgentConfirmStoryArgs {
  action: string;
  summary: string;
  targetId: string;
  autoTrigger: boolean;
}

function AgentConfirmHarness({
  action,
  summary,
  targetId,
  autoTrigger,
}: AgentConfirmStoryArgs) {
  const [decision, setDecision] = useState<'pending' | 'approved' | 'denied'>('pending');

  const trigger = () => {
    setDecision('pending');
    void requestAgentConfirmation({
      action,
      summary,
      targetId,
    }).then((approved) => {
      setDecision(approved ? 'approved' : 'denied');
    });
  };

  useEffect(() => {
    if (autoTrigger) trigger();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTrigger, action, summary, targetId]);

  return (
    <WorkbenchStage
      title="AgentConfirmHost"
      description="Tier-2 destructive action confirmation gate for browser WebMCP agent tool invocations."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="destructive" onClick={trigger}>
          Trigger Agent Confirmation
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'action', value: action, tone: 'destructive' },
            { label: 'targetId', value: targetId },
            {
              label: 'decision',
              value: <span data-testid="agent-confirm-decision">Decision: {decision}</span>,
              tone: decision === 'approved' ? 'success' : decision === 'denied' ? 'warning' : 'default',
            },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        Edit <code>action</code>, <code>summary</code>, or <code>targetId</code> in Controls to test destructive WebMCP confirmation copy.
      </p>
      <AgentConfirmHost />
    </WorkbenchStage>
  );
}

function MatrixConfirmGallery() {
  const [lastDecision, setLastDecision] = useState<string>('idle');

  const fire = (action: string, summary: string, targetId: string) => {
    setLastDecision(`pending (${action})`);
    void requestAgentConfirmation({ action, summary, targetId }).then((ok) =>
      setLastDecision(`${action}: ${ok ? 'approved' : 'denied'}`),
    );
  };

  return (
    <div className="space-y-4">
      <VariantMatrix
        title="AgentConfirmHost Destructive Scenarios"
        description="Trigger different Tier-2 WebMCP destructive confirmations through the shared AgentConfirmHost."
        columns={2}
      >
        <MatrixCell label="Delete Workout Note" meta="action=delete_note" align="stretch">
          <Button
            size="sm"
            variant="destructive"
            onClick={() =>
              fire(
                'delete_note',
                'Permanently delete note "Hero Murph" and its unreferenced local drafts.',
                'note-hero-murph',
              )
            }
          >
            Trigger Delete Note Gate
          </Button>
        </MatrixCell>
        <MatrixCell label="Purge Notebook" meta="action=delete_notebook" align="stretch">
          <Button
            size="sm"
            variant="destructive"
            onClick={() =>
              fire(
                'delete_notebook',
                'Remove user notebook "Travel WODs" and unlink 14 notes.',
                'notebook/travel-wods',
              )
            }
          >
            Trigger Delete Notebook Gate
          </Button>
        </MatrixCell>
      </VariantMatrix>
      <StateBar items={[{ label: 'lastDecision', value: lastDecision }]} />
      <AgentConfirmHost />
    </div>
  );
}

const meta: Meta<AgentConfirmStoryArgs> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/AgentConfirmHost',
  component: AgentConfirmHarness,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
  args: {
    action: 'delete_note',
    summary: 'Permanently delete note "Hero Murph" and its unreferenced local drafts.',
    targetId: 'note-hero-murph',
    autoTrigger: true,
  },
  argTypes: {
    action: { control: 'text', description: 'WebMCP tool action identifier' },
    summary: { control: 'text', description: 'Human-readable impact statement' },
    targetId: { control: 'text', description: 'Target entity identifier being mutated' },
    autoTrigger: { control: 'boolean', description: 'Automatically dispatch a confirmation prompt on mount' },
  },
};

export default meta;
type Story = StoryObj<AgentConfirmStoryArgs>;

export const Workbench: Story = {
  render: (args) => <AgentConfirmHarness {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => <MatrixConfirmGallery />,
};

export const DenyConfirmationTest: Story = {
  tags: ['!dev'],
  args: {
    action: 'delete_note',
    summary: 'Permanently delete note "Hero Murph" and its unreferenced local drafts.',
    targetId: 'note-hero-murph',
    autoTrigger: true,
  },
  render: (args) => <AgentConfirmHarness {...args} />,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByText(/Hero Murph/i)).toBeInTheDocument();
    const cancelBtn = body.getByRole('button', { name: /Cancel|Deny/i });
    await userEvent.click(cancelBtn);
    await waitFor(async () => {
      await expect(within(canvasElement).getByTestId('agent-confirm-decision')).toHaveTextContent(
        'Decision: denied',
      );
    });
  },
};
