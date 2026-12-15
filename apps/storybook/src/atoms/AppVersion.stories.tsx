import type { Meta, StoryObj } from '@storybook/react-vite';
import { AppVersion, type AppVersionProps } from '@/components/atoms/AppVersion';

const meta: Meta<typeof AppVersion> = {
  title: '1. Atoms/AppVersion',
  component: AppVersion,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<AppVersionProps> = {
  args: {
    version: '0.11.0-pr.485',
  },
  argTypes: {
    version: {
      control: 'text',
      description: 'Plain semver (e.g. 0.11.0) or PR preview stamp (e.g. 0.11.0-pr.485)',
    },
  },
  render: (args) => (
    <div className="max-w-sm rounded-xl border border-border bg-card p-5 font-mono text-xs text-muted-foreground">
      <AppVersion {...args} />
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-xl grid grid-cols-1 gap-4 sm:grid-cols-3">
      <div className="rounded-xl border border-border bg-card p-4 space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Release
        </div>
        <AppVersion version="0.11.0" className="font-mono text-sm text-foreground" />
      </div>
      <div className="rounded-xl border border-border bg-card p-4 space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          PR Preview
        </div>
        <AppVersion version="0.11.0-pr.485" className="font-mono text-sm text-foreground" />
      </div>
      <div className="rounded-xl border border-border bg-card p-4 space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Major Release
        </div>
        <AppVersion version="1.0.0" className="font-mono text-sm text-foreground" />
      </div>
    </div>
  ),
};
