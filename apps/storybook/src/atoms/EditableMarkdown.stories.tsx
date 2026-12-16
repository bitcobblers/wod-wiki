import type { Meta, StoryObj } from '@storybook/react-vite';
import { EditableMarkdown } from '@/components/atoms/EditableMarkdown';

interface EditableMarkdownWorkbenchArgs {
  defaultValue: string;
  placeholder: string;
  hasError: boolean;
  disabled: boolean;
  rows: number;
}

const SAMPLE_WQL_JSON = `{
  "title": "Weekly Volume",
  "query": "FIND effort WHERE date >= -12w AGGREGATE sum(reps)"
}`;

const meta: Meta<typeof EditableMarkdown> = {
  title: '1. Atoms/EditableMarkdown',
  component: EditableMarkdown,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<EditableMarkdownWorkbenchArgs> = {
  args: {
    defaultValue: SAMPLE_WQL_JSON,
    placeholder: 'Paste Markdown or widget JSON...',
    hasError: false,
    disabled: false,
    rows: 6,
  },
  argTypes: {
    defaultValue: { control: 'text' },
    placeholder: { control: 'text' },
    hasError: { control: 'boolean' },
    disabled: { control: 'boolean' },
    rows: { control: { type: 'range', min: 3, max: 14, step: 1 } },
  },
  render: ({ defaultValue, placeholder, hasError, disabled, rows }) => (
    <div className="max-w-xl rounded-xl border border-border bg-card p-5 space-y-2">
      <label htmlFor="editable-markdown-workbench" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Widget Source
      </label>
      <EditableMarkdown
        id="editable-markdown-workbench"
        key={defaultValue}
        defaultValue={defaultValue}
        placeholder={placeholder}
        hasError={hasError}
        disabled={disabled}
        rows={rows}
      />
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-3xl grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="rounded-xl border border-border bg-card p-4 space-y-2">
        <label htmlFor="em-default" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Default
        </label>
        <EditableMarkdown id="em-default" defaultValue={SAMPLE_WQL_JSON} rows={5} />
      </div>
      <div className="rounded-xl border border-border bg-card p-4 space-y-2">
        <label htmlFor="em-error" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Error State
        </label>
        <EditableMarkdown
          id="em-error"
          hasError
          defaultValue={'{ "title": "Broken JSON", '}
          rows={5}
        />
      </div>
      <div className="rounded-xl border border-border bg-card p-4 space-y-2">
        <label htmlFor="em-placeholder" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Placeholder
        </label>
        <EditableMarkdown
          id="em-placeholder"
          placeholder="Write a Whiteboard block or widget config..."
          rows={4}
        />
      </div>
      <div className="rounded-xl border border-border bg-card p-4 space-y-2">
        <label htmlFor="em-disabled" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Disabled
        </label>
        <EditableMarkdown
          id="em-disabled"
          disabled
          defaultValue="Read-only feed note source"
          rows={4}
        />
      </div>
    </div>
  ),
};
