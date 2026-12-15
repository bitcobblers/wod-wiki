import { useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Badge, Button } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  FocusedDialog,
  FocusedDialogHeaderCenterContext,
} from '@/components/molecules/FocusedDialog';
import { TEST_IDS } from '@/lib/testIds';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface FocusedDialogWorkbenchArgs {
  open: boolean;
  title: string;
  variant: 'default' | 'minimal';
  floatingClose: boolean;
  closeLabel: string;
  showCenterTelemetry: boolean;
  showHeaderAction: boolean;
}

function HeaderCenterTelemetry() {
  const slot = useContext(FocusedDialogHeaderCenterContext);
  if (!slot) return null;
  return createPortal(
    <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 font-mono text-xs tabular-nums text-foreground">
      <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
      <span>LIVE 08:42</span>
      <span className="text-muted-foreground">· Round 3/5</span>
    </div>,
    slot,
  );
}

function FocusedDialogBody({
  showCenterTelemetry,
  onClose,
}: {
  showCenterTelemetry: boolean;
  onClose: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 bg-background p-8 text-center">
      {showCenterTelemetry && <HeaderCenterTelemetry />}
      <div className="space-y-2 max-w-md">
        <Badge variant="secondary">Full-Viewport Focus Shell</Badge>
        <p className="font-mono text-5xl font-bold tracking-tight tabular-nums text-foreground">
          08:42
        </p>
        <p className="text-sm text-muted-foreground">
          15 Kettlebell Swings 24 kg · 12 Push-ups · 9 Box Jumps
        </p>
      </div>
      <div className="flex items-center gap-3">
        <Button variant="outline" onClick={onClose}>
          Exit Focus Mode
        </Button>
      </div>
    </div>
  );
}

function FocusedDialogWorkbenchHarness({
  open: initialOpen,
  title,
  variant,
  floatingClose,
  closeLabel,
  showCenterTelemetry,
  showHeaderAction,
}: FocusedDialogWorkbenchArgs) {
  const [open, setOpen] = useState(initialOpen);
  const [closeCount, setCloseCount] = useState(0);

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  const handleClose = () => {
    setOpen(false);
    setCloseCount((c) => c + 1);
  };

  return (
    <WorkbenchStage
      title="FocusedDialog"
      description="Full-viewport distraction-free focus shell used by fullscreen workout timers and immersive views."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Open FocusedDialog
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'success' : 'default' },
            { label: 'variant', value: variant, tone: 'primary' },
            { label: 'floatingClose', value: String(floatingClose) },
            { label: 'closed', value: closeCount },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        Mounts full-screen (<code className="font-mono text-foreground">fixed inset-0 z-[100]</code>) with <code className="font-mono text-foreground">dismissible=false</code> so accidental backdrop taps never abort an active workout session.
      </p>
      {open && (
        <FocusedDialog
          title={title || undefined}
          ariaLabel={title || 'Focused Workout Shell'}
          variant={variant}
          floatingClose={floatingClose}
          closeLabel={closeLabel.trim() || undefined}
          actions={
            showHeaderAction ? (
              <Button size="sm" variant="outline">
                Audio On
              </Button>
            ) : undefined
          }
          onClose={handleClose}
        >
          <FocusedDialogBody
            showCenterTelemetry={showCenterTelemetry}
            onClose={handleClose}
          />
        </FocusedDialog>
      )}
    </WorkbenchStage>
  );
}

type MatrixVariant = 'default-header' | 'minimal-header' | 'floating-close' | null;

function FocusedDialogMatrixHarness() {
  const [active, setActive] = useState<MatrixVariant>(null);

  return (
    <>
      <VariantMatrix
        title="FocusedDialog — Shell Header & Chrome Modes"
        description="Launch each full-viewport shell variant to verify header bar hierarchy, portal center telemetry, and floating close controls."
        columns={3}
      >
        <MatrixCell label="Default Header + Center Portal" meta="variant='default'">
          <p className="text-xs text-muted-foreground">
            Standard bordered top bar with title, centered portal telemetry slot, and close button.
          </p>
          <Button size="sm" onClick={() => setActive('default-header')}>
            Launch Default Shell
          </Button>
        </MatrixCell>

        <MatrixCell label="Minimal Header + Text Close" meta="variant='minimal'">
          <p className="text-xs text-muted-foreground">
            Quiet uppercase compact title bar with an explicit &ldquo;Done&rdquo; text close label.
          </p>
          <Button size="sm" variant="secondary" onClick={() => setActive('minimal-header')}>
            Launch Minimal Shell
          </Button>
        </MatrixCell>

        <MatrixCell label="Floating Close (No Header Bar)" meta="floatingClose={true}">
          <p className="text-xs text-muted-foreground">
            Hides the top bar and floats the 44px touch-safe close control in the top-right corner.
          </p>
          <Button size="sm" variant="outline" onClick={() => setActive('floating-close')}>
            Launch Floating Shell
          </Button>
        </MatrixCell>
      </VariantMatrix>

      {active && (
        <FocusedDialog
          title={
            active === 'minimal-header'
              ? 'AMRAP 20:00 — CINDY'
              : active === 'floating-close'
                ? 'Fullscreen Timer'
                : 'Morning Functional Triplet'
          }
          variant={active === 'minimal-header' ? 'minimal' : 'default'}
          floatingClose={active === 'floating-close'}
          closeLabel={active === 'minimal-header' ? 'Done' : undefined}
          onClose={() => setActive(null)}
        >
          <FocusedDialogBody
            showCenterTelemetry={active === 'default-header'}
            onClose={() => setActive(null)}
          />
        </FocusedDialog>
      )}
    </>
  );
}

const meta: Meta<typeof FocusedDialog> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/FocusedDialog',
  component: FocusedDialog,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<FocusedDialogWorkbenchArgs> = {
  args: {
    open: true,
    title: 'Morning Functional Triplet',
    variant: 'default',
    floatingClose: false,
    closeLabel: '',
    showCenterTelemetry: true,
    showHeaderAction: true,
  },
  argTypes: {
    open: {
      control: 'boolean',
      description: 'Toggles the full-viewport FocusedDialog mount',
    },
    title: {
      control: 'text',
      description: 'Header bar title (sr-only when floatingClose is true)',
    },
    variant: {
      control: 'inline-radio',
      options: ['default', 'minimal'],
      description: 'Visual density of the top header strip',
    },
    floatingClose: {
      control: 'boolean',
      description: 'Replaces the header bar with a top-right floating close action',
    },
    closeLabel: {
      control: 'text',
      description: 'Optional text label replacing the X icon on the close button',
    },
    showCenterTelemetry: {
      control: 'boolean',
      description: 'Portals live telemetry into FocusedDialogHeaderCenterContext',
    },
    showHeaderAction: {
      control: 'boolean',
      description: 'Renders an auxiliary right-side header action beside Close',
    },
  },
  render: (args) => <FocusedDialogWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <FocusedDialogMatrixHarness />,
};

export const CloseButtonInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <FocusedDialogWorkbenchHarness
      open
      title="Morning Functional Triplet"
      variant="default"
      floatingClose={false}
      closeLabel=""
      showCenterTelemetry
      showHeaderAction={false}
    />
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const closeBtn = await body.findByTestId(TEST_IDS.FOCUSED_DIALOG_CLOSE);
    await expect(closeBtn).toBeVisible();
    await userEvent.click(closeBtn);
    await expect(within(canvasElement).getByTestId('workbench-state-bar')).toHaveTextContent(
      'closed:1',
    );
  },
};
