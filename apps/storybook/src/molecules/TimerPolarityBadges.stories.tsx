import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { SessionVisualPolarity } from '@bitcobblers/wod-wiki-engine';
import {
  resolvePolarityVisuals,
  TimerPolarityBadges,
} from '@/components/organisms/workout/timerPolarityVisuals';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const POLARITIES: readonly SessionVisualPolarity[] = ['work', 'rest', 'final5', 'paused', 'overrun'];

interface TimerPolarityWorkbenchArgs {
  polarity: SessionVisualPolarity;
  isRequiredLockActive: boolean;
}

const meta: Meta<typeof TimerPolarityBadges> = {
  title: '2. Molecules/TimerPolarityBadges',
  component: TimerPolarityBadges,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<TimerPolarityWorkbenchArgs> = {
  args: {
    polarity: 'rest',
    isRequiredLockActive: true,
  },
  argTypes: {
    polarity: {
      control: 'inline-radio',
      options: [...POLARITIES],
      description: 'Session visual polarity resolved via resolvePolarityVisuals()',
    },
    isRequiredLockActive: {
      control: 'boolean',
      description: 'Display required-timer lock pill alongside the polarity badge',
    },
  },
  render: ({ polarity, isRequiredLockActive }) => {
    const visuals = resolvePolarityVisuals(polarity);
    return (
      <WorkbenchStage
        title="TimerPolarityBadges"
        description="Semantic phase & lock pills mapped from SessionVisualPolarity across live timer surfaces."
        maxWidth="md"
        centered
        footer={
          <StateBar
            items={[
              { label: 'polarity', value: polarity, tone: 'primary' },
              { label: 'badge', value: visuals.badgeLabel ?? '(none)' },
              { label: 'locked', value: String(isRequiredLockActive) },
            ]}
          />
        }
      >
        <div className={`flex min-w-[260px] flex-col items-center gap-3 p-6 ${visuals.containerTintClassName}`}>
          <TimerPolarityBadges polarityVisuals={visuals} isRequiredLockActive={isRequiredLockActive} />
          <span className={`font-mono text-3xl font-bold tabular-nums ${visuals.digitClassName}`}>
            00:45
          </span>
        </div>
      </WorkbenchStage>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="TimerPolarityBadges States"
      description="All 5 SessionVisualPolarity modes with container tints and optional lock pill."
      columns={3}
    >
      {POLARITIES.map((polarity) => {
        const visuals = resolvePolarityVisuals(polarity);
        return (
          <MatrixCell key={polarity} label={polarity} meta={visuals.badgeLabel ?? 'default work'} align="center">
            <div className={`flex w-full flex-col items-center gap-2 p-4 ${visuals.containerTintClassName}`}>
              <TimerPolarityBadges polarityVisuals={visuals} isRequiredLockActive={polarity === 'rest'} />
              <span className={`font-mono text-2xl font-bold tabular-nums ${visuals.digitClassName}`}>
                01:00
              </span>
            </div>
          </MatrixCell>
        );
      })}
    </VariantMatrix>
  ),
};

export const BadgesVisibilityCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="flex flex-wrap gap-3 p-4">
      <TimerPolarityBadges polarityVisuals={resolvePolarityVisuals('rest')} isRequiredLockActive />
      <TimerPolarityBadges polarityVisuals={resolvePolarityVisuals('final5')} />
      <TimerPolarityBadges polarityVisuals={resolvePolarityVisuals('paused')} />
      <TimerPolarityBadges polarityVisuals={resolvePolarityVisuals('overrun')} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Rest Countdown')).toBeVisible();
    await expect(canvas.getByText('Locked')).toBeVisible();
    await expect(canvas.getByText('Final 5s')).toBeVisible();
    await expect(canvas.getByText('Paused')).toBeVisible();
    await expect(canvas.getByText('Complete')).toBeVisible();
  },
};
