import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import {
  autocompletion,
  completionStatus,
  currentCompletions,
  setSelectedCompletion,
  startCompletion,
} from '@codemirror/autocomplete';

const zeroRect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => zeroRect });
}

import {
  editorPreset,
  wodCompletionKeymap,
  wodIndentKeymap,
} from '../index';
import { sectionField } from './section-state';

const hosts: HTMLElement[] = [];

function createPresetView(
  docWithCaret: string,
  dialect: 'markdown' | 'wod' = 'markdown',
  extraExtensions: import('@codemirror/state').Extension[] = [],
) {
  const caret = docWithCaret.indexOf('|');
  const doc = caret >= 0 ? docWithCaret.slice(0, caret) + docWithCaret.slice(caret + 1) : docWithCaret;
  const host = document.createElement('div');
  document.body.appendChild(host);
  hosts.push(host);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: caret >= 0 ? caret : doc.length },
      extensions: [
        ...editorPreset({
          dialect,
          whiteboardScript: {
            efforts: () => [{ value: 'Back Squat', label: 'Back Squat' }],
          },
        }),
        ...extraExtensions,
      ],
    }),
    parent: host,
  });
  return view;
}

function pressKey(view: EditorView, key: string, opts: { shiftKey?: boolean } = {}) {
  return runScopeHandlers(
    view,
    new KeyboardEvent('keydown', { key, shiftKey: Boolean(opts.shiftKey), bubbles: true, cancelable: true }),
    'editor',
  );
}

function docWithCaret(view: EditorView): string {
  const doc = view.state.doc.toString();
  const pos = view.state.selection.main.head;
  return doc.slice(0, pos) + '|' + doc.slice(pos);
}

afterEach(() => {
  while (hosts.length) hosts.pop()?.remove();
});

