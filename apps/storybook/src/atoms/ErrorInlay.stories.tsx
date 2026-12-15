import type { Meta, StoryObj } from '@storybook/react-vite';
import { ErrorInlay, type ErrorInlayProps } from '@/components/atoms/ErrorInlay';

const meta: Meta<typeof ErrorInlay> = {
  title: '1. Atoms/ErrorInlay',
  component: ErrorInlay,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<ErrorInlayProps> = {
  args: {
    message: 'Unexpected token } in JSON at position 48',
  },
  argTypes: {
    message: {
      control: 'text',
      description: 'Monospace diagnostic message displayed inside the alert inlay',
    },
  },
  render: (args) => (
    <div className="max-w-xl rounded-xl border border-border bg-card p-5">
      <ErrorInlay {...args} />
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-2xl rounded-xl border border-border bg-card p-5 space-y-4">
      <div className="space-y-1">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Short Syntax Error
        </h2>
        <ErrorInlay message="Unexpected end of JSON input" />
      </div>
      <div className="space-y-1">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Schema Validation Error
        </h2>
        <ErrorInlay message='Missing required field "query" in wql-timeseries widget configuration.' />
      </div>
      <div className="space-y-1">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Long Wrapping Diagnostic
        </h2>
        <ErrorInlay message="WQL syntax error at line 2, col 18: expected metric aggregation function (sum, avg, max, count) after AGGREGATE keyword." />
      </div>
    </div>
  ),
};
