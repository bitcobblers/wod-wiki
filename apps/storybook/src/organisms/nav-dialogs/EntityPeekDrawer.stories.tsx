import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  EntityPeekDrawer,
  type EntityPeekTarget,
} from '@app/components/organisms/EntityPeekDrawer';
import { TEST_IDS } from '@/lib/testIds';
import { storyActions } from '../../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type PeekPresetKind =
  | 'note'
  | 'effort'
  | 'equipment'
  | 'session'
  | 'day'
  | 'guide'
  | 'unrecognized';

interface EntityPeekWorkbenchArgs {
  open: boolean;
  targetKind: PeekPresetKind;
  layout: 'slot' | 'docked-right' | 'overlay';
  unrecognizedTerm: string;
}

const TARGET_PRESETS: Record<Exclude<PeekPresetKind, 'unrecognized'>, EntityPeekTarget> = {
  note: {
    kind: 'note',
    noteId: 'note-murph-memorial',
    title: 'Murph (Hero WOD)',
  },
  effort: {
    kind: 'effort',
    slug: 'kettlebell-swing',
    label: 'Kettlebell Swing',
  },
  equipment: {
    kind: 'equipment',
    slug: 'kettlebell',
    label: 'Kettlebell',
  },
  session: {
    kind: 'session',
    sessionId: 'sess-murph-2026-09-21',
    title: 'Murph Session',
  },
  day: {
    kind: 'day',
    date: '2026-09-24',
  },
  guide: {
    kind: 'guide',
    slug: 'syntax',
    title: 'Whiteboard Script Quick Reference',
  },
};

function resolveTarget(kind: PeekPresetKind, unrecognizedTerm: string): EntityPeekTarget {
  if (kind === 'unrecognized') {
    return { kind: 'unrecognized', term: unrecognizedTerm.trim() || 'Macebell 360s' };
  }
  return TARGET_PRESETS[kind];
}

function EntityPeekWorkbenchHarness({
  open: initialOpen,
  targetKind,
  layout,
  unrecognizedTerm,
}: EntityPeekWorkbenchArgs) {
  const [open, setOpen] = useState(initialOpen);
  const [closeCount, setCloseCount] = useState(0);
  const [createdCount, setCreatedCount] = useState(0);

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  const target = open ? resolveTarget(targetKind, unrecognizedTerm) : null;

  return (
    <WorkbenchStage
      title="EntityPeekDrawer"
      description="Unified URL-backed peek drawer supporting notes, efforts, equipment, sessions, days, guides, and quick catalog creation."
      maxWidth="xl"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen((prev) => !prev)}>
          {open ? 'Hide Peek' : 'Open Peek'}
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'success' : 'default' },
            { label: 'kind', value: targetKind, tone: 'primary' },
            { label: 'layout', value: layout },
            { label: 'closed', value: closeCount },
            { label: 'created', value: createdCount },
          ]}
        />
      }
    >
      {layout === 'slot' ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_360px]">
          <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Host Surface Context
            </p>
            <p className="text-sm text-foreground">
              Clicking an effort, equipment token, note link, or day cell populates the right-edge peek drawer without navigating away from the current view.
            </p>
          </div>
          <div className="h-[520px] overflow-hidden rounded-lg border border-border bg-card">
            {target ? (
              <EntityPeekDrawer
                target={target}
                layout="slot"
                onClose={() => {
                  setOpen(false);
                  setCloseCount((c) => c + 1);
                }}
                onCreatedReference={() => setCreatedCount((c) => c + 1)}
              />
            ) : (
              <div className="flex h-full items-center justify-center p-6 text-xs text-muted-foreground">
                Drawer closed — click &ldquo;Open Peek&rdquo; to inspect.
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Rendering in <code className="font-mono text-foreground">{layout}</code> mode anchored to the viewport edge.
          </p>
          <EntityPeekDrawer
            target={target}
            layout={layout}
            onClose={() => {
              setOpen(false);
              setCloseCount((c) => c + 1);
            }}
            onCreatedReference={() => setCreatedCount((c) => c + 1)}
          />
        </div>
      )}
    </WorkbenchStage>
  );
}

const meta: Meta<typeof EntityPeekDrawer> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/EntityPeekDrawer',
  component: EntityPeekDrawer,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<EntityPeekWorkbenchArgs> = {
  args: {
    open: true,
    targetKind: 'effort',
    layout: 'slot',
    unrecognizedTerm: 'Macebell 360s',
  },
  argTypes: {
    open: {
      control: 'boolean',
      description: 'Shows or hides the peek target',
    },
    targetKind: {
      control: 'select',
      options: ['note', 'effort', 'equipment', 'session', 'day', 'guide', 'unrecognized'],
      description: 'Canonical entity kind displayed inside the peek drawer',
    },
    layout: {
      control: 'inline-radio',
      options: ['slot', 'docked-right', 'overlay'],
      description: 'Docking presentation mode',
    },
    unrecognizedTerm: {
      control: 'text',
      description: 'Phrase seeded into the quick-create form when targetKind is "unrecognized"',
    },
  },
  render: (args) => <EntityPeekWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="EntityPeekDrawer — Canonical Peek Kinds"
      description="Side-by-side slot previews across catalog definitions, journal notes, guides, and inline quick-create."
      columns={2}
    >
      <MatrixCell label="Effort Peek" meta="kind='effort'" align="stretch">
        <div className="h-[400px] overflow-hidden rounded-lg border border-border bg-card">
          <EntityPeekDrawer
            target={TARGET_PRESETS.effort}
            layout="slot"
            onClose={() => {}}
          />
        </div>
      </MatrixCell>

      <MatrixCell label="Note Peek" meta="kind='note'" align="stretch">
        <div className="h-[400px] overflow-hidden rounded-lg border border-border bg-card">
          <EntityPeekDrawer
            target={TARGET_PRESETS.note}
            layout="slot"
            onClose={() => {}}
          />
        </div>
      </MatrixCell>

      <MatrixCell label="Guide Quick Reference" meta="kind='guide'" align="stretch">
        <div className="h-[400px] overflow-hidden rounded-lg border border-border bg-card">
          <EntityPeekDrawer
            target={TARGET_PRESETS.guide}
            layout="slot"
            onClose={() => {}}
          />
        </div>
      </MatrixCell>

      <MatrixCell label="Unrecognized Quick-Create" meta="kind='unrecognized'" align="stretch">
        <div className="h-[400px] overflow-hidden rounded-lg border border-border bg-card">
          <EntityPeekDrawer
            target={{ kind: 'unrecognized', term: 'Ring Muscle-Up' }}
            layout="slot"
            onClose={() => {}}
          />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const CloseInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <EntityPeekWorkbenchHarness
      open
      targetKind="guide"
      layout="slot"
      unrecognizedTerm="Macebell 360s"
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = await storyActions.waitForHydrated(canvasElement);
    const drawer = await canvas.findByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await expect(drawer).toBeVisible();
    const closeBtn = within(drawer).getByTestId(TEST_IDS.ENTITY_PEEK_CLOSE);
    await userEvent.click(closeBtn);
    await expect(canvas.getByText(/Drawer closed/i)).toBeVisible();
  },
};
