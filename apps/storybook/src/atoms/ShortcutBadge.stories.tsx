import type { Meta, StoryObj } from '@storybook/react-vite';
import { ShortcutBadge } from '@/components/atoms/ShortcutBadge';

interface ShortcutBadgeWorkbenchArgs {
  keys: string;
  delimiter: string;
}

const meta: Meta<typeof ShortcutBadge> = {
  title: '1. Atoms/ShortcutBadge',
  component: ShortcutBadge,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<ShortcutBadgeWorkbenchArgs> = {
  args: {
    keys: 'meta,shift,P',
    delimiter: '',
  },
  argTypes: {
    keys: {
      control: 'text',
      description: 'Comma-separated shortcut tokens (supports meta, shift, alt normalization)',
    },
    delimiter: {
      control: 'text',
      description: 'Optional delimiter between chord tokens (e.g. "then" or "+")',
    },
  },
  render: ({ keys, delimiter }) => {
    const tokens = keys
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    return (
      <div className="max-w-sm rounded-xl border border-border bg-card p-4 flex items-center justify-between gap-4">
        <span className="text-sm text-foreground">Open Command Palette</span>
        <ShortcutBadge tokens={tokens.length > 0 ? tokens : ['K']} delimiter={delimiter || undefined} />
      </div>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => {
    const rows: Array<{ label: string; tokens: string[]; delimiter?: string }> = [
      { label: 'Quick Switcher', tokens: ['meta', 'K'] },
      { label: 'Command Palette', tokens: ['meta', 'shift', 'P'] },
      { label: 'Go to Journal (Chord)', tokens: ['G', 'J'], delimiter: 'then' },
      { label: 'Run Block', tokens: ['alt', 'Enter'] },
      { label: 'Dismiss Overlay', tokens: ['Esc'] },
    ];

    return (
      <div className="max-w-md rounded-xl border border-border bg-card divide-y divide-border">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-4 px-4 py-3">
            <span className="text-sm text-foreground">{row.label}</span>
            <ShortcutBadge tokens={row.tokens} delimiter={row.delimiter} />
          </div>
        ))}
      </div>
    );
  },
};
