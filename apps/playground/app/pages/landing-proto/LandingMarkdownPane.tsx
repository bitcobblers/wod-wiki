import type React from 'react';
import { useMemo } from 'react';
import { RangeSetBuilder, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { Code2, Maximize2, Sparkles, AlertCircle, CheckCircle2 } from 'lucide-react';
import { gutterHighlightsField } from '@bitcobblers/wod-wiki-ui/extensions';
import { Button, Badge } from '@bitcobblers/wod-wiki-ui/primitives';
import { NoteEditor, type NoteEditorProps } from '@/components/organisms/editor/NoteEditor';
import { TEST_IDS } from '@/lib/testIds';
import { cn } from '@/lib/utils';

export interface LandingMarkdownPaneProps {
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
  readonly canTweak: boolean;
  readonly onQuickTweak: () => void;
  readonly editorSlot?: React.ComponentType<NoteEditorProps>;
  readonly suppressExpandedTestId?: boolean;
  readonly onStartWorkout?: () => void;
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
  canTweak,
  onQuickTweak,
  editorSlot,
  suppressExpandedTestId = false,
  onStartWorkout,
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

          <div className="flex items-center gap-2">
            {canTweak && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onQuickTweak}
                className="min-h-9 gap-1.5"
              >
                <Sparkles className="size-3.5 text-metric-rep" aria-hidden="true" />
                <span>Tweak {tweakLabel}</span>
              </Button>
            )}
            {activeDocLines.length > 0 && (
              <Badge variant="secondary" className="font-mono tabular-nums">
                Active line {activeDocLines.join(', ')}
              </Badge>
            )}
          </div>
        </div>
      ) : (
        <div className="shrink-0 border-b border-border/60 bg-muted/25">
          <div
            className={cn(
              'flex h-10 items-center justify-between gap-2 px-4',
              !isMobile && 'w-[35%] pr-5',
            )}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Code2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                Markdown
              </span>
            </div>
            <Badge variant="outline" className="shrink-0 gap-1 font-mono text-[11px] tabular-nums">
              {parseError ? (
                <>
                  <AlertCircle className="size-3 text-destructive" aria-hidden="true" />
                  <span>Check syntax</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-3 text-success" aria-hidden="true" />
                  <span>{statementCount} steps</span>
                </>
              )}
            </Badge>
          </div>
        </div>
      )}

      {/* Full-bleed live CodeMirror NoteEditor (never wrapped in an inner square card) */}
      <div
        className={cn(
          'relative min-h-0 flex-1 overflow-hidden bg-background',
          !isExpanded && isMobile && 'max-h-[192px]',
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

      {/* Bottom flush footer bar in overview */}
      {!isExpanded && (
        <div className="shrink-0 border-t border-border/50 bg-card/80">
          <div
            className={cn(
              'flex h-9 items-center justify-between gap-2 px-4 text-xs text-muted-foreground',
              !isMobile && 'w-[29.5%] pr-3',
            )}
          >
            <span className="truncate font-mono text-[11px] tabular-nums">
              {activeDocLines.length > 0
                ? `Executing line ${activeDocLines.join(', ')}`
                : 'Plain text compiles live'}
            </span>
            <button
              type="button"
              onClick={onExpand}
              className="inline-flex shrink-0 items-center gap-1 font-medium text-primary cursor-pointer hover:text-primary/80"
            >
              <Maximize2 className="size-3" aria-hidden="true" />
              <span>Edit</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
