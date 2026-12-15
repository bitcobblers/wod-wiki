import type { Meta, StoryObj } from '@storybook/react-vite';
import { Check, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
  Field,
  FieldLabel,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@bitcobblers/wod-wiki-ui/primitives';

const MOVEMENTS = [
  { value: 'thruster', label: 'Thruster' },
  { value: 'pullup', label: 'Pull-up' },
  { value: 'clean-and-jerk', label: 'Clean & Jerk' },
  { value: 'kettlebell-swing', label: 'Kettlebell Swing' },
  { value: 'box-jump', label: 'Box Jump' },
  { value: 'row', label: 'Row (Erg)' },
] as const;

interface SelectWorkbenchArgs {
  placeholder: string;
  disabled: boolean;
  defaultUnit: 'kg' | 'lb' | 'none';
}

function SelectWorkbenchDemo({ placeholder, disabled, defaultUnit }: SelectWorkbenchArgs) {
  const [unit, setUnit] = useState<string | null>(defaultUnit === 'none' ? null : defaultUnit);
  const [lastAction, setLastAction] = useState<string>('None');

  return (
    <div className="max-w-2xl rounded-xl border border-border bg-card p-6 space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field disabled={disabled}>
          <FieldLabel>Load Unit (Select)</FieldLabel>
          <Select
            key={defaultUnit}
            value={unit}
            onValueChange={setUnit}
            disabled={disabled}
          >
            <SelectTrigger>
              <SelectValue placeholder={placeholder} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="kg">Kilograms (kg)</SelectItem>
              <SelectItem value="lb">Pounds (lb)</SelectItem>
            </SelectContent>
          </Select>
        </Field>

        <Combobox disabled={disabled}>
          <div className="space-y-1.5">
            <ComboboxLabel className="text-sm font-medium text-foreground">
              Movement (Combobox)
            </ComboboxLabel>
            <div className="flex items-center gap-1">
              <ComboboxInput placeholder="Search movements..." />
              <ComboboxTrigger aria-label="Show movements">
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </ComboboxTrigger>
            </div>
          </div>
          <ComboboxContent>
            <ComboboxEmpty>No matching movement.</ComboboxEmpty>
            <ComboboxList>
              {MOVEMENTS.map((movement) => (
                <ComboboxItem
                  key={movement.value}
                  value={movement.value}
                  label={movement.label}
                >
                  {movement.label}
                  <ComboboxItemIndicator>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </ComboboxItemIndicator>
                </ComboboxItem>
              ))}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <Menu>
          <MenuTrigger disabled={disabled}>Note Actions (Menu)</MenuTrigger>
          <MenuContent>
            <MenuItem value="duplicate" onSelect={() => setLastAction('Duplicate note')}>
              Duplicate note
            </MenuItem>
            <MenuItem value="export" onSelect={() => setLastAction('Export Markdown')}>
              Export Markdown
            </MenuItem>
            <MenuSeparator />
            <MenuItem value="archive" onSelect={() => setLastAction('Archive')}>
              Archive
            </MenuItem>
          </MenuContent>
        </Menu>
        <span className="font-mono text-xs text-muted-foreground">
          unit={unit ?? 'null'} · action={lastAction}
        </span>
      </div>
    </div>
  );
}

const meta: Meta<typeof Select> = {
  title: '1. Atoms/Select',
  component: Select,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<SelectWorkbenchArgs> = {
  args: {
    placeholder: 'Choose unit...',
    disabled: false,
    defaultUnit: 'kg',
  },
  argTypes: {
    placeholder: { control: 'text' },
    disabled: { control: 'boolean' },
    defaultUnit: {
      control: 'inline-radio',
      options: ['kg', 'lb', 'none'],
      description: 'Initial Select value (use "none" to preview placeholder)',
    },
  },
  render: (args) => <SelectWorkbenchDemo {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-4xl grid grid-cols-1 gap-4 md:grid-cols-3">
      <section className="rounded-xl border border-border bg-card p-5 space-y-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Select States
        </h2>
        <Field>
          <FieldLabel>Selected</FieldLabel>
          <Select defaultValue="kg">
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="kg">Kilograms (kg)</SelectItem>
              <SelectItem value="lb">Pounds (lb)</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel>Placeholder</FieldLabel>
          <Select>
            <SelectTrigger>
              <SelectValue placeholder="Pick time cap..." />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="10m">10:00 Cap</SelectItem>
              <SelectItem value="20m">20:00 Cap</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field disabled>
          <FieldLabel>Disabled</FieldLabel>
          <Select defaultValue="lb" disabled>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="lb">Pounds (lb)</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Searchable Combobox
        </h2>
        <Combobox>
          <div className="space-y-1.5">
            <ComboboxLabel className="text-sm font-medium text-foreground">
              Primary Movement
            </ComboboxLabel>
            <div className="flex items-center gap-1">
              <ComboboxInput placeholder="Type e.g. thruster..." />
              <ComboboxTrigger aria-label="Toggle movement list">
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </ComboboxTrigger>
            </div>
          </div>
          <ComboboxContent>
            <ComboboxEmpty>No movements match.</ComboboxEmpty>
            <ComboboxList>
              {MOVEMENTS.map((movement) => (
                <ComboboxItem
                  key={movement.value}
                  value={movement.value}
                  label={movement.label}
                >
                  {movement.label}
                </ComboboxItem>
              ))}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Action Menu
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Menu>
            <MenuTrigger>Note Actions</MenuTrigger>
            <MenuContent>
              <MenuItem value="duplicate">Duplicate note</MenuItem>
              <MenuItem value="export">Export Markdown</MenuItem>
              <MenuSeparator />
              <MenuItem value="archive">Archive</MenuItem>
            </MenuContent>
          </Menu>
          <Menu>
            <MenuTrigger disabled>Disabled Menu</MenuTrigger>
            <MenuContent>
              <MenuItem value="noop">Unavailable</MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </section>
    </div>
  ),
};

export const SelectAndMenuInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <SelectWorkbenchDemo placeholder="Choose unit..." disabled={false} defaultUnit="kg" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const selectTrigger = canvas.getByRole('combobox', { name: 'Load Unit (Select)' });
    await userEvent.click(selectTrigger);
    const lbOption = await within(document.body).findByRole('option', { name: 'Pounds (lb)' });
    await userEvent.click(lbOption);
    await expect(canvas.getByText(/unit=lb/)).toBeVisible();

    const menuTrigger = canvas.getByRole('button', { name: 'Note Actions (Menu)' });
    await userEvent.click(menuTrigger);
    const dupItem = await within(document.body).findByRole('menuitem', { name: 'Duplicate note' });
    await userEvent.click(dupItem);
    await expect(canvas.getByText(/action=Duplicate note/)).toBeVisible();
  },
};
