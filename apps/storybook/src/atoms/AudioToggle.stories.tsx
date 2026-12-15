import type { Meta, StoryObj } from '@storybook/react-vite';
import { useMemo } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { AudioToggle } from '@/components/atoms/AudioToggle';
import { AudioProvider, type AudioAdapter } from '@/contexts/AudioContext';

function createMemoryAudioAdapter(initialEnabled: boolean): AudioAdapter {
  let enabled = initialEnabled;
  return {
    isEnabled: () => enabled,
    setEnabled: (next) => {
      enabled = next;
    },
    playSound: async () => {},
  };
}

interface AudioToggleWorkbenchArgs {
  initialEnabled: boolean;
}

function AudioToggleDemo({ initialEnabled }: AudioToggleWorkbenchArgs) {
  const adapter = useMemo(() => createMemoryAudioAdapter(initialEnabled), [initialEnabled]);
  return (
    <AudioProvider key={String(initialEnabled)} audioAdapter={adapter}>
      <div className="inline-flex items-center gap-3 rounded-xl border border-border bg-card p-4">
        <AudioToggle />
        <span className="text-xs text-muted-foreground">
          Click to toggle workout timer cues (44×44px target)
        </span>
      </div>
    </AudioProvider>
  );
}

const meta: Meta<typeof AudioToggle> = {
  title: '1. Atoms/AudioToggle',
  component: AudioToggle,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<AudioToggleWorkbenchArgs> = {
  args: {
    initialEnabled: true,
  },
  argTypes: {
    initialEnabled: {
      control: 'boolean',
      description: 'Initial audio enabled state provided by AudioProvider',
    },
  },
  render: (args) => <AudioToggleDemo {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-lg flex flex-wrap items-center gap-4">
      <AudioProvider audioAdapter={createMemoryAudioAdapter(true)}>
        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
          <AudioToggle />
          <span className="font-mono text-xs text-muted-foreground">Audio Enabled</span>
        </div>
      </AudioProvider>
      <AudioProvider audioAdapter={createMemoryAudioAdapter(false)}>
        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
          <AudioToggle />
          <span className="font-mono text-xs text-muted-foreground">Audio Muted</span>
        </div>
      </AudioProvider>
    </div>
  ),
};

export const ToggleInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <AudioToggleDemo initialEnabled={true} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button', { name: 'Toggle audio' });
    await expect(button).toHaveAttribute('title', 'Mute audio');
    await userEvent.click(button);
    await expect(button).toHaveAttribute('title', 'Enable audio');
  },
};
