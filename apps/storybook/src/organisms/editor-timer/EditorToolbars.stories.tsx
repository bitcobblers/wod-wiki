import { useEffect, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { Play, Sparkles } from 'lucide-react';
import { sectionField, sectionGeometry } from '@bitcobblers/wod-wiki-ui/extensions';
import { InlineCommandBar } from '@/components/organisms/editor/InlineCommandBar';
import { SelectionFormatBar } from '@/components/organisms/editor/SelectionFormatBar';
import { MobileWheelComposer } from '@/components/organisms/editor/MobileWheelComposer';
import type { ScriptCommand } from '@/components/Editor/overlays/ScriptCommand';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../../testing/workbench';

const TOOLBAR_DOC = [
  '# Tempo Squats & Engine',
  '',
  'Select this prose phrase to preview inline formatting controls.',
  '',
  '```time',
  '(5)',
  '  10:00 12 Front Squats 185lb',
  '  *:45 Rest',
  '```',
  '',
].join('\n');

interface EditorToolbarsArgs {
  activeSurface: 'inlineCommandBar' | 'selectionFormatBar' | 'mobileWheelComposer';
  isTypingMode: boolean;
  disabled: boolean;
}

function EditorToolbarsWorkbench({ activeSurface, isTypingMode, disabled }: EditorToolbarsArgs) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<EditorView | null>(null);
  const [cursorVersion, setCursorVersion] = useState(0);
  const [typingMode, setTypingMode] = useState(isTypingMode);
  const [lastAction, setLastAction] = useState('none');

  useEffect(() => {
    setTypingMode(isTypingMode);
  }, [isTypingMode]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const cmView = new EditorView({
      state: EditorState.create({
        doc: TOOLBAR_DOC,
        extensions: [
          sectionField,
          sectionGeometry,
          EditorView.lineWrapping,
          EditorView.updateListener.of((update) => {
            if (update.selectionSet || update.docChanged || update.focusChanged) {
              setCursorVersion((v) => v + 1);
            }
          }),
        ],
      }),
      parent: host,
    });
    setView(cmView);

    const workoutPos = TOOLBAR_DOC.indexOf('10:00') + 2;
    const proseStart = TOOLBAR_DOC.indexOf('prose phrase');
    if (activeSurface === 'selectionFormatBar' && proseStart >= 0) {
      cmView.dispatch({ selection: { anchor: proseStart, head: proseStart + 12 } });
    } else if (workoutPos >= 0) {
      cmView.dispatch({ selection: { anchor: workoutPos } });
    }
    setCursorVersion((v) => v + 1);

    return () => {
      cmView.destroy();
      setView(null);
    };
  }, [activeSurface]);

  const commands: ScriptCommand[] = [
    {
      id: 'run',
      label: 'Run',
      icon: <Play className="size-3.5" />,
      primary: true,
      onClick: () => setLastAction('Run workout'),
    },
    {
      id: 'analyze',
      label: 'Analyze',
      icon: <Sparkles className="size-3.5" />,
      onClick: () => setLastAction('Analyze block'),
    },
  ];

  return (
    <WorkbenchStage
      title="Editor Toolbars & Mobile Thumb Deck"
      description="InlineCommandBar for workout fences, SelectionFormatBar for Markdown prose, and MobileWheelComposer for touch authoring."
      maxWidth="xl"
      footer={
        <StateBar
          items={[
            { label: 'Surface', value: activeSurface, tone: 'primary' },
            { label: 'Last Action', value: lastAction },
            { label: 'Typing Mode', value: typingMode ? 'keyboard' : 'wheel' },
          ]}
        />
      }
    >
      <div className="relative min-h-[260px] rounded-lg border border-border bg-background p-4">
        <div ref={hostRef} className="font-mono text-sm text-foreground" />
        {activeSurface === 'inlineCommandBar' && (
          <InlineCommandBar view={view} commands={commands} />
        )}
        {activeSurface === 'selectionFormatBar' && (
          <SelectionFormatBar view={view} cursorVersion={cursorVersion} disabled={disabled} />
        )}
      </div>

      {activeSurface === 'mobileWheelComposer' && (
        <div className="mt-4 mx-auto w-[390px] max-w-full overflow-hidden rounded-xl border border-border bg-background">
          <MobileWheelComposer
            view={view}
            cursorVersion={cursorVersion}
            isOpen
            isTypingMode={typingMode}
            onSwitchToTyping={setTypingMode}
            onClose={() => setLastAction('Closed mobile deck')}
          />
        </div>
      )}
    </WorkbenchStage>
  );
}

const meta: Meta<EditorToolbarsArgs> = {
  title: '3. Organisms/Editor & Authoring/Editor Toolbars & Mobile',
  component: EditorToolbarsWorkbench,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'populatedJournal',
  },
  args: {
    activeSurface: 'inlineCommandBar',
    isTypingMode: false,
    disabled: false,
  },
  argTypes: {
    activeSurface: {
      control: 'select',
      options: ['inlineCommandBar', 'selectionFormatBar', 'mobileWheelComposer'],
      description: 'Toolbar or composer surface to mount with the live CM6 editor',
    },
    isTypingMode: { control: 'boolean', description: 'MobileWheelComposer keyboard vs wheel deck mode' },
    disabled: { control: 'boolean', description: 'Disable SelectionFormatBar visibility' },
  },
};

export default meta;
type Story = StoryObj<EditorToolbarsArgs>;

export const Workbench: Story = {
  render: (args) => <EditorToolbarsWorkbench {...args} />,
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="Editor Action Bars & Mobile Deck"
      description="InlineCommandBar fence pills, SelectionFormatBar host, and MobileWheelComposer wheel vs typing mode."
      columns={2}
    >
      <MatrixCell label="InlineCommandBar" meta="fence header pills" align="stretch">
        <EditorToolbarsWorkbench activeSurface="inlineCommandBar" isTypingMode={false} disabled={false} />
      </MatrixCell>
      <MatrixCell label="SelectionFormatBar" meta="prose formatting" align="stretch">
        <EditorToolbarsWorkbench activeSurface="selectionFormatBar" isTypingMode={false} disabled={false} />
      </MatrixCell>
      <MatrixCell label="MobileWheelComposer (Wheel Mode)" meta="390px · wheel" align="stretch">
        <EditorToolbarsWorkbench activeSurface="mobileWheelComposer" isTypingMode={false} disabled={false} />
      </MatrixCell>
      <MatrixCell label="MobileWheelComposer (Typing Mode)" meta="390px · typing" align="stretch">
        <EditorToolbarsWorkbench activeSurface="mobileWheelComposer" isTypingMode disabled={false} />
      </MatrixCell>
    </VariantMatrix>
  ),
};
