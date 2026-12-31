import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { Link } from '@/components/atoms/primitives/link';

interface LinkWorkbenchArgs {
  href: string;
  label: string;
  underline: boolean;
}

const meta: Meta<typeof Link> = {
  title: '1. Atoms/Link',
  component: Link,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
  decorators: [
    (Story) => (
      <MemoryRouter>
        <Story />
      </MemoryRouter>
    ),
  ],
};

export default meta;

export const Workbench: StoryObj<LinkWorkbenchArgs> = {
  args: {
    href: '/journal',
    label: 'Open Workout Journal',
    underline: true,
  },
  argTypes: {
    href: { control: 'text', description: 'Internal route target passed to RouterLink' },
    label: { control: 'text' },
    underline: { control: 'boolean' },
  },
  render: ({ href, label, underline }) => (
    <div className="max-w-md rounded-xl border border-border bg-card p-5 space-y-2">
      <Link
        href={href}
        className={`text-sm font-medium text-primary hover:text-primary/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${underline ? 'underline underline-offset-4' : 'hover:underline underline-offset-4'}`}
      >
        {label}
      </Link>
      <div className="font-mono text-xs text-muted-foreground">to=&quot;{href}&quot;</div>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-2xl rounded-xl border border-border bg-card p-5 space-y-4">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Router Link Treatments
      </h2>
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/journal"
          className="text-sm font-medium text-primary underline underline-offset-4 hover:text-primary/80"
        >
          Inline Prose Link
        </Link>
        <Link
          href="/notebooks"
          className="rounded-md px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          Nav Item Link
        </Link>
        <Link
          href="/dashboards"
          className="inline-flex items-center rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
        >
          Bordered Pill Link
        </Link>
      </div>
    </div>
  ),
};
