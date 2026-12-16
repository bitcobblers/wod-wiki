import React, { useLayoutEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { startCompletion } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import { NoteEditor } from '@/components/organisms/editor/NoteEditor';
import { TEST_IDS } from '@/lib/testIds';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from './testing/workbench';

const WORKOUT_DOC = [
  '---',
  'title: Kettlebell Conditioning',
  'metrics.effort: kettlebell-swing',
  '---',
  '',
  '# Kettlebell Conditioning',
  '',
  'Pair this with [[Benchmark Day]] when tracking weekly power output #conditioning.',
  '',
  '```time',
  '(3)',
  '  10:00 15 Kettlebell Swing @24kg',
  '  *1:00 Rest',
  '```',
  '',
].join('\n');

const REPAIR_DOC = [
  '# Syntax Repair Sample',
  '',
  '```time',
  '21-15-9 Kettlebell Swing @24kg',
  ':rest',
  '```',
  '',
].join('\n');

const PROSE_DOC = [
  '# Conditioning Notes',
  '',
  'See [[',
  'Try typing # for inline tags without affecting Markdown headings.',
  '',
  '```time',
  '10:00 EMOM',
  '  [:rest]',
  '```',
  '',
].join('\n');

function StoryEditorHarness({
  initialDoc,
  testId,
  theme = 'light',
  defaultDrawerOpen = false,
  drawerLayout = 'docked-right',
  onViewReady,
}: {
  initialDoc: string;
  testId: string;
  theme?: 'light' | 'dark';
  defaultDrawerOpen?: boolean;
  drawerLayout?: 'docked-right' | 'inline';
  onViewReady?: (view: EditorView) => void;
}) {
  const [doc, setDoc] = useState(initialDoc);
  return (
    <div
      data-testid={testId}
      className="rounded-xl border border-border bg-background p-4 text-foreground max-w-5xl mx-auto"
    >
      <NoteEditor
        value={doc}
        onChange={setDoc}
        theme={theme}
        enablePreview
        enableLinting
        defaultInspectorDrawerOpen={defaultDrawerOpen}
        inspectorDrawerLayout={drawerLayout}
        onViewCreated={onViewReady}
      />
    </div>
  );
}

function MobileFrame({
  children,
}: {
  children: React.ReactNode;
}) {
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const orig = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes('max-width'),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
    setReady(true);
    return () => {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: orig,
      });
    };
  }, []);

  return (
    <div className="mx-auto w-[390px] max-w-full min-h-[760px] rounded-2xl border border-border bg-background overflow-hidden">
      {ready ? children : null}
    </div>
  );
}

function getEditorView(root: HTMLElement): EditorView {
  const host = (root.querySelector('.cm-note-editor') ?? root.querySelector('.cm-editor')) as {
    __codemirrorView?: EditorView;
  } | null;
  if (host?.__codemirrorView) return host.__codemirrorView;
  const cm = root.querySelector('.cm-editor') as { __codemirrorView?: EditorView } | null;
  if (!cm?.__codemirrorView) throw new Error('CodeMirror EditorView not found on story host');
  return cm.__codemirrorView;
}

interface SyntaxEditorStoryArgs {
  initialDoc: string;
  defaultDrawerOpen: boolean;
  drawerLayout: 'docked-right' | 'inline';
  enablePreview: boolean;
  enableLinting: boolean;
}

const meta: Meta<SyntaxEditorStoryArgs> = {
  title: '3. Organisms/Editor & Authoring/WhiteboardSyntaxEditor',
  component: NoteEditor as unknown as React.ComponentType<SyntaxEditorStoryArgs>,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'populatedJournal',
  },
  args: {
    initialDoc: WORKOUT_DOC,
    defaultDrawerOpen: false,
    drawerLayout: 'inline',
    enablePreview: true,
    enableLinting: true,
  },
  argTypes: {
    initialDoc: {
      control: 'text',
      description: 'Markdown note content containing ```time or ```log workout fences',
    },
    defaultDrawerOpen: {
      control: 'boolean',
      description: 'Open the Whiteboard Inspector drawer on mount',
    },
    drawerLayout: {
      control: 'inline-radio',
      options: ['inline', 'docked-right'],
      description: 'Inspector drawer docking strategy',
    },
    enablePreview: {
      control: 'boolean',
      description: 'Enable inline block previews and token inspection',
    },
    enableLinting: {
      control: 'boolean',
      description: 'Enable syntax diagnostics and quick-fix markers',
    },
  },
};

export default meta;
type Story = StoryObj<SyntaxEditorStoryArgs>;

