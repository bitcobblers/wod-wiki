import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { RuntimeScenarioBuilder } from './RuntimeScenarioBuilder';

const meta: Meta<typeof RuntimeScenarioBuilder> = {
  title: 'Workbench/Runtime Scenarios',
  component: RuntimeScenarioBuilder,
  parameters: { layout: 'fullscreen' },
};
export default meta;

type BuilderStory = StoryObj<typeof RuntimeScenarioBuilder>;

/**
 * Interactive Runtime Scenario Builder:
 * Workflow-first view for editing Whiteboard Script, stepping deterministically on
 * MockClock, scrubbing the timeline, and exporting directly to
 * `packages/lang/tests/fixtures/runtime/*.md` (where each `.md` file automatically
 * becomes its own story under `Workbench/Runtime Scenarios/Fixtures`).
 */
export const ScenarioBuilder: BuilderStory = {
  name: 'Scenario Builder (MockClock Stepper)',
  args: { initialPreset: 'emom-basic' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('runtime-scenario-builder')).toBeVisible();
    await expect(canvas.getByTestId('scenario-status-pill')).toHaveTextContent(/passed/);

    // Reset and step interactively
    await userEvent.click(canvas.getByTestId('step-btn-reset'));
    await userEvent.click(canvas.getByTestId('step-btn-next'));
    await userEvent.click(canvas.getByTestId('step-btn-tick-60000'));
    await expect(canvas.getByTestId('filmstrip-step-2')).toBeVisible();

    // Open Pin assertions popover and pin all actuals
    await userEvent.click(canvas.getByTestId('pin-assertions-trigger'));
    await userEvent.click(canvas.getByTestId('pin-all-actuals'));
    await expect(canvas.getByTestId('scenario-status-pill')).toHaveTextContent(/0 failed/);

    // Open Parsed Metrics dialog and close it
    await userEvent.click(canvas.getByTestId('open-parsed-dialog'));
    await expect(canvas.getByTestId('parsed-metrics-dialog')).toBeVisible();
    await userEvent.keyboard('{Escape}');

    // Open Export .md dialog and verify markdown preview is rendered
    await userEvent.click(canvas.getByTestId('open-export-dialog'));
    await expect(canvas.getByTestId('scenario-markdown-preview')).toBeVisible();
    await userEvent.keyboard('{Escape}');
  },
};
