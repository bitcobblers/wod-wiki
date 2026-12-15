import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  WhiteboardPlaygroundButton,
  type WhiteboardPlaygroundButtonProps,
} from '@/components/atoms/WhiteboardPlaygroundButton';

const FRAN_WOD = `(21-15-9)
  Thrusters 95lb
  Pull-ups`;

const EMOM_WOD = `10:00 EMOM
  1:00
    5 Power Cleans 155lb
    7 Burpees`;

const meta: Meta<typeof WhiteboardPlaygroundButton> = {
  title: '1. Atoms/WhiteboardPlaygroundButton',
  component: WhiteboardPlaygroundButton,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<WhiteboardPlaygroundButtonProps> = {
  args: {
    wodContent: FRAN_WOD,
  },
  argTypes: {
    wodContent: {
      control: 'text',
      description: 'Raw Whiteboard script encoded into Playground / home-share URLs',
    },
  },
  render: (args) => (
    <div className="max-w-md rounded-xl border border-border bg-card p-5 flex flex-wrap items-center justify-between gap-4">
      <WhiteboardPlaygroundButton {...args} />
      <span className="text-xs text-muted-foreground">
        Split action: open in Playground or copy share link
      </span>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-2xl grid grid-cols-1 gap-4 sm:grid-cols-2">
      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Benchmark For-Time Block
        </h2>
        <pre className="rounded-lg bg-muted p-3 font-mono text-xs text-foreground overflow-x-auto">
          {FRAN_WOD}
        </pre>
        <WhiteboardPlaygroundButton wodContent={FRAN_WOD} />
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          EMOM Interval Block
        </h2>
        <pre className="rounded-lg bg-muted p-3 font-mono text-xs text-foreground overflow-x-auto">
          {EMOM_WOD}
        </pre>
        <WhiteboardPlaygroundButton wodContent={EMOM_WOD} />
      </section>
    </div>
  ),
};
