import { useCallback, useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { isFindQuery, type AnyParsedQuery } from '@bitcobblers/wod-wiki-engine';
import type { WqlExecutor } from '@bitcobblers/wod-wiki-ui';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { PaletteShell } from '@/components/organisms/command-palette/PaletteShell';
import { usePaletteStore } from '@/components/organisms/command-palette/palette-store';
import type { PaletteDataSource, PaletteItem } from '@/components/organisms/command-palette/palette-types';
import { TEST_IDS } from '@/lib/testIds';
import { buildServiceForJournal, JOURNALS } from '../../gallery/journals';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

const journalService = buildServiceForJournal(JOURNALS.crossfit);

const liveExecute: WqlExecutor = async (ast: AnyParsedQuery) => {
  if (isFindQuery(ast)) return journalService.runFind(ast);
  return journalService.runQuery(ast.raw);
};

const SAMPLE_ITEMS: PaletteItem[] = [
  { id: 'note-fran', label: 'Morning Benchmark — Fran', sublabel: 'Journal · 21-15-9 Thrusters & Pull-ups', category: 'Journal', type: 'journal-entry' },
  { id: 'note-helen', label: 'Helen', sublabel: 'CrossFit Girls · 3 Rounds For Time', category: 'Notebooks', type: 'workout' },
  { id: 'note-murph', label: 'Murph', sublabel: 'CrossFit Heroes · 1 Mile + 100/200/300 + 1 Mile', category: 'Notebooks', type: 'workout' },
  { id: 'cmd-new-journal', label: 'New Journal Entry', sublabel: 'Create today’s workout note', category: 'Actions', type: 'action' },
  { id: 'cmd-open-timer', label: 'Open Fullscreen Timer', sublabel: 'Launch active workout clock', category: 'Actions', type: 'action' },
];

const DEMO_SOURCE: PaletteDataSource = {
  id: 'demo-source',
  label: 'Workouts & Commands',
  search: (query) => {
    const q = query.trim().toLowerCase();
    if (!q || q.startsWith(':')) return SAMPLE_ITEMS;
    return SAMPLE_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.sublabel?.toLowerCase().includes(q) ?? false),
    );
  },
};

type PaletteMode = 'command-search' | 'wql-composer' | 'find-scoped' | 'filter-sheet';

interface PaletteShellWorkbenchArgs {
  mode: PaletteMode;
  placeholder: string;
  initialQuery: string;
  showDiagnostics: boolean;
  includeSettingsSlot: boolean;
}

function openPaletteForMode(
  mode: PaletteMode,
  options: {
    placeholder: string;
    initialQuery: string;
    showDiagnostics: boolean;
    includeSettingsSlot: boolean;
    onApplied: (wql: string) => void;
    onResolved: (summary: string) => void;
  },
) {
  const settingsSlot = options.includeSettingsSlot
    ? {
        label: 'Query defaults',
        panel: (
          <div className="space-y-1 text-xs text-muted-foreground">
            <p className="font-semibold text-foreground">Surface Query Defaults</p>
            <p>Scope favorites: journal, crossfit-girls, crossfit-heroes.</p>
          </div>
        ),
      }
    : undefined;

  const request =
    mode === 'command-search'
      ? {
          placeholder: options.placeholder,
          initialQuery: options.initialQuery,
          sources: [DEMO_SOURCE],
        }
      : mode === 'wql-composer'
        ? {
            placeholder: options.placeholder,
            wql: {
              initialQuery: options.initialQuery || ':note{tags:benchmark} last 8w',
              execute: liveExecute,
              showDiagnostics: options.showDiagnostics,
              preferredChoices: ['journal', 'crossfit-girls'],
              onApply: options.onApplied,
              settings: settingsSlot,
            },
            sources: [DEMO_SOURCE],
          }
        : mode === 'find-scoped'
          ? {
              placeholder: options.placeholder,
              wql: {
                initialQuery: options.initialQuery || ':note{source:journal}',
                defaultMode: 'find' as const,
                scopeLabel: 'in Workout Journal',
                execute: liveExecute,
                showDiagnostics: options.showDiagnostics,
                onApply: options.onApplied,
                settings: settingsSlot,
              },
              sources: [DEMO_SOURCE],
            }
          : {
              placeholder: options.placeholder,
              wql: {
                initialQuery: options.initialQuery || ':note{source:journal} last 4w',
                execute: liveExecute,
                showDiagnostics: options.showDiagnostics,
                hideResults: true,
                onApply: options.onApplied,
                settings: settingsSlot,
              },
              sources: [DEMO_SOURCE],
            };

  void usePaletteStore.getState().open(request).then((res) => {
    if (res.dismissed) {
      options.onResolved('dismissed');
    } else {
      options.onResolved(`selected:${res.item.label}`);
    }
  });
}

