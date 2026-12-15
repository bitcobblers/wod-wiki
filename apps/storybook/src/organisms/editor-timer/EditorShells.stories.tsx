import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { EditorWindow } from '@app/components/organisms/editor/EditorWindow';
import { SavedNoteEditor } from '@app/pages/shared/SavedNoteEditor';
import { EditorErrorBoundary } from '@/components/organisms/editor/EditorErrorBoundary';
import { BlockHistory } from '@/components/organisms/editor/BlockHistory';
import { CommitGraph } from '@/components/organisms/CommitGraph';
import type { HistoryRecord } from '@/types/history';
import type { INotePersistence } from '@/hooks/useBrowserServices';
import type { BlockRevision } from '@/types/storage';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../../testing/workbench';

const SAMPLE_DOC = [
  '---',
  'title: Engine Threshold',
  '---',
  '',
  '# Engine Threshold',
  '',
  '```time',
  '(4)',
  '  500m Row',
  '  20 Kettlebell Swings 24kg',
  '  *1:00 Rest',
  '```',
  '',
].join('\n');

const SAMPLE_REVISIONS: BlockRevision[] = [
  {
    blockId: 'blk-1',
    noteId: 'note-editor-shell-1',
    kind: 'wod',
    dialect: 'time',
    version: 1,
    savedAt: 1_790_150_400_000,
    rawContent: '```time\n(3)\n  400m Run\n  15 Kettlebell Swings 20kg\n```',
  },
  {
    blockId: 'blk-1',
    noteId: 'note-editor-shell-1',
    kind: 'wod',
    dialect: 'time',
    version: 2,
    savedAt: 1_790_236_800_000,
    rawContent: '```time\n(4)\n  500m Row\n  20 Kettlebell Swings 24kg\n  *1:00 Rest\n```',
  },
];

const MOCK_PERSISTENCE = {
  getNoteBlockHistory: async () => SAMPLE_REVISIONS,
} as unknown as INotePersistence;

const SAMPLE_ENTRY: HistoryRecord = {
  id: 'note-editor-shell-1',
  title: 'Engine Threshold',
  createdAt: 1_790_150_400_000,
  updatedAt: 1_790_236_800_000,
  targetDate: 1_790_236_800_000,
  rawContent: SAMPLE_DOC,
  sourceRevision: 2,
  blocks: {
    'blk-1': {
      id: 'blk-1',
      kind: 'wod',
      dialect: 'time',
      version: 2,
      sourceRevision: 2,
      from: 56,
      to: 120,
    },
  },
  tags: ['conditioning', 'erg'],
  schemaVersion: 1,
};

function ThrowOnDemand({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('Simulated CodeMirror transaction mismatch');
  }
  return (
    <div className="rounded-lg border border-border bg-card p-4 text-sm text-foreground">
      Editor mounted cleanly inside <code className="font-mono text-xs">EditorErrorBoundary</code>.
    </div>
  );
}

interface EditorShellsStoryArgs {
  surface: 'window' | 'saved' | 'errorBoundary' | 'blockHistory' | 'commitGraph';
  windowTitle: string;
  readonly: boolean;
  showLineNumbers: boolean;
  triggerError: boolean;
  commitText: string;
}

