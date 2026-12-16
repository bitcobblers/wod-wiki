import type { Meta, StoryObj } from '@storybook/react-vite';
import { Checkbox, CheckboxIndicator } from '@ui-sdk/react/checkbox';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import {
  Field,
  FieldLabel,
  RadioCardGroup,
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
  Switch,
  SwitchThumb,
  type RadioCardOption,
} from '@bitcobblers/wod-wiki-ui/primitives';

type TimerMode = 'amrap' | 'emom' | 'fortime';

const TIMER_MODE_OPTIONS: readonly RadioCardOption<TimerMode>[] = [
  {
    value: 'amrap',
    label: 'AMRAP',
    description: 'As many rounds and reps as possible before the countdown expires.',
  },
  {
    value: 'emom',
    label: 'EMOM',
    description: 'Interval clock resetting automatically at the top of each minute.',
  },
  {
    value: 'fortime',
    label: 'For Time',
    description: 'Count-up stopwatch tracking total completion duration.',
  },
];

interface SwitchWorkbenchArgs {
  checked: boolean;
  disabled: boolean;
  label: string;
  windowRange: '4w' | '12w' | '52w';
  timerMode: TimerMode;
}

function SwitchWorkbenchDemo({
  checked,
  disabled,
  label,
  windowRange,
  timerMode,
}: SwitchWorkbenchArgs) {
  const [autoSync, setAutoSync] = useState(checked);
  const [includeWarmup, setIncludeWarmup] = useState(checked);
  const [range, setRange] = useState<string | null>(windowRange);
  const [mode, setMode] = useState<TimerMode>(timerMode);

  return (
    <div className="max-w-2xl rounded-xl border border-border bg-card p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Field className="flex-row items-center gap-3" disabled={disabled}>
          <FieldLabel>{label}</FieldLabel>
          <Switch
            key={`sw-${String(checked)}`}
            checked={autoSync}
            onCheckedChange={setAutoSync}
            disabled={disabled}
          >
            <SwitchThumb />
          </Switch>
        </Field>

        <label className="inline-flex items-center gap-2.5 text-sm font-medium text-foreground cursor-pointer select-none">
          <Checkbox
            key={`cb-${String(checked)}`}
            checked={includeWarmup}
            onCheckedChange={(next) => setIncludeWarmup(Boolean(next))}
            disabled={disabled}
            className="inline-flex h-5 w-5 items-center justify-center rounded border border-field-border bg-background text-primary-foreground transition-colors data-checked:border-primary data-checked:bg-primary data-disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <CheckboxIndicator>
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            </CheckboxIndicator>
          </Checkbox>
          <span>Include warm-up blocks</span>
        </label>
      </div>

      <Field disabled={disabled}>
        <FieldLabel>Time Window</FieldLabel>
        <SegmentedControl
          key={`seg-${windowRange}`}
          value={range}
          onValueChange={setRange}
          disabled={disabled}
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="4w">4W</SegmentedControlItem>
          <SegmentedControlItem value="12w">12W</SegmentedControlItem>
          <SegmentedControlItem value="52w">52W</SegmentedControlItem>
        </SegmentedControl>
      </Field>

      <div className="space-y-2">
        <div className="text-sm font-medium text-foreground" id="workbench-timer-mode-label">
          Workout Clock Mode
        </div>
        <RadioCardGroup
          key={`rc-${timerMode}-${String(disabled)}`}
          ariaLabelledBy="workbench-timer-mode-label"
          options={TIMER_MODE_OPTIONS.map((opt) => ({ ...opt, disabled }))}
          value={mode}
          onValueChange={setMode}
          className="sm:grid-cols-3"
        />
      </div>
    </div>
  );
}