function PaletteShellHarness({
  mode,
  placeholder,
  initialQuery,
  showDiagnostics,
  includeSettingsSlot,
}: PaletteShellWorkbenchArgs) {
  const isOpen = usePaletteStore((s) => s.isOpen);
  const [lastOutcome, setLastOutcome] = useState('idle');
  const [lastAppliedWql, setLastAppliedWql] = useState('—');

  useEffect(() => () => {
    usePaletteStore.getState()._dismiss();
  }, []);

  const launch = useCallback(() => {
    openPaletteForMode(mode, {
      placeholder,
      initialQuery,
      showDiagnostics,
      includeSettingsSlot,
      onApplied: (wql) => setLastAppliedWql(wql),
      onResolved: (summary) => setLastOutcome(summary),
    });
  }, [mode, placeholder, initialQuery, showDiagnostics, includeSettingsSlot]);

  return (
    <WorkbenchStage
      title="PaletteShell"
      description="Imperative app-wide command palette driven by usePaletteStore(). Supports plain command search, embedded WqlComposer, scoped Find mode, and dedicated Filter Sheet mode."
      footer={
        <StateBar
          items={[
            { label: 'mode', value: mode, tone: 'primary' },
            { label: 'isOpen', value: String(isOpen) },
            { label: 'lastOutcome', value: lastOutcome },
            { label: 'lastAppliedWql', value: lastAppliedWql },
          ]}
        />
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" onClick={launch} data-testid="launch-palette-btn">
          Open Palette ({mode})
        </Button>
        <span className="text-xs text-muted-foreground">
          Adjust Controls to switch between Command Search, WQL Composer, Scoped Find, and Filter Sheet modes.
        </span>
      </div>
      <PaletteShell />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof PaletteShell> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/PaletteShell',
  component: PaletteShell,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <MemoryRouter initialEntries={['/journal']}>
        <Story />
      </MemoryRouter>
    ),
  ],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<PaletteShellWorkbenchArgs> = {
  args: {
    mode: 'wql-composer',
    placeholder: 'Search workouts, notebooks, or commands…',
    initialQuery: ':note{tags:benchmark} last 8w',
    showDiagnostics: true,
    includeSettingsSlot: true,
  },
  argTypes: {
    mode: {
      control: 'select',
      options: ['command-search', 'wql-composer', 'find-scoped', 'filter-sheet'],
      description: 'Palette request configuration opened via usePaletteStore',
    },
    placeholder: { control: 'text' },
    initialQuery: { control: 'text' },
    showDiagnostics: { control: 'boolean' },
    includeSettingsSlot: { control: 'boolean' },
  },
  render: (args) => <PaletteShellHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByTestId('launch-palette-btn'));
    await waitFor(async () => {
      await expect(body.getByTestId(TEST_IDS.PALETTE_MODE)).toBeVisible();
    });
    const cancelBtn = body.getByTestId(TEST_IDS.PALETTE_CANCEL);
    await userEvent.click(cancelBtn);
    await waitFor(async () => {
      await expect(body.queryByTestId(TEST_IDS.PALETTE_MODE)).not.toBeInTheDocument();
    });
  },
};

function PaletteMatrixLauncher() {
  const [lastResult, setLastResult] = useState('Click any card to open PaletteShell in that mode');

  useEffect(() => () => {
    usePaletteStore.getState()._dismiss();
  }, []);

  const launchMode = (mode: PaletteMode, initialQuery: string) => {
    openPaletteForMode(mode, {
      placeholder: 'Search workouts, tags, or commands…',
      initialQuery,
      showDiagnostics: true,
      includeSettingsSlot: mode === 'wql-composer',
      onApplied: (wql) => setLastResult(`Applied: ${wql}`),
      onResolved: (summary) => setLastResult(`${mode} -> ${summary}`),
    });
  };

  return (
    <>
      <VariantMatrix
        title="PaletteShell Request Modes"
        description={lastResult}
        columns={2}
      >
        <MatrixCell label="Command Search" meta="request.wql = undefined">
          <p className="w-full text-xs text-muted-foreground">
            Plain fuzzy search over pluggable PaletteDataSource lists with keyboard selection.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => launchMode('command-search', '')}>
            Open Command Search
          </Button>
        </MatrixCell>

        <MatrixCell label="WQL Composer Mode" meta="WqlComposer + Apply/Cancel footer">
          <p className="w-full text-xs text-muted-foreground">
            Embeds WqlComposer with live stage counts, settings toggle, and sticky Apply footer.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => launchMode('wql-composer', ':note{tags:benchmark} last 8w')}
          >
            Open WQL Composer
          </Button>
        </MatrixCell>

        <MatrixCell label="Scoped Find Mode" meta="defaultMode='find' + scope chip">
          <p className="w-full text-xs text-muted-foreground">
            Starts in plain Find input while preserving a dismissible route-scope pill.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => launchMode('find-scoped', ':note{source:journal}')}
          >
            Open Scoped Find
          </Button>
        </MatrixCell>

        <MatrixCell label="Dedicated Filter Sheet" meta="hideResults=true">
          <p className="w-full text-xs text-muted-foreground">
            Hides the results list so WQL editing owns the entire sheet body.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => launchMode('filter-sheet', ':note{source:journal} last 4w')}
          >
            Open Filter Sheet
          </Button>
        </MatrixCell>
      </VariantMatrix>
      <PaletteShell />
    </>
  );
}

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <PaletteMatrixLauncher />,
};
