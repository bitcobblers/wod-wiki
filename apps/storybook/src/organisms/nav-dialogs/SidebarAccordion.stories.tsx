import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Plus } from 'lucide-react';
import { SidebarAccordion } from '@/components/organisms/layout/SidebarAccordion';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface SidebarAccordionWorkbenchArgs {
  title: string;
  defaultOpen: boolean;
  collapsible: boolean;
  showCount: boolean;
  count: number;
  sticky: boolean;
  showTrailingAction: boolean;
}

const SAMPLE_ROWS = [
  'Kettlebell Swing',
  'Back Squat',
  'Pull-up',
  'Double-Under',
];

function SidebarAccordionHarness({
  title,
  defaultOpen,
  collapsible,
  showCount,
  count,
  sticky,
  showTrailingAction,
}: SidebarAccordionWorkbenchArgs) {
  const [trailingClicks, setTrailingClicks] = useState(0);

  return (
    <WorkbenchStage
      title="SidebarAccordion"
      description="Collapsible or static sidebar section header with optional count badge, sticky positioning, and trailing action."
      maxWidth="sm"
      footer={
        <StateBar
          items={[
            { label: 'Collapsible', value: String(collapsible), tone: 'primary' },
            { label: 'Default open', value: String(defaultOpen) },
            { label: 'Sticky', value: String(sticky) },
            { label: 'Trailing clicks', value: trailingClicks },
          ]}
        />
      }
    >
      <div className="max-h-48 w-64 overflow-y-auto rounded-lg border border-border bg-card px-2 pb-2">
        <SidebarAccordion
          key={`${defaultOpen}-${collapsible}`}
          title={title}
          defaultOpen={defaultOpen}
          collapsible={collapsible}
          count={showCount ? count : undefined}
          sticky={sticky}
          trailing={
            showTrailingAction ? (
              <button
                type="button"
                aria-label={`Add to ${title}`}
                onClick={() => setTrailingClicks((n) => n + 1)}
                className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
            ) : undefined
          }
        >
          {SAMPLE_ROWS.map((item) => (
            <div
              key={item}
              className="rounded-md px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/50"
            >
              {item}
            </div>
          ))}
        </SidebarAccordion>
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof SidebarAccordion> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/SidebarAccordion',
  component: SidebarAccordion,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<SidebarAccordionWorkbenchArgs> = {
  args: {
    title: 'Efforts',
    defaultOpen: true,
    collapsible: true,
    showCount: true,
    count: 4,
    sticky: false,
    showTrailingAction: true,
  },
  argTypes: {
    title: {
      control: 'text',
      description: 'Uppercase section heading label',
    },
    defaultOpen: {
      control: 'boolean',
      description: 'Initial expanded state when collapsible is enabled',
    },
    collapsible: {
      control: 'boolean',
      description: 'Toggles interactive collapse trigger vs static non-collapsible heading',
    },
    showCount: {
      control: 'boolean',
      description: 'Displays the numeric badge on the right side of the heading',
    },
    count: {
      control: { type: 'number', min: 0, max: 99, step: 1 },
      description: 'Numeric count shown when showCount is enabled',
    },
    sticky: {
      control: 'boolean',
      description: 'Pins the section header to the top of a scrolling sidebar container',
    },
    showTrailingAction: {
      control: 'boolean',
      description: 'Renders a trailing + action button alongside the collapsible trigger',
    },
  },
  render: (args) => <SidebarAccordionHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="SidebarAccordion Variants"
      description="Expanded with count, collapsed default, static non-collapsible section, and sticky header with trailing action."
      columns={2}
    >
      <MatrixCell label="Expanded + Count" meta="defaultOpen=true" align="stretch">
        <div className="rounded-lg border border-border bg-card px-2 pb-2">
          <SidebarAccordion title="Saved Views" defaultOpen count={3}>
            <div className="rounded-md px-3 py-1.5 text-xs text-foreground">All Benchmarks</div>
            <div className="rounded-md px-3 py-1.5 text-xs text-foreground">Strength Cycle</div>
            <div className="rounded-md px-3 py-1.5 text-xs text-foreground">Last 7 Days</div>
          </SidebarAccordion>
        </div>
      </MatrixCell>

      <MatrixCell label="Collapsed Default" meta="defaultOpen=false" align="stretch">
        <div className="rounded-lg border border-border bg-card px-2 pb-1">
          <SidebarAccordion title="Archived Notebooks" defaultOpen={false} count={6}>
            <div className="rounded-md px-3 py-1.5 text-xs text-foreground">2025 Open Prep</div>
            <div className="rounded-md px-3 py-1.5 text-xs text-foreground">Summer Conditioning</div>
          </SidebarAccordion>
        </div>
      </MatrixCell>

      <MatrixCell label="Static (Non-Collapsible)" meta="collapsible=false" align="stretch">
        <div className="rounded-lg border border-border bg-card px-2 pb-2">
          <SidebarAccordion title="Pinned Tags" collapsible={false} count={2}>
            <div className="rounded-md px-3 py-1.5 text-xs text-foreground">#hero</div>
            <div className="rounded-md px-3 py-1.5 text-xs text-foreground">#benchmark</div>
          </SidebarAccordion>
        </div>
      </MatrixCell>

      <MatrixCell label="Sticky + Trailing Action" meta="sticky=true" align="stretch">
        <div className="max-h-36 overflow-y-auto rounded-lg border border-border bg-card px-2 pb-2">
          <SidebarAccordion
            title="Connections"
            defaultOpen
            sticky
            count={5}
            trailing={
              <button
                type="button"
                aria-label="Add connection"
                className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
            }
          >
            {['Fran', 'Grace', 'Helen', 'Cindy', 'Murph'].map((name) => (
              <div key={name} className="rounded-md px-3 py-1.5 text-xs text-foreground">
                {name}
              </div>
            ))}
          </SidebarAccordion>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};
