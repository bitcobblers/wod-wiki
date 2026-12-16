import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import {
  WidgetEditButton,
  type WidgetEditButtonMode,
} from '@/components/atoms/WidgetEditButton';

interface WidgetEditButtonWorkbenchArgs {
  mode: WidgetEditButtonMode;
  disabled: boolean;
}

const meta: Meta<typeof WidgetEditButton> = {
  title: '1. Atoms/WidgetEditButton',
  component: WidgetEditButton,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<WidgetEditButtonWorkbenchArgs> = {
  args: {
    mode: 'view',
    disabled: false,
  },
  argTypes: {
    mode: {
      control: 'inline-radio',
      options: ['view', 'editing', 'error'],
      description: 'Controls floating icon, semantic tint, and accessible label',
    },
    disabled: { control: 'boolean' },
  },
  render: ({ mode, disabled }) => (
    <div className="relative max-w-sm rounded-xl border border-border bg-card p-5 pr-12 space-y-1">
      <div className="text-sm font-semibold text-foreground">Weekly Volume Widget</div>
      <div className="font-mono text-xs text-muted-foreground">
        mode=&quot;{mode}&quot; disabled={String(disabled)}
      </div>
      <WidgetEditButton
        mode={mode}
        disabled={disabled}
        enterEditMode={() => {}}
        onSave={() => {}}
        onUndo={() => {}}
      />
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => {
    const states: Array<{ mode: WidgetEditButtonMode; title: string; subtitle: string }> = [
      { mode: 'view', title: 'View Mode', subtitle: 'Triggers enterEditMode()' },
      { mode: 'editing', title: 'Editing Mode', subtitle: 'Triggers onSave()' },
      { mode: 'error', title: 'Error Mode', subtitle: 'Triggers onUndo()' },
    ];

    return (
      <div className="max-w-3xl grid grid-cols-1 gap-4 sm:grid-cols-3">
        {states.map((item) => (
          <div
            key={item.mode}
            className="relative rounded-xl border border-border bg-card p-4 pr-12 space-y-1"
          >
            <div className="text-sm font-semibold text-foreground">{item.title}</div>
            <div className="text-xs text-muted-foreground">{item.subtitle}</div>
            <WidgetEditButton
              mode={item.mode}
              enterEditMode={() => {}}
              onSave={() => {}}
              onUndo={() => {}}
            />
          </div>
        ))}
      </div>
    );
  },
};

function ModeCycleDemo() {
  const [mode, setMode] = useState<WidgetEditButtonMode>('view');
  return (
    <div className="relative max-w-sm rounded-xl border border-border bg-card p-5 pr-12">
      <span className="font-mono text-xs text-muted-foreground">state={mode}</span>
      <WidgetEditButton
        mode={mode}
        enterEditMode={() => setMode('editing')}
        onSave={() => setMode('error')}
        onUndo={() => setMode('view')}
      />
    </div>
  );
}

export const ModeCycleInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <ModeCycleDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Edit widget' }));
    await expect(canvas.getByRole('button', { name: 'Save widget' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Save widget' }));
    await expect(canvas.getByRole('button', { name: 'Undo changes' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Undo changes' }));
    await expect(canvas.getByRole('button', { name: 'Edit widget' })).toBeVisible();
  },
};
