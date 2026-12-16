import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { RuntimeScenarioBuilder } from './RuntimeScenarioBuilder';

const meta: Meta<typeof RuntimeScenarioBuilder> = {
  title: '6. Engine Workbench/Runtime Scenarios',
  component: RuntimeScenarioBuilder,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    // Embedded Playground TimerStackView carries a `label-content-name-mismatch` on its clock Start/Pause button (Wave 2).
    a11y: { test: 'todo' },
  },
};
export default meta;

type Story = StoryObj<typeof RuntimeScenarioBuilder>;

/**
 * Interactive Runtime Scenario Builder:
 * Workflow-first stateless view for loading unified `.scenario.md` fixtures from
 * `packages/engine/tests/scenarios/`, stepping deterministically on
 * MockClock, scrubbing the timeline, and exporting unified `.scenario.md` specs.
 */
export const ScenarioBuilder: Story = {
  name: 'Scenario Builder (MockClock Stepper)',
  args: { initialPreset: 'emom-basic' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('runtime-scenario-builder')).toBeVisible();
    await expect(canvas.getByTestId('scenario-status-pill')).toHaveTextContent(/passed/);
    await expect(canvas.getByTestId('scenario-quick-copy-md')).toBeVisible();
  },
};

/**
 * Automated interaction regression covering stepping, assertion pinning,
 * unified `.scenario.md` preset switching, and modal open/close cycles.
 */
export const InteractiveStepperAndExport: Story = {
  tags: ['!dev'],
  args: { initialPreset: 'emom-basic' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('runtime-scenario-builder')).toBeVisible();

    // Reset and step interactively through all 3 EMOM rounds
    await userEvent.click(canvas.getByTestId('step-btn-reset'));
    await userEvent.click(canvas.getByTestId('step-btn-next'));
    await userEvent.click(canvas.getByTestId('step-btn-tick-60000'));
    await userEvent.click(canvas.getByTestId('step-btn-tick-60000'));
    await userEvent.click(canvas.getByTestId('step-btn-tick-60000'));
    await expect(canvas.getByTestId('filmstrip-step-2')).toBeVisible();

    // Open Pin assertions popover and pin all actuals
    await userEvent.click(canvas.getByTestId('pin-assertions-trigger'));
    await userEvent.click(canvas.getByTestId('pin-all-actuals'));
    await expect(canvas.getByTestId('scenario-status-pill')).toHaveTextContent(/0 failed/);

    // Switch to a unified .scenario.md preset with ## Queries and verify it loads cleanly
    const presetSelect = canvas.getByTestId('scenario-preset-select');
    await userEvent.selectOptions(presetSelect, 'emom-3-rounds-and-wql');
    await expect(canvas.getByTestId('scenario-capability-badge')).toHaveTextContent('queries');
    await expect(canvas.getByTestId('scenario-extra-sections')).toHaveTextContent('## Queries');
    await expect(canvas.getByTestId('scenario-status-pill')).toHaveTextContent(/0 failed/);

    // Open Parsed Metrics dialog and close it cleanly
    await userEvent.click(canvas.getByTestId('open-parsed-dialog'));
    const parsedDialog = canvas.getByTestId('parsed-metrics-dialog');
    await expect(parsedDialog).toBeVisible();
    await userEvent.click(within(parsedDialog).getByRole('button', { name: 'Close dialog' }));
    await expect(canvas.queryByTestId('parsed-metrics-dialog')).not.toBeInTheDocument();

    // Open Export .scenario.md dialog, verify unified markdown preview, and close cleanly
    await userEvent.click(canvas.getByTestId('open-export-dialog'));
    const exportDialog = canvas.getByTestId('export-markdown-dialog');
    await expect(canvas.getByTestId('scenario-markdown-preview')).toHaveTextContent('capability: queries');
    await expect(canvas.getByTestId('scenario-markdown-preview')).toHaveTextContent('## Queries');
    await userEvent.click(within(exportDialog).getByRole('button', { name: 'Close dialog' }));
    await expect(canvas.queryByTestId('export-markdown-dialog')).not.toBeInTheDocument();

    // Switch to a parse-only unified .scenario.md fixture (no ## Timeline) and verify graceful load
    await userEvent.selectOptions(presetSelect, 'amrap-with-units');
    await expect(canvas.getByTestId('scenario-capability-badge')).toHaveTextContent('language');
    await expect(canvas.getByTestId('scenario-parse-only-badge')).toBeVisible();
    await expect(canvas.getByTestId('scenario-extra-sections')).toHaveTextContent('## Expect Parse');
  },
};
