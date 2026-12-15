import type { Meta, StoryObj } from '@storybook/react-vite';
import { Play, Plus, Trash2 } from 'lucide-react';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  Button,
  type ButtonSize,
  type ButtonVariant,
} from '@bitcobblers/wod-wiki-ui/primitives';

interface ButtonWorkbenchArgs {
  variant: ButtonVariant;
  size: ButtonSize;
  disabled: boolean;
  label: string;
}

const VARIANTS: readonly ButtonVariant[] = [
  'default',
  'secondary',
  'outline',
  'ghost',
  'destructive',
  'link',
];

const SIZES: readonly ButtonSize[] = ['sm', 'default', 'lg', 'icon'];

const meta: Meta<typeof Button> = {
  title: '1. Atoms/Button',
  component: Button,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<ButtonWorkbenchArgs> = {
  args: {
    variant: 'default',
    size: 'default',
    disabled: false,
    label: 'Start Workout',
  },
  argTypes: {
    variant: {
      control: 'select',
      options: ['default', 'solid', 'secondary', 'outline', 'ghost', 'destructive', 'link'],
      description: 'Visual hierarchy variant mapped to Mineral / Arctic Frost tokens',
    },
    size: {
      control: 'inline-radio',
      options: ['sm', 'default', 'lg', 'icon'],
      description: 'Touch-safe size scale (icon enforces 44x44px sweaty-hand floor)',
    },
    disabled: {
      control: 'boolean',
      description: 'Disables pointer & keyboard interaction',
    },
    label: {
      control: 'text',
      description: 'Button text (used as aria-label when size="icon")',
    },
  },
  render: ({ variant, size, disabled, label }) => (
    <div className="max-w-xl rounded-xl border border-border bg-card p-6 space-y-4">
      <div className="flex flex-wrap items-center gap-4">
        <Button
          variant={variant}
          size={size}
          disabled={disabled}
          aria-label={size === 'icon' ? label : undefined}
        >
          {size === 'icon' ? <Plus className="h-4 w-4" aria-hidden="true" /> : label}
        </Button>
        <span className="font-mono text-xs text-muted-foreground">
          variant=&quot;{variant}&quot; size=&quot;{size}&quot; disabled={String(disabled)}
        </span>
      </div>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-4xl space-y-6">
      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Variants x Sizes
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {VARIANTS.map((variant) => (
            <div
              key={variant}
              className="rounded-xl border border-border bg-card p-4 space-y-3"
            >
              <div className="font-mono text-xs text-muted-foreground">{variant}</div>
              <div className="flex flex-wrap items-center gap-2">
                {SIZES.map((size) => (
                  <Button
                    key={size}
                    variant={variant}
                    size={size}
                    aria-label={size === 'icon' ? `${variant} icon button` : undefined}
                  >
                    {size === 'icon' ? (
                      <Play className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      size
                    )}
                  </Button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          States &amp; 44px Touch Targets
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button>
            <Play className="h-4 w-4" aria-hidden="true" />
            Begin Session
          </Button>
          <Button variant="destructive">
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Delete Draft
          </Button>
          <Button disabled>Disabled Primary</Button>
          <Button variant="outline" disabled>
            Disabled Outline
          </Button>
          <Button variant="outline" size="icon" aria-label="Add workout block">
            <Plus className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button variant="secondary" className="max-w-full whitespace-normal text-left">
            Long Wrapping Workout Action Label for Narrow 375px Viewports
          </Button>
        </div>
      </section>
    </div>
  ),
};

const handleStartClick = fn();

export const ClickInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="flex flex-wrap items-center gap-3 p-4">
      <Button onClick={handleStartClick}>Start Workout</Button>
      <Button disabled>Disabled Action</Button>
    </div>
  ),
  play: async ({ canvasElement }) => {
    handleStartClick.mockClear();
    const canvas = within(canvasElement);
    const startBtn = canvas.getByRole('button', { name: 'Start Workout' });
    await expect(startBtn).toBeEnabled();
    await userEvent.click(startBtn);
    await expect(handleStartClick).toHaveBeenCalledTimes(1);
    await expect(canvas.getByRole('button', { name: 'Disabled Action' })).toBeDisabled();
  },
};