function ConfigurableSyntaxWorkbench({
  initialDoc,
  defaultDrawerOpen,
  drawerLayout,
  enablePreview,
  enableLinting,
  theme,
}: SyntaxEditorStoryArgs & { theme: 'light' | 'dark' }) {
  const [doc, setDoc] = useState(initialDoc);
  return (
    <WorkbenchStage
      title="Whiteboard Syntax Editor"
      description="Interactive CodeMirror 6 workout authoring with anchored token strip, inspector drawer, and inline diagnostics."
      maxWidth="xl"
      footer={
        <StateBar
          items={[
            { label: 'Drawer', value: defaultDrawerOpen ? drawerLayout : 'closed', tone: defaultDrawerOpen ? 'primary' : 'default' },
            { label: 'Preview', value: enablePreview ? 'on' : 'off' },
            { label: 'Linting', value: enableLinting ? 'on' : 'off' },
            { label: 'Chars', value: doc.length },
          ]}
        />
      }
    >
      <NoteEditor
        value={doc}
        onChange={setDoc}
        theme={theme}
        enablePreview={enablePreview}
        enableLinting={enableLinting}
        defaultInspectorDrawerOpen={defaultDrawerOpen}
        inspectorDrawerLayout={drawerLayout}
      />
    </WorkbenchStage>
  );
}

export const Workbench: Story = {
  render: (args, { globals }) => (
    <ConfigurableSyntaxWorkbench
      key={`${args.defaultDrawerOpen}-${args.drawerLayout}-${args.enablePreview}-${args.enableLinting}-${args.initialDoc.length}`}
      {...args}
      theme={globals?.theme === 'dark' ? 'dark' : 'light'}
    />
  ),
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: (_args, { globals }) => {
    const theme = globals?.theme === 'dark' ? 'dark' : 'light';
    return (
      <VariantMatrix
        title="Whiteboard Syntax Editor Configurations"
        description="Anchored token strip, inline inspector drawer, and inline syntax lint repair side by side."
        columns={2}
      >
        <MatrixCell label="Anchored Token Strip" meta='defaultDrawerOpen={false}' align="stretch">
          <StoryEditorHarness testId="wb-matrix-strip" initialDoc={WORKOUT_DOC} theme={theme} />
        </MatrixCell>
        <MatrixCell label="Inline Inspector Drawer" meta='drawerLayout="inline"' align="stretch">
          <StoryEditorHarness
            testId="wb-matrix-drawer"
            initialDoc={WORKOUT_DOC}
            theme={theme}
            defaultDrawerOpen
            drawerLayout="inline"
          />
        </MatrixCell>
        <MatrixCell label="Syntax Lint & Quick-Fix Surface" meta="REPAIR_DOC" align="stretch" className="md:col-span-2">
          <StoryEditorHarness testId="wb-matrix-repair" initialDoc={REPAIR_DOC} theme={theme} />
        </MatrixCell>
      </VariantMatrix>
    );
  },
};

export const OptionAAnchoredInspector: Story = {
  name: 'Option A: Anchored Token Strip & Popover',
  tags: ['!dev'],
  render: (_args, { globals }) => (
    <StoryEditorHarness
      testId="wb-option-a-story"
      initialDoc={WORKOUT_DOC}
      theme={globals?.theme === 'dark' ? 'dark' : 'light'}
    />
  ),
  play: async ({ canvasElement }) => {
    const root = canvasElement.querySelector<HTMLElement>('[data-testid="wb-option-a-story"]')!;
    await waitFor(() => expect(root.querySelector('.cm-content')).toBeVisible());
    const view = getEditorView(root);

    const pos = WORKOUT_DOC.indexOf('10:00') + 2;
    view.dispatch({ selection: { anchor: pos } });
    view.focus();

    const strip = await within(root).findByTestId(TEST_IDS.EDITOR_TOKEN_STRIP);
    const firstChip = strip.querySelector<HTMLButtonElement>('button[data-inspector-trigger="true"]');
    await expect(firstChip).toBeTruthy();

    await userEvent.click(firstChip!);
    const popover = await within(root).findByTestId(TEST_IDS.EDITOR_INSPECTOR_POPOVER);
    await expect(popover).toBeVisible();

    const restBtn = await within(popover).findByRole('button', { name: /Rest \(\*1:00\)/i });
    await userEvent.click(restBtn);
    await waitFor(() => {
      expect(view.state.doc.toString()).toContain('*10:00');
    });
  },
};

export const OptionBInspectorDrawer: Story = {
  name: 'Option B: Docked Right Inspector Drawer & Block Timeline',
  tags: ['!dev'],
  render: (_args, { globals }) => (
    <StoryEditorHarness
      testId="wb-option-b-story"
      initialDoc={WORKOUT_DOC}
      theme={globals?.theme === 'dark' ? 'dark' : 'light'}
      defaultDrawerOpen
      drawerLayout="inline"
    />
  ),
  play: async ({ canvasElement }) => {
    const root = canvasElement.querySelector<HTMLElement>('[data-testid="wb-option-b-story"]')!;
    await waitFor(() => expect(root.querySelector('.cm-content')).toBeVisible());
    const view = getEditorView(root);

    const pos = WORKOUT_DOC.indexOf('@24kg') + 1;
    view.dispatch({ selection: { anchor: pos } });
    view.focus();

    const drawer = await within(root).findByTestId(TEST_IDS.EDITOR_INSPECTOR_DRAWER);
    await expect(drawer).toBeVisible();

    const timelineRows = await within(drawer).findAllByTestId(TEST_IDS.EDITOR_BLOCK_TIMELINE_ROW);
    await expect(timelineRows.length).toBeGreaterThanOrEqual(2);
  },
};

