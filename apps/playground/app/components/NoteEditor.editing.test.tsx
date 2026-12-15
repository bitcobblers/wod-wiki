import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { keymap, type EditorView } from '@codemirror/view';
import { markdownKeymap } from '@codemirror/lang-markdown';
import { NoteEditor, type EditorIdentitySnapshot } from '@/components/organisms/editor/NoteEditor';
import { EditorErrorBoundary } from '@/components/organisms/editor/EditorErrorBoundary';
import { AgentStateScript, type AgentViewState } from '../agent/AgentStateScript';
import { getActiveEditorBridge } from '@/agent/surfaceBridges';
import { getCursorFocusState } from '@/app/editor/cursorFocusExtension';
import { applyTimerBlockWithEditor } from '../pages/shared/pageUtils';
import type { ScriptBlock } from '@/components/Editor/types';
import { useNoteDraft } from '../hooks/useNoteDraft';
import { notePersistence } from '@/services/persistence';
import type { NoteBlock } from '@/types/storage';
import { setupPlaygroundTestHost, type PlaygroundHostHandle } from '@/testing/host';

let host: PlaygroundHostHandle;

beforeEach(async () => {
  host = await setupPlaygroundTestHost();
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await host.cleanup();
});

function mountEditor(
  doc: string,
  options: {
    readonly?: boolean;
    enablePreview?: boolean;
    enableLinting?: boolean;
    onChange?: (next: string) => void;
  } = {},
) {
  let createdView: EditorView | undefined;
  const onChange = options.onChange ?? (() => {});
  render(
    <NoteEditor
      value={doc}
      onChange={onChange}
      readonly={options.readonly ?? false}
      enablePreview={options.enablePreview ?? true}
      enableLinting={options.enableLinting ?? true}
      onViewCreated={(view) => {
        createdView = view;
      }}
    />,
  );
  if (!createdView) throw new Error('NoteEditor did not expose EditorView');
  return createdView;
}

