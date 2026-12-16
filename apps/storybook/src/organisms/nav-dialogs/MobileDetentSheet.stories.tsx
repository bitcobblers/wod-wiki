import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Badge, Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { MobileDetentSheet } from '@app/components/organisms/MobileDetentSheet';
import { TEST_IDS } from '@/lib/testIds';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface MobileDetentSheetWorkbenchArgs {
  open: boolean;
  initialDetent: 'compact' | 'expanded';
  ariaLabel: string;
  heading: string;
  showFooter: boolean;
}

function SheetHeader({
  heading,
  badge,
  onClose,
}: {
  heading: string;
  badge: string;
  onClose: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
      <div className="min-w-0 space-y-0.5">
        <h2 className="truncate text-sm font-semibold text-foreground">{heading}</h2>
        <p className="text-xs text-muted-foreground">Tap the top drag pill to toggle 65dvh / 92dvh</p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Badge variant="secondary">{badge}</Badge>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}

function SheetBody() {
  return (
    <div className="space-y-3 p-4 text-sm text-foreground">
      <p className="text-xs leading-relaxed text-muted-foreground">
        Full-width mobile bottom sheet with compact (65dvh) and expanded (92dvh) snap detents, backdrop dimming, focus restoration, and Escape dismissal.
      </p>
      <div className="rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs text-foreground">
        <div>5 Rounds</div>
        <div className="pl-3">15 Kettlebell Swings 24 kg</div>
        <div className="pl-3">12 Push-ups</div>
        <div className="pl-3">9 Box Jumps 24 in</div>
      </div>
      <ul className="space-y-1.5 text-xs text-muted-foreground">
        <li className="rounded-md border border-border/60 bg-background px-3 py-2">
          Last completed: 14:22 · 180 total reps
        </li>
        <li className="rounded-md border border-border/60 bg-background px-3 py-2">
          Linked equipment: Kettlebell, Plyo Box
        </li>
      </ul>
    </div>
  );
}

function MobileDetentSheetWorkbenchHarness({
  open: initialOpen,
  initialDetent,
  ariaLabel,
  heading,
  showFooter,
}: MobileDetentSheetWorkbenchArgs) {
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
      title="MobileDetentSheet"
      description="Tactile full-width bottom sheet with compact and expanded snap detents."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Open Sheet
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'success' : 'default' },
            { label: 'initialDetent', value: initialDetent, tone: 'primary' },
            { label: 'footer', value: showFooter ? 'shown' : 'hidden' },
            { label: 'closed', value: closeCount },
          ]}
        />
      }
    >
      <div className="space-y-2 text-xs text-muted-foreground">
        <p>
          The sheet mounts in a fixed viewport overlay when <code className="font-mono text-foreground">open</code> is true. Tap the top handle pill or press Enter/Space on the handle to switch between compact and expanded detents.
        </p>
      </div>
      <MobileDetentSheet
        open={open}
        onClose={handleClose}
        ariaLabel={ariaLabel}
        testId="mobile-detent-sheet-workbench"
        backdropTestId="mobile-detent-sheet-backdrop"
        initialDetent={initialDetent}
        header={<SheetHeader heading={heading} badge={initialDetent} onClose={handleClose} />}
        footer={
          showFooter ? (
            <div className="flex items-center justify-end gap-2 px-4 py-3">
              <Button size="sm" variant="outline" onClick={handleClose}>
                Dismiss
              </Button>
              <Button size="sm" onClick={handleClose}>
                Start Workout
              </Button>
            </div>
          ) : undefined
        }
      >
        <SheetBody />
      </MobileDetentSheet>
    </WorkbenchStage>
  );
}

type MatrixPreset = 'compact-footer' | 'expanded-footer' | 'compact-minimal' | null;

