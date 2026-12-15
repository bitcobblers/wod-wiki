import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
  dismissToast,
  notifyToast,
} from '@bitcobblers/wod-wiki-ui/primitives';

interface OverlaysWorkbenchArgs {
  dialogTitle: string;
  dialogDescription: string;
  toastTitle: string;
  toastVariant: 'default' | 'success' | 'destructive';
  dismissible: boolean;
}

const meta: Meta<typeof Dialog> = {
  title: '1. Atoms/Overlays',
  component: Dialog,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<OverlaysWorkbenchArgs> = {
  args: {
    dialogTitle: 'Schedule Workout',
    dialogDescription: 'Assign this workout note to a journal date.',
    toastTitle: 'Saved workout note',
    toastVariant: 'default',
    dismissible: true,
  },
  argTypes: {
    dialogTitle: { control: 'text' },
    dialogDescription: { control: 'text' },
    toastTitle: { control: 'text' },
    toastVariant: {
      control: 'inline-radio',
      options: ['default', 'success', 'destructive'],
    },
    dismissible: {
      control: 'boolean',
      description: 'Allows Escape and backdrop press to dismiss the Dialog',
    },
  },
  render: ({ dialogTitle, dialogDescription, toastTitle, toastVariant, dismissible }) => (
    <div className="max-w-2xl rounded-xl border border-border bg-card p-6 space-y-4">
      <p className="text-sm text-muted-foreground">
        All overlay primitives render in the browser top layer via <code>@ui-sdk/react</code> and coordinate through <code>WodOverlayHost</code>.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Dialog dismissible={dismissible}>
          <DialogTrigger>Open Dialog</DialogTrigger>
          <DialogBackdrop />
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{dialogTitle}</DialogTitle>
              <DialogDescription>{dialogDescription}</DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-4">
              <DialogClose>Close</DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <AlertDialog>
          <AlertDialogTrigger data-variant="destructive">Delete Workout</AlertDialogTrigger>
          <AlertDialogBackdrop />
          <AlertDialogContent>
            <AlertDialogTitle>Delete workout permanently?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the workout note and its local drafts.
            </AlertDialogDescription>
            <div className="mt-4 flex justify-end gap-2">
              <AlertDialogClose>Cancel</AlertDialogClose>
              <AlertDialogClose
                value="confirm"
                data-variant="destructive"
                data-agent-confirm="Permanently deletes the workout note"
              >
                Delete Forever
              </AlertDialogClose>
            </div>
          </AlertDialogContent>
        </AlertDialog>

        <Drawer>
          <DrawerTrigger>Open Drawer</DrawerTrigger>
          <DrawerBackdrop />
          <DrawerContent>
            <DrawerTitle>Quick Inspect</DrawerTitle>
            <DrawerDescription>
              Slide-over drawer for peeking efforts and note details.
            </DrawerDescription>
            <div className="mt-4 flex justify-end">
              <DrawerClose>Done</DrawerClose>
            </div>
          </DrawerContent>
        </Drawer>

        <Popover>
          <PopoverTrigger>Open Popover</PopoverTrigger>
          <PopoverContent>
            <PopoverTitle>Metric Origin</PopoverTitle>
            <PopoverDescription>
              Parsed from Whiteboard script; overridden by live runtime.
            </PopoverDescription>
          </PopoverContent>
        </Popover>

        <Button
          variant="outline"
          onClick={() =>
            notifyToast({
              title: toastTitle,
              variant: toastVariant,
              dedupeWindowMs: 0,
            })
          }
        >
          Trigger Toast
        </Button>
      </div>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-4xl grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Dialog (Non-destructive Modal)
        </h2>
        <p className="text-xs text-muted-foreground">
          Traps focus, returns focus to trigger on close, supports DialogHeader &amp; DialogFooter.
        </p>
        <Dialog>
          <DialogTrigger>Schedule Workout</DialogTrigger>
          <DialogBackdrop />
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Schedule Workout</DialogTitle>
              <DialogDescription>Assign this workout note to a journal date.</DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-4">
              <DialogClose>Close</DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          AlertDialog (Destructive Gate)
        </h2>
        <p className="text-xs text-muted-foreground">
          Requires explicit confirm/cancel choice and supports <code>data-agent-confirm</code>.
        </p>
        <AlertDialog>
          <AlertDialogTrigger data-variant="destructive">Delete Draft</AlertDialogTrigger>
          <AlertDialogBackdrop />
          <AlertDialogContent>
            <AlertDialogTitle>Delete workout permanently?</AlertDialogTitle>
            <AlertDialogDescription>This action cannot be undone.</AlertDialogDescription>
            <div className="mt-4 flex justify-end gap-2">
              <AlertDialogClose>Cancel</AlertDialogClose>
              <AlertDialogClose value="confirm" data-variant="destructive">
                Delete Forever
              </AlertDialogClose>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Drawer (Slide-Over Sheet)
        </h2>
        <p className="text-xs text-muted-foreground">
          Used for effort peek panels and mobile thumb-zone overflow actions.
        </p>
        <Drawer>
          <DrawerTrigger>Quick Inspect</DrawerTrigger>
          <DrawerBackdrop />
          <DrawerContent>
            <DrawerTitle>Quick Inspect</DrawerTitle>
            <DrawerDescription>Slide-over drawer for peeking efforts and details.</DrawerDescription>
            <div className="mt-4 flex justify-end">
              <DrawerClose>Done</DrawerClose>
            </div>
          </DrawerContent>
        </Drawer>
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Popover (Anchored Callout)
        </h2>
        <p className="text-xs text-muted-foreground">
          Non-modal anchored details that escape overflow-hidden containers.
        </p>
        <Popover>
          <PopoverTrigger>Inspect Metric</PopoverTrigger>
          <PopoverContent>
            <PopoverTitle>Metric Origin</PopoverTitle>
            <PopoverDescription>
              Precedence: user &gt; runtime &gt; compiler &gt; parser.
            </PopoverDescription>
          </PopoverContent>
        </Popover>
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-3 sm:col-span-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Toast Notifications (via WodOverlayHost)
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => notifyToast({ title: 'Note saved', description: 'Synced locally.', dedupeWindowMs: 0 })}
          >
            Default Toast
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => notifyToast({ title: 'PR recorded', description: 'Fran 3:42 (-14s)', variant: 'success', dedupeWindowMs: 0 })}
          >
            Success Toast
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => notifyToast({ title: 'Sync failed', description: 'Feed manifest unavailable.', variant: 'destructive', dedupeWindowMs: 0 })}
          >
            Destructive Toast
          </Button>
        </div>
      </section>
    </div>
  ),
};

export const DialogAndToastInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="flex flex-wrap items-center gap-3 p-4">
      <Dialog>
        <DialogTrigger>Open Dialog</DialogTrigger>
        <DialogBackdrop />
        <DialogContent>
          <DialogTitle>Schedule Workout</DialogTitle>
          <DialogDescription>Assign this workout note to a journal date.</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <DialogClose>Close</DialogClose>
          </div>
        </DialogContent>
      </Dialog>
      <Button
        onClick={() =>
          notifyToast({
            title: 'Saved workout note',
            dedupeWindowMs: 0,
          })
        }
      >
        Save Note
      </Button>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const dialogTrigger = canvas.getByRole('button', { name: 'Open Dialog' });
    await userEvent.click(dialogTrigger);
    const closeBtn = await within(document.body).findByRole('button', { name: 'Close' });
    await userEvent.click(closeBtn);
    await expect(dialogTrigger).toHaveFocus();

    const saveBtn = canvas.getByRole('button', { name: 'Save Note' });
    await userEvent.click(saveBtn);
    const toastTitle = await within(document.body).findByText('Saved workout note');
    await expect(toastTitle).toBeVisible();
    dismissToast();
  },
};