describe('NoteEditor editing, WOD fence resilience, and cursor navigation (Tier 2a)', () => {
  it('accepts typing and Enter inside wod/time code fences without CM6 TreeBuffer errors', () => {
    const content = '# Repro\n\n```time\nTimer: 1:00\n```\n';
    const consoleErrors: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      consoleErrors.push(args.map(String).join(' '));
      origError(...args);
    };

    try {
      const view = mountEditor(content);
      const pos = content.indexOf('Timer: 1:00') + 'Timer'.length;
      act(() => {
        view.dispatch({ selection: { anchor: pos } });
        view.focus();
      });

      const beforeHead = view.state.selection.main.head;
      expect(view.state.doc.toString()).toBe(content);

      // Type 'X', insert newline, type 'Y' inside the ```time fence
      act(() => {
        view.dispatch({
          changes: { from: beforeHead, to: beforeHead, insert: 'X' },
          selection: { anchor: beforeHead + 1 },
          userEvent: 'input.type',
        });
      });
      const afterXHead = view.state.selection.main.head;
      act(() => {
        view.dispatch({
          changes: { from: afterXHead, to: afterXHead, insert: '\nY' },
          selection: { anchor: afterXHead + 2 },
          userEvent: 'input.type',
        });
      });

      expect(view.state.doc.toString()).toContain('TimerX\nY: 1:00');
      expect(view.state.selection.main.head).toBeGreaterThan(beforeHead);
      expect(
        consoleErrors.filter((e) =>
          /hasChild|TreeBuffer|CodeMirror plugin crashed|Cannot read properties of undefined/i.test(e),
        ),
      ).toEqual([]);
    } finally {
      console.error = origError;
    }
  });

  it('tolerates unclosed wod fences without crashing', () => {
    const doc = '# Unclosed\n\n```time\n5 Burpees';
    const view = mountEditor(doc);
    expect(view.contentDOM.getAttribute('contenteditable')).toBe('true');
    expect(view.state.doc.toString()).toBe(doc);
  });

  it('surfaces lint diagnostics on syntactically broken wod blocks and tolerates invalid timer values', async () => {
    const brokenDoc = '# Bad\n\n```time\n(2\n  5 Burpees\n```\n';
    const { container, unmount } = render(
      <NoteEditor value={brokenDoc} onChange={() => {}} enableLinting enablePreview />,
    );
    await waitFor(
      () => {
        const gutterErr = container.querySelector('.cm-unified-gutter-marker.cm-gutter-error');
        const lintDiag = container.querySelector('.cm-lintPoint-error, .cm-lintRange-error');
        expect(gutterErr || lintDiag).toBeTruthy();
      },
      { timeout: 3000 },
    );
    unmount();

    // Bad timer value is tolerated (dropped) rather than crashing or hiding Run
    const badTimerDoc = '# Bad timer\n\n```time\nTimer: banana\n5 Burpees\n```\n';
    render(<NoteEditor value={badTimerDoc} onChange={() => {}} enableLinting enablePreview />);
    expect(await screen.findByRole('button', { name: 'Run' })).toBeTruthy();
  });

  it('self-focuses when transitioning editable, treats Home on empty line as no-op, and clears stale state on doc replacement', async () => {
    const lines = [
      '---',
      'title: Nav Regression',
      '---',
      '',
      '# Navigation regression',
      '',
      'Body line.',
      '',
      '```time',
      'Timer: 1:00',
      '10 Burpees',
      '',
      '10 Push Ups',
      '```',
    ];
    const content = lines.join('\n');
    const lineStart = (idx: number) => lines.slice(0, idx).reduce((sum, l) => sum + l.length + 1, 0);

    let viewRef: EditorView | undefined;
    const { rerender } = render(
      <NoteEditor
        value={content}
        onChange={() => {}}
        readonly
        enablePreview
        onViewCreated={(v) => {
          viewRef = v;
        }}
      />,
    );
    if (!viewRef) throw new Error('Expected EditorView');

    // Transition readonly -> editable triggers self-focus on .cm-content
    rerender(
      <NoteEditor
        value={content}
        onChange={() => {}}
        readonly={false}
        enablePreview
        onViewCreated={(v) => {
          viewRef = v;
        }}
      />,
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(viewRef!.contentDOM);
    });

    // Home on empty line is a no-op
    act(() => {
      viewRef!.dispatch({ selection: { anchor: lineStart(11) } });
      fireEvent.keyDown(viewRef!.contentDOM, { key: 'Home', code: 'Home' });
    });
    expect(viewRef.state.selection.main.head).toBe(lineStart(11));

    // Replacing doc clears stale frontmatter draft state
    act(() => {
      viewRef!.dispatch({ selection: { anchor: content.length } });
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add property' })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add property' }));
    const keyInput = screen.getByLabelText('New property key') as HTMLInputElement;
    fireEvent.change(keyInput, { target: { value: 'stale_draft' } });

    act(() => {
      viewRef!.dispatch({
        changes: { from: 0, to: viewRef!.state.doc.length, insert: content },
        selection: { anchor: content.length },
      });
    });
    expect(viewRef.state.doc.toString()).toBe(content);
    expect(screen.queryByDisplayValue('stale_draft')).toBeNull();
    expect(screen.queryByLabelText('New property key')).toBeNull();
  });

  it('WW-258: survives rapid multi-line typing bursts inside a time block with useNoteDraft without React #185 loop or lost lines', async () => {
    const initialDoc = '# Daily Session\n\n```time\nTimer: 10:00\n```\n';
    const savedContents: string[] = [];
    let rev = 1;
    const saveSpy = vi.spyOn(notePersistence, 'saveNote').mockImplementation(async (input) => {
      savedContents.push(input.rawContent);
      rev += 1;
      return {
        id: input.noteId,
        title: input.metadata?.title ?? 'Daily Session',
        rawContent: input.rawContent,
        blocks: input.blocks ?? {},
        sourceRevision: rev,
        createdAt: 1,
        updatedAt: Date.now(),
        targetDate: 1,
        tags: [],
        schemaVersion: 1,
      };
    });

    const consoleErrors: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      consoleErrors.push(args.map(String).join(' '));
      origError(...args);
    };

    let editorView: EditorView | undefined;
    let flushRef: (() => Promise<void>) | undefined;
    let renderCount = 0;

    function WiredNotePage() {
      renderCount += 1;
      const [entry, setEntry] = useState<{
        id: string;
        rawContent: string;
        blocks: Record<string, NoteBlock>;
        sourceRevision: number;
      }>({
        id: 'ww-258-note',
        rawContent: initialDoc,
        blocks: {},
        sourceRevision: 0,
      });

      const draft = useNoteDraft({
        noteId: entry.id,
        initialContent: entry.rawContent,
        initialBlocks: entry.blocks,
        initialRevision: entry.sourceRevision,
        onExternalChange: (nextContent) => {
          setEntry((prev) => ({ ...prev, rawContent: nextContent }));
        },
        onSavedRecord: (saved) => {
          setEntry((prev) => ({
            ...prev,
            rawContent: saved.rawContent,
            blocks: saved.blocks,
            sourceRevision: saved.sourceRevision,
          }));
        },
      });
      flushRef = draft.flush;

      return (
        <NoteEditor
          value={draft.content}
          onChange={draft.onSourceMutate}
          onBlur={draft.onBlur}
          onIdentityChange={draft.onIdentityChange}
          onSaved={draft.accept}
          onSaveRequest={draft.flush}
          onCommitChange={draft.flush}
          onCursorPositionChange={draft.onLineChange}
          noteId={entry.id}
          noteBlocks={draft.committedBlocks}
          sourceRevision={draft.committedRevision}
          enablePreview
          enableLinting
          onViewCreated={(v) => {
            editorView = v;
          }}
        />
      );
    }

    try {
      const { container } = render(<WiredNotePage />);
      expect(editorView).toBeTruthy();

      const insertAt = initialDoc.indexOf('Timer: 10:00') + 'Timer: 10:00'.length;
      act(() => {
        editorView!.dispatch({ selection: { anchor: insertAt } });
        editorView!.focus();
      });

      const burst = '\n15 Kettlebell Swings (24kg)\n400m Run\nCooldown: easy spin 5min';
      for (const ch of burst) {
        act(() => {
          const head = editorView!.state.selection.main.head;
          editorView!.dispatch({
            changes: { from: head, to: head, insert: ch },
            selection: { anchor: head + 1 },
            userEvent: 'input.type',
          });
          // Simulate browser scroll/layout events interleaved with typing
          window.dispatchEvent(new Event('scroll'));
        });
      }

      await act(async () => {
        await flushRef?.();
      });

      expect(container.querySelector('.cm-editor')).toBeTruthy();
      const doc = editorView!.state.doc.toString();
      expect(doc).toContain('15 Kettlebell Swings (24kg)');
      expect(doc).toContain('400m Run');
      expect(doc).toContain('Cooldown: easy spin 5min');
      expect(savedContents.at(-1)).toContain('Cooldown: easy spin 5min');
      expect(saveSpy).toHaveBeenCalled();
      expect(renderCount).toBeLessThan(200);
      expect(
        consoleErrors.filter((e) =>
          /Maximum update depth exceeded|Minified React error #185|Too many re-renders/i.test(e),
        ),
      ).toEqual([]);
    } finally {
      console.error = origError;
    }
  });

  it('EditorErrorBoundary isolates render errors with recovery UI and allows retry', () => {
    let shouldThrow = true;
    const onError = vi.fn();
    const origError = console.error;
    console.error = () => {};

    function ExplodingEditor() {
      if (shouldThrow) {
        throw new Error('Simulated editor crash');
      }
      return <div data-testid="editor-recovered">Editor OK</div>;
    }

    try {
      render(
        <EditorErrorBoundary onError={onError}>
          <ExplodingEditor />
        </EditorErrorBoundary>,
      );

      expect(screen.getByRole('alert')).toBeTruthy();
      expect(onError).toHaveBeenCalledTimes(1);

      shouldThrow = false;
      fireEvent.click(screen.getByRole('button', { name: /retry/i }));
      expect(screen.getByTestId('editor-recovered')).toBeTruthy();
    } finally {
      console.error = origError;
    }
  });

  it('WW-261: populates AgentStateScript workoutBlockIds on mount, controlled fill, and bridge.applyEdit with underlines visible regardless of cursor position', async () => {
    const readAgentState = (): AgentViewState => {
      const script = document.getElementById('agent-view-state');
      if (!script?.textContent) throw new Error('Missing #agent-view-state script');
      return JSON.parse(script.textContent) as AgentViewState;
    };

    const initialWorkoutDoc = '# Initial\n\n```time\n10:00 AMRAP\n10 Push-ups\n```\n';
    const onBlocksChange = vi.fn<(blocks: ScriptBlock[]) => void>();
    const { container, unmount } = render(
      <MemoryRouter>
        <AgentStateScript />
        <NoteEditor
          noteId="ww-261-mount"
          value={initialWorkoutDoc}
          onChange={() => {}}
          onBlocksChange={onBlocksChange}
          enablePreview
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(readAgentState().editor?.workoutBlockIds.length).toBe(1);
    });
    expect(await screen.findByRole('button', { name: 'Run' })).toBeTruthy();
    expect(container.querySelector('[class*="cm-metric-underline-"]')).toBeTruthy();
    unmount();

    // Controlled programmatic fill from empty note -> populated ```time block
    const filledDoc = '# Filled\n\n```time\n5:00 EMOM\n12 Air Squats\n```\n';
    const fillBlocksChange = vi.fn<(blocks: ScriptBlock[]) => void>();
    const fillRender = render(
      <MemoryRouter>
        <AgentStateScript />
        <NoteEditor
          noteId="ww-261-fill"
          value="# Filled\n"
          sourceRevision={1}
          onChange={() => {}}
          onBlocksChange={fillBlocksChange}
          enablePreview
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(readAgentState().editor?.workoutBlockIds).toEqual([]);
    });

    fillRender.rerender(
      <MemoryRouter>
        <AgentStateScript />
        <NoteEditor
          noteId="ww-261-fill"
          value={filledDoc}
          sourceRevision={2}
          onChange={() => {}}
          onBlocksChange={fillBlocksChange}
          enablePreview
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(readAgentState().editor?.workoutBlockIds.length).toBe(1);
    });
    expect(fillBlocksChange.mock.calls.at(-1)?.[0].length).toBe(1);
    expect(await screen.findByRole('button', { name: 'Run' })).toBeTruthy();
    expect(fillRender.container.querySelector('[class*="cm-metric-underline-"]')).toBeTruthy();

    // bridge.applyEdit updates AgentStateScript workoutBlockIds immediately
    const bridge = getActiveEditorBridge();
    expect(bridge).not.toBeNull();
    await act(async () => {
      await bridge!.applyEdit(
        '# Two Blocks\n\n```time\n5:00 EMOM\n12 Air Squats\n```\n\n```time\n3:00 AMRAP\n10 Burpees\n```\n',
      );
    });
    await waitFor(() => {
      expect(readAgentState().editor?.workoutBlockIds.length).toBe(2);
    });
  });

  it('WW-266: multiline typing inside a ```time block stays flat without +2 drift, registers markdownKeymap once, and compiles blocks', async () => {
    const readAgentState = (): AgentViewState => {
      const script = document.getElementById('agent-view-state');
      if (!script?.textContent) throw new Error('Missing #agent-view-state script');
      return JSON.parse(script.textContent) as AgentViewState;
    };

    const identities: EditorIdentitySnapshot[] = [];
    let view: EditorView | undefined;
    render(
      <MemoryRouter>
        <AgentStateScript />
        <NoteEditor
          noteId="ww-266-note"
          value={'# Daily\n\n'}
          onChange={() => {}}
          onIdentityChange={(snap) => identities.push(snap)}
          onViewCreated={(v) => {
            view = v;
          }}
          enablePreview
        />
      </MemoryRouter>,
    );
    expect(view).toBeDefined();

    // markdownKeymap must be registered exactly once (markdown({ addKeymap: false })).
    const markdownEnterRun = markdownKeymap.find((b) => b.key === 'Enter')?.run;
    expect(markdownEnterRun).toBeDefined();
    const markdownEnterBindings = view!.state
      .facet(keymap)
      .flat()
      .filter((b) => b.key === 'Enter' && b.run === markdownEnterRun);
    expect(markdownEnterBindings).toHaveLength(1);

    const typeText = (text: string) => {
      for (const ch of text) {
        act(() => {
          const head = view!.state.selection.main.head;
          view!.dispatch({
            changes: { from: head, to: head, insert: ch },
            selection: { anchor: head + 1 },
            userEvent: 'input.type',
          });
        });
      }
    };
    const pressEnter = () => {
      act(() => {
        fireEvent.keyDown(view!.contentDOM, { key: 'Enter', code: 'Enter' });
      });
    };

    act(() => {
      view!.dispatch({ selection: { anchor: view!.state.doc.length } });
      view!.focus();
    });

    typeText('```time');
    pressEnter();
    typeText('10:00 AMRAP');
    pressEnter();
    typeText('(3)');
    pressEnter();
    typeText('10 Push-ups');
    pressEnter();
    typeText('15 Air Squats');
    pressEnter();
    typeText('```');
    pressEnter();
    typeText('Post-workout notes');

    const doc = view!.state.doc.toString();
    expect(doc).toBe(
      '# Daily\n\n```time\n10:00 AMRAP\n(3)\n10 Push-ups\n15 Air Squats\n```\nPost-workout notes',
    );
    expect(doc).not.toMatch(/^[ \t]+/m);
    expect(Object.keys(identities.at(-1)?.blocks ?? {}).length).toBe(1);
    await waitFor(() => {
      expect(readAgentState().editor?.workoutBlockIds.length).toBe(1);
    });
  });

  it('WW-261: programmatic fill replacing an active ```time block never leaks TIMER or + Line below text and compiles cleanly', async () => {
    const readAgentState = (): AgentViewState => {
      const script = document.getElementById('agent-view-state');
      if (!script?.textContent) throw new Error('Missing #agent-view-state script');
      return JSON.parse(script.textContent) as AgentViewState;
    };

    const initialDoc = '# Existing\n\n```time\n10:00 AMRAP\n10 Push-ups\n```\n';
    const replacedDoc = '# Replaced\n\n```time\n5:00 EMOM\n12 Air Squats\n```\n';
    let view: EditorView | undefined;
    let latestValue = initialDoc;

    function ControlledFillHarness() {
      const [content, setContent] = useState(initialDoc);
      latestValue = content;
      return (
        <MemoryRouter>
          <AgentStateScript />
          <NoteEditor
            noteId="ww-261-active-timer-fill"
            value={content}
            onChange={(next) => {
              latestValue = next;
              setContent(next);
            }}
            onViewCreated={(v) => {
              view = v;
            }}
            enablePreview
          />
        </MemoryRouter>
      );
    }

    const rendered = render(<ControlledFillHarness />);
    expect(view).toBeDefined();

    // Place cursor inside the existing ```time block so both TIMER badge and + Line below mount.
    act(() => {
      view!.dispatch({ selection: { anchor: initialDoc.indexOf('10:00 AMRAP') } });
      view!.focus();
    });

    await waitFor(() => {
      expect(rendered.container.querySelector('.cm-wod-dialect-badge')).not.toBeNull();
      expect(rendered.container.querySelector('.cm-wod-exit-block-btn')).not.toBeNull();
    });

    const badge = rendered.container.querySelector('.cm-wod-dialect-badge') as HTMLElement;
    const exitBtn = rendered.container.querySelector('.cm-wod-exit-block-btn') as HTMLElement;
    expect(badge.textContent).toBe('');
    expect(exitBtn.textContent).toBe('');
    expect(view!.contentDOM.textContent ?? '').not.toContain('TIMER');
    expect(view!.contentDOM.textContent ?? '').not.toContain('+ Line below');

    // Programmatic replacement while TIMER and + Line below widgets are actively mounted.
    const bridge = getActiveEditorBridge();
    expect(bridge).not.toBeNull();
    await act(async () => {
      await bridge!.applyEdit(replacedDoc);
    });

    await waitFor(() => {
      expect(view!.state.doc.toString()).toBe(replacedDoc);
      expect(readAgentState().editor?.workoutBlockIds.length).toBe(1);
    });
    expect(latestValue).toBe(replacedDoc);
    expect(latestValue).not.toContain('TIMER');
    expect(latestValue).not.toContain('+ Line below');
    expect(await screen.findByRole('button', { name: 'Run' })).toBeTruthy();
    expect(rendered.container.querySelector('[class*="cm-metric-underline-"]')).toBeTruthy();
  });

  it('WW-223: applyTimerBlockWithEditor wraps populated unwrapped body, compiles workoutBlockIds, and places caret on first body line', async () => {
    const readAgentState = (): AgentViewState => {
      const script = document.getElementById('agent-view-state');
      if (!script?.textContent) throw new Error('Missing #agent-view-state script');
      return JSON.parse(script.textContent) as AgentViewState;
    };

    let view: EditorView | undefined;
    let triggerAddTimer: (() => void) | undefined;

    function ControlledTimerHarness() {
      const [content, setContent] = useState('# Tuesday\n\n10:00 AMRAP\n10 Push-ups\n15 Air Squats\n');
      triggerAddTimer = () => {
        applyTimerBlockWithEditor(content, setContent, 'ww-223-note');
      };
      return (
        <MemoryRouter>
          <AgentStateScript />
          <NoteEditor
            noteId="ww-223-note"
            value={content}
            onChange={setContent}
            onViewCreated={(v) => {
              view = v;
            }}
            enablePreview
          />
        </MemoryRouter>
      );
    }

    render(<ControlledTimerHarness />);
    expect(view).toBeDefined();

    await waitFor(() => {
      expect(readAgentState().editor?.workoutBlockIds).toEqual([]);
    });

    act(() => {
      triggerAddTimer?.();
    });

    await waitFor(() => {
      expect(view!.state.doc.toString()).toBe(
        '# Tuesday\n\n```time\n10:00 AMRAP\n10 Push-ups\n15 Air Squats\n```\n',
      );
      expect(readAgentState().editor?.workoutBlockIds.length).toBe(1);
    });

    // Caret lands on the first body line inside the wrapped ```time block (Q2)
    await waitFor(() => {
      const focus = getCursorFocusState(view!.state);
      expect(focus).not.toBeNull();
      expect(focus?.docLine).toBe(4);
    });
  });
});