function EditorShellsWorkbench(args: EditorShellsStoryArgs) {
  const [doc, setDoc] = useState(SAMPLE_DOC);
  const [runCount, setRunCount] = useState(0);
  const entry = useMemo(() => ({ ...SAMPLE_ENTRY, rawContent: doc }), [doc]);

  return (
    <WorkbenchStage
      title="Editor Shells & History"
      description="Window chrome, persisted note editor wrapper, crash isolation boundary, block revision history, and commit activity graph."
      maxWidth="xl"
      footer={
        <StateBar
          items={[
            { label: 'Surface', value: args.surface, tone: 'primary' },
            { label: 'Runs triggered', value: runCount },
            { label: 'Chars', value: doc.length },
          ]}
        />
      }
    >
      {args.surface === 'window' && (
        <EditorWindow
          title={args.windowTitle}
          subtitle="Whiteboard Script"
          doc={doc}
          onDocChange={setDoc}
          readonly={args.readonly}
          showLineNumbers={args.showLineNumbers}
          onReset={() => setDoc(SAMPLE_DOC)}
          run={{
            label: 'Run',
            onRun: () => setRunCount((c) => c + 1),
          }}
        />
      )}
      {args.surface === 'saved' && (
        <div className="space-y-4">
          <SavedNoteEditor
            entry={entry}
            onChange={setDoc}
            readonly={args.readonly}
            showLineNumbers={args.showLineNumbers}
            enablePreview
            enableLinting
          />
        </div>
      )}
      {args.surface === 'errorBoundary' && (
        <EditorErrorBoundary
          key={args.triggerError ? 'err' : 'ok'}
          fallbackTitle="Editor encountered a rendering error"
        >
          <ThrowOnDemand shouldThrow={args.triggerError} />
        </EditorErrorBoundary>
      )}
      {args.surface === 'blockHistory' && (
        <BlockHistory
          noteId={SAMPLE_ENTRY.id}
          sourceRevision={2}
          blocks={SAMPLE_ENTRY.blocks}
          persistence={MOCK_PERSISTENCE}
          onRevert={async () => {}}
        />
      )}
      {args.surface === 'commitGraph' && (
        <div className="overflow-x-auto rounded-lg border border-border bg-background p-4">
          <CommitGraph text={args.commitText} rows={5} cols={64} randomness={false} />
        </div>
      )}
    </WorkbenchStage>
  );
}

const meta: Meta<EditorShellsStoryArgs> = {
  title: '3. Organisms/Editor & Authoring/Editor Shells',
  component: EditorShellsWorkbench,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'populatedJournal',
  },
  args: {
    surface: 'window',
    windowTitle: 'threshold-engine.md',
    readonly: false,
    showLineNumbers: true,
    triggerError: false,
    commitText: 'WOD.WIKI',
  },
  argTypes: {
    surface: {
      control: 'select',
      options: ['window', 'saved', 'errorBoundary', 'blockHistory', 'commitGraph'],
      description: 'Shell organism to inspect on stage',
    },
    windowTitle: { control: 'text', description: 'Window title bar caption' },
    readonly: { control: 'boolean', description: 'Lock editor content to read-only' },
    showLineNumbers: { control: 'boolean', description: 'Display CM6 line number gutter' },
    triggerError: { control: 'boolean', description: 'Throw inside EditorErrorBoundary to preview fallback' },
    commitText: { control: 'text', description: 'Banner word rendered by CommitGraph' },
  },
};

export default meta;
type Story = StoryObj<EditorShellsStoryArgs>;

export const Workbench: Story = {
  render: (args) => <EditorShellsWorkbench {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="Editor Shell & History Organisms"
      description="Side-by-side matrix of EditorWindow, SavedNoteEditor, EditorErrorBoundary, BlockHistory, and CommitGraph."
      columns={2}
    >
      <MatrixCell label="EditorWindow" meta="MacOSChrome + Run CTA" align="stretch">
        <EditorWindow
          title="threshold-engine.md"
          doc={SAMPLE_DOC}
          onDocChange={() => {}}
          showLineNumbers
          run={{ label: 'Run', onRun: () => {} }}
        />
      </MatrixCell>
      <MatrixCell label="SavedNoteEditor" meta="useNoteDraft + BlockHistory" align="stretch">
        <SavedNoteEditor entry={SAMPLE_ENTRY} onChange={() => {}} enablePreview />
      </MatrixCell>
      <MatrixCell label="EditorErrorBoundary (Fallback)" meta="role=alert" align="stretch">
        <EditorErrorBoundary fallbackTitle="Note editor crashed while parsing">
          <ThrowOnDemand shouldThrow />
        </EditorErrorBoundary>
      </MatrixCell>
      <MatrixCell label="BlockHistory" meta="2 saved revisions" align="stretch">
        <BlockHistory
          noteId={SAMPLE_ENTRY.id}
          sourceRevision={2}
          blocks={SAMPLE_ENTRY.blocks}
          persistence={MOCK_PERSISTENCE}
          onRevert={async () => {}}
        />
      </MatrixCell>
      <MatrixCell label="CommitGraph" meta="matrix banner" align="stretch" className="md:col-span-2">
        <div className="overflow-x-auto rounded-lg border border-border bg-background p-3">
          <CommitGraph text="WOD.WIKI" rows={5} cols={60} randomness={false} />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};
