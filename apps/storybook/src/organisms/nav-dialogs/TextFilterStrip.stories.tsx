import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { expect, userEvent, within } from 'storybook/test';
import {
  TextFilterStrip,
  TEXT_FILTER_NAVIGATION_EVENT,
  type TextFilterNavigationDetail,
} from '@app/views/queriable-list/TextFilterStrip';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface TextFilterStripWorkbenchArgs {
  paramName: 'q' | 'filter' | 'search';
  placeholder: string;
  initialQuery: string;
  navigationScope: string;
}

function TextFilterStripHarness({
  paramName,
  placeholder,
  initialQuery,
  navigationScope,
}: TextFilterStripWorkbenchArgs) {
  const [liveValue, setLiveValue] = useState(initialQuery);
  const [lastNavKey, setLastNavKey] = useState<string>('none');

  useEffect(() => {
    setLiveValue(initialQuery);
  }, [initialQuery, paramName]);

  useEffect(() => {
    const onNav = (event: Event) => {
      const detail = (event as CustomEvent<TextFilterNavigationDetail>).detail;
      if (detail.scopeId === (navigationScope || paramName)) {
        setLastNavKey(detail.key);
      }
    };
    window.addEventListener(TEXT_FILTER_NAVIGATION_EVENT, onNav);
    return () => window.removeEventListener(TEXT_FILTER_NAVIGATION_EVENT, onNav);
  }, [navigationScope, paramName]);

  return (
    <NuqsTestingAdapter
      key={`${paramName}-${initialQuery}`}
      hasMemory
      searchParams={initialQuery ? { [paramName]: initialQuery } : undefined}
      onUrlUpdate={(event) => {
        setLiveValue(event.searchParams.get(paramName) ?? '');
      }}
    >
      <WorkbenchStage
        title="TextFilterStrip"
        description='URL-synchronized search strip backed by nuqs. Pressing "/" focuses the field; Arrow keys and Enter emit scoped keyboard navigation events.'
        footer={
          <StateBar
            items={[
              { label: 'param', value: `?${paramName}=` },
              { label: 'value', value: liveValue || '(empty)', tone: liveValue ? 'primary' : 'default' },
              { label: 'lastNavKey', value: lastNavKey },
            ]}
          />
        }
      >
        <div className="rounded-lg border border-border bg-background pt-3">
          <TextFilterStrip
            paramName={paramName}
            placeholder={placeholder}
            navigationScope={navigationScope}
            inputTestId="workbench-text-filter-input"
          />
        </div>
      </WorkbenchStage>
    </NuqsTestingAdapter>
  );
}

const meta: Meta<typeof TextFilterStrip> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/TextFilterStrip',
  component: TextFilterStrip,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<TextFilterStripWorkbenchArgs> = {
  args: {
    paramName: 'q',
    placeholder: 'Filter workouts, movements, or YYYY-MM dates…',
    initialQuery: '',
    navigationScope: 'workbench-list',
  },
  argTypes: {
    paramName: {
      control: 'inline-radio',
      options: ['q', 'filter', 'search'],
      description: 'URL query parameter read and written via nuqs',
    },
    placeholder: { control: 'text' },
    initialQuery: { control: 'text', description: 'Seeds the URL query parameter on mount' },
    navigationScope: { control: 'text', description: 'Scope ID attached to arrow/Enter CustomEvents' },
  },
  render: (args) => <TextFilterStripHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByTestId('workbench-text-filter-input');
    await userEvent.type(input, 'Fran{ArrowDown}');
    await expect(input).toHaveValue('Fran');
    await expect(canvas.getByTestId('workbench-state-bar')).toHaveTextContent('ArrowDown');
    const clearBtn = canvas.getByRole('button', { name: 'Clear' });
    await userEvent.click(clearBtn);
    await expect(input).toHaveValue('');
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="TextFilterStrip States"
      description="Empty placeholder, pre-populated query with Clear affordance, and custom paramName."
      columns={1}
    >
      <MatrixCell label="Empty Default" meta='paramName="q"' align="stretch">
        <NuqsTestingAdapter hasMemory>
          <div className="rounded-lg border border-border bg-background pt-3">
            <TextFilterStrip placeholder="Search workouts…" />
          </div>
        </NuqsTestingAdapter>
      </MatrixCell>

      <MatrixCell label="Populated Query (Clear Button Active)" meta='?q=kettlebell' align="stretch">
        <NuqsTestingAdapter hasMemory searchParams={{ q: 'kettlebell' }}>
          <div className="rounded-lg border border-border bg-background pt-3">
            <TextFilterStrip placeholder="Search workouts…" />
          </div>
        </NuqsTestingAdapter>
      </MatrixCell>

      <MatrixCell label="Custom Parameter & Placeholder" meta='paramName="filter"' align="stretch">
        <NuqsTestingAdapter hasMemory searchParams={{ filter: '2026-10' }}>
          <div className="rounded-lg border border-border bg-background pt-3">
            <TextFilterStrip
              paramName="filter"
              placeholder="Filter by date or discipline…"
              navigationScope="matrix-custom"
            />
          </div>
        </NuqsTestingAdapter>
      </MatrixCell>
    </VariantMatrix>
  ),
};