function MobileDetentSheetMatrixHarness() {
  const [activePreset, setActivePreset] = useState<MatrixPreset>(null);

  return (
    <>
      <VariantMatrix
        title="MobileDetentSheet — Detent & Chrome Configurations"
        description="Launch each mobile bottom-sheet configuration individually so only one modal dialog owns focus at a time."
        columns={3}
      >
        <MatrixCell label="Compact Peek + Footer" meta="initialDetent='compact'">
          <p className="text-xs text-muted-foreground">
            Opens at 65dvh with a sticky thumb-zone action bar for primary workout actions.
          </p>
          <Button size="sm" onClick={() => setActivePreset('compact-footer')}>
            Launch Compact Sheet
          </Button>
        </MatrixCell>

        <MatrixCell label="Expanded Sheet + Footer" meta="initialDetent='expanded'">
          <p className="text-xs text-muted-foreground">
            Opens at 92dvh for dense note previews, long session split lists, or reference editors.
          </p>
          <Button size="sm" variant="secondary" onClick={() => setActivePreset('expanded-footer')}>
            Launch Expanded Sheet
          </Button>
        </MatrixCell>

        <MatrixCell label="Compact Without Footer" meta="footer={undefined}">
          <p className="text-xs text-muted-foreground">
            Read-only peek surface omitting the bottom thumb-zone action bar.
          </p>
          <Button size="sm" variant="outline" onClick={() => setActivePreset('compact-minimal')}>
            Launch Minimal Sheet
          </Button>
        </MatrixCell>
      </VariantMatrix>

      <MobileDetentSheet
        open={activePreset !== null}
        onClose={() => setActivePreset(null)}
        ariaLabel="Matrix preview sheet"
        initialDetent={activePreset === 'expanded-footer' ? 'expanded' : 'compact'}
        header={
          <SheetHeader
            heading={
              activePreset === 'expanded-footer'
                ? 'Expanded Session Sheet'
                : activePreset === 'compact-minimal'
                  ? 'Minimal Effort Peek'
                  : 'Compact Workout Sheet'
            }
            badge={activePreset === 'expanded-footer' ? '92dvh' : '65dvh'}
            onClose={() => setActivePreset(null)}
          />
        }
        footer={
          activePreset !== 'compact-minimal' ? (
            <div className="flex items-center justify-end gap-2 px-4 py-3">
              <Button size="sm" variant="outline" onClick={() => setActivePreset(null)}>
                Close
              </Button>
              <Button size="sm" onClick={() => setActivePreset(null)}>
                Confirm
              </Button>
            </div>
          ) : undefined
        }
      >
        <SheetBody />
      </MobileDetentSheet>
    </>
  );
}

const meta: Meta<typeof MobileDetentSheet> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/MobileDetentSheet',
  component: MobileDetentSheet,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<MobileDetentSheetWorkbenchArgs> = {
  args: {
    open: true,
    initialDetent: 'compact',
    ariaLabel: 'Workout Peek Sheet',
    heading: 'Morning Functional Triplet',
    showFooter: true,
  },
  argTypes: {
    open: {
      control: 'boolean',
      description: 'Controls visibility of the bottom sheet',
    },
    initialDetent: {
      control: 'inline-radio',
      options: ['compact', 'expanded'],
      description: 'Initial snap height (65dvh compact vs 92dvh expanded)',
    },
    ariaLabel: {
      control: 'text',
      description: 'Accessible dialog label announced to screen readers',
    },
    heading: {
      control: 'text',
      description: 'Header title rendered inside the sheet chrome',
    },
    showFooter: {
      control: 'boolean',
      description: 'Includes the sticky thumb-zone footer bar',
    },
  },
  render: (args) => <MobileDetentSheetWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <MobileDetentSheetMatrixHarness />,
};

export const DetentToggleAndDismiss: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <MobileDetentSheetWorkbenchHarness
      open
      initialDetent="compact"
      ariaLabel="Workout Peek Sheet"
      heading="Morning Functional Triplet"
      showFooter
    />
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const sheet = await body.findByTestId('mobile-detent-sheet-workbench');
    await expect(sheet).toHaveAttribute('data-detent', 'compact');

    const handle = within(sheet).getByTestId(TEST_IDS.MOBILE_PEEK_HANDLE);
    await userEvent.click(handle);
    await expect(sheet).toHaveAttribute('data-detent', 'expanded');

    const backdrop = body.getByTestId('mobile-detent-sheet-backdrop');
    await userEvent.click(backdrop);
    await expect(body.queryByTestId('mobile-detent-sheet-workbench')).toBeNull();
  },
};