export const InlineRepairAndFuzzyCatalog: Story = {
  name: 'Inline Syntax Lint Repair (:rest & Ladder)',
  tags: ['!dev'],
  render: (_args, { globals }) => (
    <StoryEditorHarness
      testId="wb-repair-story"
      initialDoc={REPAIR_DOC}
      theme={globals?.theme === 'dark' ? 'dark' : 'light'}
    />
  ),
  play: async ({ canvasElement }) => {
    const root = canvasElement.querySelector<HTMLElement>('[data-testid="wb-repair-story"]')!;
    await waitFor(() => expect(root.querySelector('.cm-content')).toBeVisible());
    const view = getEditorView(root);

    view.dispatch({ selection: { anchor: REPAIR_DOC.indexOf(':rest') + 2 } });
    view.focus();

    const quickFixBtns = await within(root).findAllByTestId(TEST_IDS.EDITOR_LINT_QUICK_FIX);
    await expect(quickFixBtns.length).toBeGreaterThan(0);

    await userEvent.click(quickFixBtns[0]!);
    await waitFor(() => {
      expect(view.state.doc.toString()).toContain('*1:00');
    });
  },
};

export const ProseWikiAndAutocomplete: Story = {
  name: 'Markdown Prose [[Wiki Links]], #tags & [:Cue] Completions',
  tags: ['!dev'],
  render: (_args, { globals }) => (
    <StoryEditorHarness
      testId="wb-prose-autocomplete-story"
      initialDoc={PROSE_DOC}
      theme={globals?.theme === 'dark' ? 'dark' : 'light'}
    />
  ),
  play: async ({ canvasElement }) => {
    const root = canvasElement.querySelector<HTMLElement>('[data-testid="wb-prose-autocomplete-story"]')!;
    await waitFor(() => expect(root.querySelector('.cm-content')).toBeVisible());
    const view = getEditorView(root);

    const wikiPos = PROSE_DOC.indexOf('[[') + 2;
    view.dispatch({ selection: { anchor: wikiPos } });
    view.focus();
    startCompletion(view);

    await waitFor(() => {
      const tooltip = document.querySelector('.cm-tooltip-autocomplete');
      expect(tooltip).not.toBeNull();
    });
  },
};

export const MobileThumbDeck: Story = {
  name: 'Mobile 3-Region Thumb Deck (390px)',
  tags: ['!dev'],
  render: (_args, { globals }) => (
    <MobileFrame>
      <StoryEditorHarness
        testId="wb-mobile-deck-story"
        initialDoc={WORKOUT_DOC}
        theme={globals?.theme === 'dark' ? 'dark' : 'light'}
      />
    </MobileFrame>
  ),
  play: async ({ canvasElement }) => {
    const root = canvasElement.querySelector<HTMLElement>('[data-testid="wb-mobile-deck-story"]')!;
    await waitFor(() => expect(root.querySelector('.cm-content')).toBeVisible());
    const view = getEditorView(root);

    view.dispatch({ selection: { anchor: WORKOUT_DOC.indexOf('10:00') + 1 } });
    (view.contentDOM as HTMLElement).focus();

    const deck = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-testid="mobile-wheel-composer"]');
      expect(el).not.toBeNull();
      return el!;
    });
    await expect(within(deck).getByTestId(TEST_IDS.EDITOR_TOKEN_DELETE_BTN)).toBeVisible();
  },
};

export const DarkModeArcticFrost: Story = {
  name: 'Dark Mode (Arctic Frost) Inspector & Drawer',
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  globals: {
    theme: 'dark',
  },
  render: () => (
    <StoryEditorHarness
      testId="wb-dark-frost-story"
      initialDoc={WORKOUT_DOC}
      theme="dark"
      defaultDrawerOpen
      drawerLayout="inline"
    />
  ),
  play: async ({ canvasElement }) => {
    const root = canvasElement.querySelector<HTMLElement>('[data-testid="wb-dark-frost-story"]')!;
    await waitFor(() => expect(root.querySelector('.cm-content')).toBeVisible());
    const view = getEditorView(root);

    view.dispatch({ selection: { anchor: WORKOUT_DOC.indexOf('Kettlebell Swing') + 2 } });
    view.focus();

    const drawer = await within(root).findByTestId(TEST_IDS.EDITOR_INSPECTOR_DRAWER);
    await expect(drawer).toBeVisible();
  },
};
