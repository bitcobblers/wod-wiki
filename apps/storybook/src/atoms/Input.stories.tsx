import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Label,
  Textarea,
} from '@bitcobblers/wod-wiki-ui/primitives';

interface InputWorkbenchArgs {
  label: string;
  placeholder: string;
  description: string;
  errorText: string;
  disabled: boolean;
  readOnly: boolean;
  multiline: boolean;
}

const meta: Meta<typeof Input> = {
  title: '1. Atoms/Input',
  component: Input,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<InputWorkbenchArgs> = {
  args: {
    label: 'Notebook Name',
    placeholder: 'e.g. Olympic Lifting Block',
    description: 'Appears in the L2 sidebar and feed metadata.',
    errorText: '',
    disabled: false,
    readOnly: false,
    multiline: false,
  },
  argTypes: {
    label: { control: 'text' },
    placeholder: { control: 'text' },
    description: { control: 'text' },
    errorText: {
      control: 'text',
      description: 'Non-empty string toggles invalid state and renders FieldError',
    },
    disabled: { control: 'boolean' },
    readOnly: { control: 'boolean' },
    multiline: {
      control: 'boolean',
      description: 'Switches between single-line Input and multi-line Textarea',
    },
  },
  render: ({ label, placeholder, description, errorText, disabled, readOnly, multiline }) => (
    <div className="max-w-md rounded-xl border border-border bg-card p-6 space-y-4">
      <Field name="notebookName" invalid={Boolean(errorText)} disabled={disabled}>
        <FieldLabel>{label}</FieldLabel>
        {multiline ? (
          <Textarea
            placeholder={placeholder}
            disabled={disabled}
            readOnly={readOnly}
            rows={3}
          />
        ) : (
          <Input
            placeholder={placeholder}
            disabled={disabled}
            readOnly={readOnly}
          />
        )}
        {description && <FieldDescription>{description}</FieldDescription>}
        {errorText && <FieldError>{errorText}</FieldError>}
      </Field>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-3xl grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Default &amp; Filled
        </h2>
        <Field name="title">
          <FieldLabel>Workout Title</FieldLabel>
          <Input defaultValue="Fran" />
          <FieldDescription>21-15-9 Thrusters &amp; Pull-ups</FieldDescription>
        </Field>
      </div>

      <div className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Placeholder (16px Mobile Floor)
        </h2>
        <Field name="search">
          <FieldLabel>Filter Notes</FieldLabel>
          <Input placeholder="Search by movement or tag..." className="max-lg:text-base" />
          <FieldDescription>Prevents iOS Safari auto-zoom below 1024px.</FieldDescription>
        </Field>
      </div>

      <div className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Invalid / Error
        </h2>
        <Field name="slug" invalid>
          <FieldLabel>Feed Slug</FieldLabel>
          <Input defaultValue="Invalid Slug!" />
          <FieldError>Slug must contain only lowercase letters, digits, and hyphens.</FieldError>
        </Field>
      </div>

      <div className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Disabled
        </h2>
        <Field name="readonlyFeed" disabled>
          <FieldLabel>Subscribed Feed Source</FieldLabel>
          <Input defaultValue="https://wod.wiki/feeds/crossfit" disabled />
          <FieldDescription>Managed by remote feed sync.</FieldDescription>
        </Field>
      </div>

      <div className="rounded-xl border border-border bg-card p-5 space-y-3 sm:col-span-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Textarea &amp; Standalone Label
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field name="coachingNotes">
            <FieldLabel>Coaching Notes</FieldLabel>
            <Textarea
              defaultValue="Keep elbows high on thrusters; break pull-ups early."
              rows={3}
            />
          </Field>
          <div className="space-y-1.5">
            <Label htmlFor="standalone-rpe-input">Target RPE (1–10)</Label>
            <Input id="standalone-rpe-input" type="number" min={1} max={10} defaultValue="8" />
          </div>
        </div>
      </div>
    </div>
  ),
};

export const TypingInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-md rounded-xl border border-border bg-card p-6">
      <Field name="notebookName">
        <FieldLabel>Notebook Name</FieldLabel>
        <Input placeholder="e.g. Olympic Lifting Block" />
        <FieldDescription>Appears in the L2 sidebar and feed metadata.</FieldDescription>
      </Field>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('textbox', { name: 'Notebook Name' });
    await userEvent.type(input, 'Summer Cycle');
    await expect(input).toHaveValue('Summer Cycle');
  },
};
