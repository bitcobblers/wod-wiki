import type React from 'react';
import { useMemo } from 'react';
import { RangeSetBuilder, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import {
  ArrowLeftRight,
  ArrowRight,
  Code2,
  Dices,
  Maximize2,
  Play,
  SkipForward,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { gutterHighlightsField } from '@bitcobblers/wod-wiki-ui/extensions';
import { Button, Badge } from '@bitcobblers/wod-wiki-ui/primitives';
import { NoteEditor, type NoteEditorProps } from '@/components/organisms/editor/NoteEditor';
import { TEST_IDS } from '@/lib/testIds';
import { cn } from '@/lib/utils';

interface LandingMarkdownPaneProps {
  readonly doc: string;
  readonly onDocChange: (next: string) => void;
  readonly activeDocLines: readonly number[];
  readonly statementCount: number;
  readonly parseError: string | null;
  readonly isExpanded: boolean;
  readonly isMobile: boolean;
  readonly onExpand: () => void;
  readonly onViewCreated: (view: EditorView | null) => void;
  readonly theme: string;
  readonly tweakLabel: string;
  readonly tweakStage?: 0 | 1 | 2;
  readonly canTweak: boolean;
  readonly isRandomMode?: boolean;
  readonly canRevert?: boolean;
  readonly isLoadingRandom?: boolean;
  readonly onQuickTweak: () => void;
  readonly onRevertDoc?: () => void;
  readonly editorSlot?: React.ComponentType<NoteEditorProps>;
  readonly suppressExpandedTestId?: boolean;
  readonly hideExpandedHeader?: boolean;
  readonly executionStatus?: 'idle' | 'running' | 'paused' | 'completed' | 'error';
  readonly canStart?: boolean;
  readonly canNext?: boolean;
  readonly isCompleted?: boolean;
  readonly onStartWorkout?: () => void;
  readonly onNextStep?: () => void;
  readonly onGoToTimer?: () => void;
  readonly onGoToResults?: () => void;
  readonly castRuntimeActive?: boolean;
}

const runtimeLineDeco = Decoration.line({
  attributes: {
    'data-active-line': 'true',
    class: 'cm-landing-runtime-line',
  },
});

export const landingActiveLineExtension: Extension = [
  EditorView.decorations.compute([gutterHighlightsField], (state): DecorationSet => {
    const highlights = state.field(gutterHighlightsField, false);
    if (!highlights || highlights.size === 0) return Decoration.none;
    const builder = new RangeSetBuilder<Decoration>();
    const sorted = Array.from(highlights).sort((a, b) => a - b);
    for (const lineNum of sorted) {
      if (lineNum >= 1 && lineNum <= state.doc.lines) {
        const line = state.doc.line(lineNum);
        builder.add(line.from, line.from, runtimeLineDeco);
      }
    }
    return builder.finish();
  }),
  EditorView.baseTheme({
    '.cm-landing-runtime-line': {
      backgroundColor: 'hsl(var(--primary) / 0.14) !important',
    },
    '.cm-gutter-runtime': {
      width: '6px',
      height: '6px',
      borderRadius: '9999px',
      backgroundColor: 'hsl(var(--primary))',
      margin: '8px auto',
    },
  }),
];

const EMPTY_COMMANDS: NonNullable<NoteEditorProps['commands']> = [];

export function LandingMarkdownPane({
  doc,
  onDocChange,
  activeDocLines,
  statementCount,
  parseError,
  isExpanded,
  isMobile,
  onExpand,
  onViewCreated,
  theme,
  tweakLabel,
  tweakStage = 0,
  canTweak,
  isRandomMode = false,
  canRevert = false,
  isLoadingRandom = false,
  onQuickTweak,
  onRevertDoc,
  editorSlot,
  suppressExpandedTestId = false,
  hideExpandedHeader = false,
  executionStatus = 'idle',
  canStart = true,
  canNext = false,
  isCompleted = false,
  onStartWorkout,
  onNextStep,
  onGoToTimer,
  onGoToResults,
  castRuntimeActive = false,
}: LandingMarkdownPaneProps) {
  const Editor = editorSlot ?? NoteEditor;
  const extensions = useMemo(() => [landingActiveLineExtension], []);

  return (
    <div
      data-testid={isExpanded && !suppressExpandedTestId ? TEST_IDS.LANDING_PHASE_MARKDOWN_EXPANDED : undefined}
      className="relative flex h-full min-h-0 w-full flex-col bg-background"
    >
      {/* Top header strip */}
      {isExpanded ? (
        hideExpandedHeader ? null : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-card text-primary">
              <Code2 className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-foreground leading-tight">
                Whiteboard Language Editor
              </h2>
              <p className="text-xs text-muted-foreground">
                {parseError
                  ? parseError
                  : `${statementCount} compiled statements synced with the live timer`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeDocLines.length > 0 && (
              <Badge variant="secondary" className="font-mono tabular-nums">
                Active line {activeDocLines.join(', ')}
              </Badge>
            )}
            <div className="flex items-center gap-1">
              {(canTweak || isRandomMode) && (
                <button
                  type="button"
                  onClick={onQuickTweak}
                  disabled={isLoadingRandom}
                  className={cn(
                    'inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50',
                    isRandomMode
                      ? 'border-primary/40 bg-primary/12 font-semibold text-primary hover:bg-primary/20'
                      : 'border-border bg-card font-medium text-foreground hover:border-primary/40 hover:bg-muted/80',
                  )}
                >
                  {isRandomMode ? (
                    <Dices className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : tweakStage === 1 ? (
                    <ArrowLeftRight className="size-3.5 shrink-0 text-metric-distance" aria-hidden="true" />
                  ) : (
                    <Sparkles className="size-3.5 shrink-0 text-metric-rep" aria-hidden="true" />
                  )}
                  <span className="font-mono tabular-nums">
                    {isRandomMode ? (isLoadingRandom ? 'Rolling…' : 'Random') : tweakLabel}
                  </span>
                </button>
              )}
              {onRevertDoc && (
                <button
                  type="button"
                  onClick={onRevertDoc}
                  disabled={!canRevert}
                  aria-label="Revert workout changes"
                  title="Revert to original workout"
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-transparent text-foreground/80 transition-colors hover:bg-muted/70 hover:text-foreground disabled:pointer-events-none disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <Undo2 className="size-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            {isCompleted ? (
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={onGoToResults}
                className="min-h-9 gap-1.5 rounded-full px-3.5 text-xs font-semibold"
              >
                <span>View Results</span>
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Button>
            ) : executionStatus === 'idle' || executionStatus === 'error' ? (
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={!canStart}
                onClick={() => {
                  onStartWorkout?.();
                  onGoToTimer?.();
                }}
                className="min-h-9 gap-1.5 rounded-full px-3.5 text-xs font-semibold"
              >
                <Play className="size-3.5 fill-current" aria-hidden="true" />
                <span>Start</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={!canNext}
                onClick={() => {
                  onNextStep?.();
                }}
                className="min-h-9 gap-1.5 rounded-full px-3.5 text-xs font-semibold"
              >
                <span>Next</span>
                <SkipForward className="size-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
        )
      ) : (
        <div className="shrink-0 border-b border-border/50 bg-muted/15">
          <div
            className={cn(
              'flex h-8 items-center justify-between gap-2 px-4',
              !isMobile && 'w-[32%] pr-3',
            )}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Code2 className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate text-xs font-semibold tracking-tight text-foreground">
                Plan It
              </span>
            </div>
            <button
              type="button"
              onClick={onExpand}
              aria-label="Edit — Expand Plan It"
              className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-primary cursor-pointer"
            >
              <Maximize2 className="size-3" aria-hidden="true" />
              <span>Edit</span>
            </button>
          </div>
        </div>
      )}

      {/* Full-bleed live CodeMirror NoteEditor (never wrapped in an inner square card) */}
      <div
        className={cn(
          'relative min-h-0 flex-1 overflow-hidden bg-background',
          !isExpanded && isMobile && 'max-h-[192px]',
          !isExpanded && !isMobile && 'w-[32%]',
        )}
      >
        <Editor
          noteId="proto:landing"
          ariaLabel="Landing workout Markdown editor"
          value={doc}
          onChange={onDocChange}
          onViewCreated={onViewCreated}
          theme={theme}
          readonly={!isExpanded}
          showLineNumbers={true}
          showFrontmatter={false}
          enableOverlay={false}
          enableInlineRuntime={false}
          enableCastPreview={true}
          castRuntimeActive={castRuntimeActive}
          onStartWorkout={onStartWorkout}
          hideDefaultCommands={true}
          commands={EMPTY_COMMANDS}
          extensions={extensions}
          autoFocus={false}
          className={cn('h-full', !isExpanded && '[&_.cm-scroller]:!overflow-hidden')}
        />

        {!isExpanded && (
          <div
            role="button"
            tabIndex={0}
            onClick={onExpand}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onExpand();
              }
            }}
            aria-label="Expand Markdown planning editor"
            data-testid={TEST_IDS.LANDING_PHASE_MARKDOWN}
            data-active-lines={activeDocLines.join(',')}
            className="absolute inset-0 z-10 cursor-pointer bg-transparent focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
          />
        )}
      </div>
    </div>
  );
}