const meta: Meta<typeof Switch> = {
  title: '1. Atoms/Switch & Toggle',
  component: Switch,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<SwitchWorkbenchArgs> = {
  args: {
    checked: true,
    disabled: false,
    label: 'Auto-sync Feeds',
    windowRange: '12w',
    timerMode: 'amrap',
  },
  argTypes: {
    checked: { control: 'boolean' },
    disabled: { control: 'boolean' },
    label: { control: 'text' },
    windowRange: {
      control: 'inline-radio',
      options: ['4w', '12w', '52w'],
    },
    timerMode: {
      control: 'inline-radio',
      options: ['amrap', 'emom', 'fortime'],
    },
  },
  render: (args) => <SwitchWorkbenchDemo {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-4xl space-y-6">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5 space-y-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Switch States
          </h2>
          <div className="space-y-3">
            <Field className="flex-row items-center justify-between gap-3">
              <FieldLabel>Enabled (On)</FieldLabel>
              <Switch defaultChecked>
                <SwitchThumb />
              </Switch>
            </Field>
            <Field className="flex-row items-center justify-between gap-3">
              <FieldLabel>Enabled (Off)</FieldLabel>
              <Switch defaultChecked={false}>
                <SwitchThumb />
              </Switch>
            </Field>
            <Field className="flex-row items-center justify-between gap-3" disabled>
              <FieldLabel>Disabled (On)</FieldLabel>
              <Switch defaultChecked disabled>
                <SwitchThumb />
              </Switch>
            </Field>
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-5 space-y-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Checkbox States
          </h2>
          <div className="space-y-3">
            <label className="flex items-center gap-2.5 text-sm text-foreground">
              <Checkbox
                defaultChecked
                className="inline-flex h-5 w-5 items-center justify-center rounded border border-field-border bg-background text-primary-foreground data-checked:border-primary data-checked:bg-primary"
              >
                <CheckboxIndicator>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                </CheckboxIndicator>
              </Checkbox>
              Checked option
            </label>
            <label className="flex items-center gap-2.5 text-sm text-foreground">
              <Checkbox className="inline-flex h-5 w-5 items-center justify-center rounded border border-field-border bg-background text-primary-foreground data-checked:border-primary data-checked:bg-primary">
                <CheckboxIndicator>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                </CheckboxIndicator>
              </Checkbox>
              Unchecked option
            </label>
            <label className="flex items-center gap-2.5 text-sm text-muted-foreground">
              <Checkbox
                defaultChecked
                disabled
                className="inline-flex h-5 w-5 items-center justify-center rounded border border-field-border bg-background text-primary-foreground data-checked:border-primary data-checked:bg-primary data-disabled:opacity-50"
              >
                <CheckboxIndicator>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                </CheckboxIndicator>
              </Checkbox>
              Disabled checked option
            </label>
          </div>
        </section>
      </div>

      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Segmented Control
        </h2>
        <div className="flex flex-wrap items-center gap-4">
          <SegmentedControl defaultValue="12w" aria-label="Analytics range">
            <SegmentedControlIndicator />
            <SegmentedControlItem value="4w">4W</SegmentedControlItem>
            <SegmentedControlItem value="12w">12W</SegmentedControlItem>
            <SegmentedControlItem value="52w">52W</SegmentedControlItem>
          </SegmentedControl>
          <SegmentedControl defaultValue="kg" disabled aria-label="Disabled unit toggle">
            <SegmentedControlIndicator />
            <SegmentedControlItem value="kg">kg</SegmentedControlItem>
            <SegmentedControlItem value="lb">lb</SegmentedControlItem>
          </SegmentedControl>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          RadioCardGroup (Selected, Default, Disabled)
        </h2>
        <RadioCardGroup<TimerMode>
          ariaLabel="Timer mode options"
          value="emom"
          onValueChange={() => {}}
          className="sm:grid-cols-3"
          options={[
            TIMER_MODE_OPTIONS[0],
            TIMER_MODE_OPTIONS[1],
            { ...TIMER_MODE_OPTIONS[2], disabled: true },
          ]}
        />
      </section>
    </div>
  ),
};

export const ToggleInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <SwitchWorkbenchDemo
      checked={true}
      disabled={false}
      label="Auto-sync Feeds"
      windowRange="12w"
      timerMode="amrap"
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const sw = canvas.getByRole('switch', { name: 'Auto-sync Feeds' });
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(sw);
    await expect(sw).toHaveAttribute('aria-checked', 'false');

    const cb = canvas.getByRole('checkbox', { name: 'Include warm-up blocks' });
    await expect(cb).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(cb);
    await expect(cb).toHaveAttribute('aria-checked', 'false');

    const emomRadio = canvas.getByRole('radio', { name: /EMOM/i });
    await userEvent.click(emomRadio);
    await expect(emomRadio).toHaveAttribute('aria-checked', 'true');
  },
};