describe('wodIndentKeymap', () => {
  it('preserves exact indent after rounds headers, keeps explicit Tab indent without compounding, and resets to col 0 on double-Enter inside ```time fences', () => {
    const view = createPresetView('```time\n(3)|\n```');
    try {
      expect(pressKey(view, 'Enter')).toBe(true);
      expect(docWithCaret(view)).toBe('```time\n(3)\n|\n```');

      // Explicit Tab indentation is preserved across Enter without compounding.
      pressKey(view, 'Tab');
      expect(docWithCaret(view)).toBe('```time\n(3)\n  |\n```');

      view.dispatch({ changes: { from: view.state.selection.main.head, insert: '10 Pull-ups' }, selection: { anchor: view.state.selection.main.head + 11 } });
      expect(pressKey(view, 'Enter')).toBe(true);
      expect(docWithCaret(view)).toBe('```time\n(3)\n  10 Pull-ups\n  |\n```');

      // Double-Enter on blank indented line resets cursor to col 0 without trailing spaces.
      expect(pressKey(view, 'Enter')).toBe(true);
      expect(docWithCaret(view)).toBe('```time\n(3)\n  10 Pull-ups\n\n|\n```');
    } finally {
      view.destroy();
    }
  });

  it('auto-continues + and - markers and exits cleanly on double-Enter inside ```log and standalone wod dialect', () => {
    for (const dialect of ['markdown', 'wod'] as const) {
      const initial = dialect === 'markdown' ? '```log\n  + 5 Burpees|\n```' : '  + 5 Burpees|';
      const view = createPresetView(initial, dialect);
      try {
        expect(pressKey(view, 'Enter')).toBe(true);
        expect(docWithCaret(view)).toBe(
          dialect === 'markdown' ? '```log\n  + 5 Burpees\n  + |\n```' : '  + 5 Burpees\n  + |',
        );

        expect(pressKey(view, 'Enter')).toBe(true);
        expect(docWithCaret(view)).toBe(
          dialect === 'markdown' ? '```log\n  + 5 Burpees\n\n|\n```' : '  + 5 Burpees\n\n|',
        );

        view.dispatch({
          changes: { from: view.state.selection.main.head, insert: '- 10 Air Squats' },
          selection: { anchor: view.state.selection.main.head + 15 },
        });
        expect(pressKey(view, 'Enter')).toBe(true);
        expect(docWithCaret(view)).toBe(
          dialect === 'markdown'
            ? '```log\n  + 5 Burpees\n\n- 10 Air Squats\n- |\n```'
            : '  + 5 Burpees\n\n- 10 Air Squats\n- |',
        );
        expect(pressKey(view, 'Enter')).toBe(true);
        expect(docWithCaret(view)).toBe(
          dialect === 'markdown'
            ? '```log\n  + 5 Burpees\n\n- 10 Air Squats\n\n|\n```'
            : '  + 5 Burpees\n\n- 10 Air Squats\n\n|',
        );
      } finally {
        view.destroy();
      }
    }
  });

  it('supports Tab and Shift-Tab indentation alongside marker and line indent', () => {
    const view = createPresetView('```time\n  |\n```');
    try {
      pressKey(view, 'Tab');
      expect(docWithCaret(view)).toBe('```time\n    |\n```');
      pressKey(view, 'Tab', { shiftKey: true });
      expect(docWithCaret(view)).toBe('```time\n  |\n```');
      pressKey(view, 'Tab', { shiftKey: true });
      expect(docWithCaret(view)).toBe('```time\n|\n```');

      view.dispatch({
        changes: { from: view.state.selection.main.head, insert: '  + ' },
        selection: { anchor: view.state.selection.main.head + 4 },
      });
      pressKey(view, 'Tab');
      expect(docWithCaret(view)).toBe('```time\n    + |\n```');
    } finally {
      view.destroy();
    }
  });

  it('does not hijack Markdown prose lists, query blocks, or opening/closing fence lines', () => {
    const prose = createPresetView('- item|');
    try {
      pressKey(prose, 'Enter');
      expect(docWithCaret(prose)).toBe('- item\n- |');
    } finally {
      prose.destroy();
    }

    const query = createPresetView('```query\n(3)|\n```');
    try {
      pressKey(query, 'Enter');
      // Outside time/log fence bodies, default newline handler runs untouched.
      expect(docWithCaret(query)).toBe('```query\n(3)\n|\n```');
    } finally {
      query.destroy();
    }

    const fenceOpen = createPresetView('```time|\n(3)\n```');
    try {
      pressKey(fenceOpen, 'Enter');
      expect(docWithCaret(fenceOpen)).toBe('```time\n|\n(3)\n```');
    } finally {
      fenceOpen.destroy();
    }

    const fenceClose = createPresetView('```time\n(3)\n```|');
    try {
      pressKey(fenceClose, 'Enter');
      expect(docWithCaret(fenceClose)).toBe('```time\n(3)\n```\n|');
    } finally {
      fenceClose.destroy();
    }
  });

  it('cooperates with wodCompletionKeymap so unselected Enter closes completion and inserts newline while selected Enter accepts', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const view = new EditorView({
      state: EditorState.create({
        doc: '```time\n3 rounds\n```',
        selection: { anchor: '```time\n3 rounds'.length },
        extensions: [
          sectionField,
          wodCompletionKeymap,
          wodIndentKeymap,
          autocompletion({
            selectOnOpen: false,
            interactionDelay: 0,
            override: [() => ({ from: '```time\n3 rounds'.length - 6, options: [{ label: 'rounds', type: 'unit' }] })],
          }),
        ],
      }),
      parent: host,
    });

    try {
      startCompletion(view);
      await vi.waitFor(() => expect(completionStatus(view.state)).toBe('active'));
      pressKey(view, 'Enter');
      expect(completionStatus(view.state)).toBeNull();
      expect(docWithCaret(view)).toBe('```time\n3 rounds\n|\n```');

      view.dispatch({
        changes: { from: '```time\n'.length, to: view.state.doc.length - '\n```'.length, insert: '3 r' },
        selection: { anchor: '```time\n3 r'.length },
      });
      startCompletion(view);
      await vi.waitFor(() => expect(completionStatus(view.state)).toBe('active'));
      const idx = currentCompletions(view.state).findIndex((o) => o.label === 'rounds');
      view.dispatch({ effects: setSelectedCompletion(idx) });
      pressKey(view, 'Enter');
      expect(docWithCaret(view)).toBe('```time\n3 rounds|\n```');
    } finally {
      view.destroy();
    }
  });

  it('keeps multiline typing inside an unclosed ```time block flat with zero +2 drift and compiles a time section (WW-266)', () => {
    const typeText = (view: EditorView, text: string) => {
      for (const ch of text) {
        const head = view.state.selection.main.head;
        view.dispatch({
          changes: { from: head, insert: ch },
          selection: { anchor: head + ch.length },
          userEvent: 'input.type',
        });
      }
    };

    const view = createPresetView('# Morning|');
    try {
      expect(pressKey(view, 'Enter')).toBe(true);
      expect(pressKey(view, 'Enter')).toBe(true);
      typeText(view, '```time');
      expect(pressKey(view, 'Enter')).toBe(true);
      expect(docWithCaret(view)).toBe('# Morning\n\n```time\n|');

      typeText(view, '10:00 AMRAP');
      expect(pressKey(view, 'Enter')).toBe(true);
      expect(docWithCaret(view)).toBe('# Morning\n\n```time\n10:00 AMRAP\n|');

      typeText(view, '(3)');
      expect(pressKey(view, 'Enter')).toBe(true);
      expect(docWithCaret(view)).toBe('# Morning\n\n```time\n10:00 AMRAP\n(3)\n|');

      typeText(view, '10 Push-ups');
      expect(pressKey(view, 'Enter')).toBe(true);
      expect(docWithCaret(view)).toBe('# Morning\n\n```time\n10:00 AMRAP\n(3)\n10 Push-ups\n|');

      typeText(view, '15 Air Squats');
      expect(pressKey(view, 'Enter')).toBe(true);
      expect(docWithCaret(view)).toBe('# Morning\n\n```time\n10:00 AMRAP\n(3)\n10 Push-ups\n15 Air Squats\n|');

      typeText(view, '```');
      expect(pressKey(view, 'Enter')).toBe(true);
      typeText(view, 'Post-workout notes');

      const doc = view.state.doc.toString();
      expect(doc).toBe('# Morning\n\n```time\n10:00 AMRAP\n(3)\n10 Push-ups\n15 Air Squats\n```\nPost-workout notes');
      expect(doc).not.toMatch(/^[ \t]+/m);

      const timeSections = view.state.field(sectionField).sections.filter((s) => s.type === 'time');
      expect(timeSections).toHaveLength(1);
    } finally {
      view.destroy();
    }
  });

  it('normalizes an already-indented closing fence back to column 0 on Enter so subsequent prose does not inherit indent', () => {
    const view = createPresetView('```time\n(3)\n  10 Push-ups\n  ```|');
    try {
      expect(pressKey(view, 'Enter')).toBe(true);
      expect(docWithCaret(view)).toBe('```time\n(3)\n  10 Push-ups\n```\n|');
    } finally {
      view.destroy();
    }
  });

  it('snaps typed and pasted indented closing fences (backtick and tilde) to column 0 from explicit Tab indentation', () => {
    const typeText = (view: EditorView, text: string) => {
      for (const ch of text) {
        const head = view.state.selection.main.head;
        view.dispatch({
          changes: { from: head, insert: ch },
          selection: { anchor: head + ch.length },
          userEvent: 'input.type',
        });
      }
    };

    // Typed closing ``` on explicitly Tab-indented line snaps to col 0.
    const typedBacktick = createPresetView('# Fence Regression\n\n```time\n(3)\n  10 Push-ups\n  |');
    try {
      typeText(typedBacktick, '```');
      expect(docWithCaret(typedBacktick)).toBe('# Fence Regression\n\n```time\n(3)\n  10 Push-ups\n```|');
      expect(pressKey(typedBacktick, 'Enter')).toBe(true);
      typeText(typedBacktick, 'Post-workout notes');

      const doc = typedBacktick.state.doc.toString();
      expect(doc).toBe('# Fence Regression\n\n```time\n(3)\n  10 Push-ups\n```\nPost-workout notes');
      expect(doc).not.toMatch(/^[ \t]+```/m);
      expect(typedBacktick.state.field(sectionField).sections.filter((s) => s.type === 'time')).toHaveLength(1);
    } finally {
      typedBacktick.destroy();
    }

    // Pasted closing ``` on indented line snaps to col 0.
    const pastedBacktick = createPresetView('```time\n(3)\n  10 Push-ups\n  |');
    try {
      const head = pastedBacktick.state.selection.main.head;
      pastedBacktick.dispatch({
        changes: { from: head, insert: '```' },
        selection: { anchor: head + 3 },
        userEvent: 'input.paste',
      });
      expect(docWithCaret(pastedBacktick)).toBe('```time\n(3)\n  10 Push-ups\n```|');
    } finally {
      pastedBacktick.destroy();
    }

    // Typed and pasted closing ~~~ on indented line snap to col 0.
    const typedTilde = createPresetView('~~~time\n(3)\n  10 Push-ups\n  |');
    try {
      typeText(typedTilde, '~~~');
      expect(docWithCaret(typedTilde)).toBe('~~~time\n(3)\n  10 Push-ups\n~~~|');
    } finally {
      typedTilde.destroy();
    }

    const pastedTilde = createPresetView('~~~time\n(3)\n  10 Push-ups\n  |');
    try {
      const head = pastedTilde.state.selection.main.head;
      pastedTilde.dispatch({
        changes: { from: head, insert: '~~~' },
        selection: { anchor: head + 3 },
        userEvent: 'input.paste',
      });
      expect(docWithCaret(pastedTilde)).toBe('~~~time\n(3)\n  10 Push-ups\n~~~|');
    } finally {
      pastedTilde.destroy();
    }
  });
});
