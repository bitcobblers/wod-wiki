import { afterEach, beforeEach, describe, expect, it, mock, spyOn, type Mock } from 'bun:test';
// React 19 only flushes updates inside act() when the test environment opts
// in; the historical full-suite run got this from a sibling file's global.
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
/**
 * Executor wiring regression: the ```query:table blocks NoteEditor renders
 * (queryBlockPreview) must execute against the app's QueryService singleton.
 * The UI package is store-free — it only renders what the injected executor
 * returns — so without the wiring every query block spins "Loading rows…"
 * forever, including the table auto-inserted on workout completion (#944).
 * This locks the seam: runFind is called with the block's parsed query and
 * the result renders; a late result save (onResultSaved notification) re-runs.
 *
 * The real queryService executes over the test host's InMemoryStorage; a spy
 * records the executor calls.
 */
import { useState } from 'react';
import { cleanup, act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { setupPlaygroundTestHost, type PlaygroundHostHandle } from '@/testing/host';
import { queryService } from '@/services/queryService';
import { NoteEditor } from '@/components/organisms/editor/NoteEditor';
import { notifyResultSaved } from '@/services/resultRecorder';

// CM6 measures via the jsdom window — same polyfills as the completion suite.
(window as any).requestAnimationFrame ??= (cb: FrameRequestCallback) => setTimeout(cb, 0);
(window as any).cancelAnimationFrame ??= (id: number) => clearTimeout(id);
const zeroRect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
(window.Range.prototype as any).getClientRects ??= () => [];
(window.Range.prototype as any).getBoundingClientRect ??= () => zeroRect;
(window.Element.prototype as any).getClientRects ??= () => [];

const DOC = 'Intro prose.\n\n```query:table\n:session{result:abc-123}\n```\n';

let host: PlaygroundHostHandle;
let runFind: Mock<typeof queryService.runFind>;

beforeEach(async () => {
  host = await setupPlaygroundTestHost();
  runFind = spyOn(queryService, 'runFind');
});

afterEach(async () => {
  cleanup();
  mock.restore();
  await host.cleanup();
});

describe('NoteEditor query block executor wiring', () => {
  it('executes rows blocks instead of spinning "Loading rows…" forever', async () => {
    render(<NoteEditor value={DOC} onChange={() => {}} noteId="journal/2026-08-02" />);

    // The block rendered (cursor sits outside it) and actually executed:
    // the resolved empty result paints RowsTable's empty state.
    expect(await screen.findByText('No workout logs matched this rows query.')).toBeDefined();
    expect(screen.queryByText('Loading rows…')).toBeNull();

    // The executor saw the block's result scope.
    await waitFor(() => expect(runFind).toHaveBeenCalled());
    const parsed = runFind.mock.calls[0][0] as { filters: { key: string; values: { value: string }[] }[] };
    const scope = parsed.filters.find((f) => f.key === 'result');
    expect(scope?.values[0]?.value).toBe('abc-123');
  });

  it('re-runs the query when a workout result is saved', async () => {
    render(<NoteEditor value={DOC} onChange={() => {}} noteId="journal/2026-08-02" />);
    await screen.findByText('No workout logs matched this rows query.');

    runFind.mock.calls.length = 0;
    notifyResultSaved({ id: 'r1' } as never);
    await waitFor(() => expect(runFind).toHaveBeenCalled());
  });

  it('renders populated session EventRecord rows in ```query:table inlays (results-widget-inlay)', async () => {
    await host.cleanup();
    host = await setupPlaygroundTestHost({
      world: {
        propertyNotes: [{ kind: 'effort', slug: 'kettlebell-swing', label: 'Kettlebell Swing' }],
        notes: [
          {
            id: 'journal/2099-09-01',
            title: 'Journal Result Widget Regression',
            type: 'journal',
            rawContent: '# Journal Result Widget Regression\n\n```time\nTimer: 1:00\n5 Burpees\n```\n',
          },
        ],
        sessions: [
          {
            id: 'WOD-341-journal-2099-09-01',
            noteId: 'journal/2099-09-01',
            events: [
              {
                grain: 'event',
                outputType: 'segment',
                effortSlug: 'kettlebell-swing',
                metrics: [
                  { type: 'effort', value: 'kettlebell-swing', origin: 'parser' },
                  { type: 'tis', value: 74, unit: 's', ...{ metadata: { canonicalKey: 'tis' } } },
                ],
              },
            ],
          },
        ],
      },
    });

    const populatedDoc = 'Intro prose.\n\n```query:table\n:segment{result:WOD-341-journal-2099-09-01}\n```\n';
    const { container } = render(<NoteEditor value={populatedDoc} onChange={() => {}} noteId="journal/2099-09-01" />);

    const table = await screen.findByTestId('tabular-table');
    expect(container.querySelector('.cm-query-block-preview')).toBeTruthy();
    await waitFor(() => {
      const tbody = table.querySelector('tbody');
      expect(tbody?.textContent).toContain('kettlebell-swing');
      expect(tbody?.textContent).toContain('74');
    });
  });

  it('reconciles mismatched or empty initial blocks without throwing Incomplete actionable block map', () => {
    const docWithTimer = '# My Note\n\n```time\n10:00\n```\n';
    expect(() => {
      render(
        <NoteEditor
          value={docWithTimer}
          noteBlocks={{}}
          sourceRevision={1}
          onChange={() => {}}
        />,
      );
    }).not.toThrow();
    expect(screen.getByRole('textbox')).toBeDefined();
  });

  it('preserves query block DOM node and avoids re-executing queries when typing prose with unstable parent callbacks', async () => {
    function ControlledHarness() {
      const [content, setContent] = useState(DOC);
      const [blocks, setBlocks] = useState<Record<string, any>>({});
      return (
        <NoteEditor
          value={content}
          noteBlocks={blocks}
          noteId="journal/2026-08-03"
          onChange={(next) => setContent(next)}
          onIdentityChange={(snap) => setBlocks(snap.blocks)}
          onBlocksChange={() => {}}
          onBlur={() => {}}
        />
      );
    }

    const { container } = render(<ControlledHarness />);
    expect(await screen.findByText('No workout logs matched this rows query.')).toBeDefined();
    const initialCalls = runFind.mock.calls.length;
    const beforeNode = container.querySelector('.cm-query-block-preview');
    expect(beforeNode).not.toBeNull();

    const cmHost = container.querySelector('.cm-note-editor') as { __codemirrorView?: any } | null;
    const view = cmHost?.__codemirrorView;
    expect(view).toBeDefined();

    // Type multiple keystrokes in prose above the query block (each one updates parent state
    // and recreates all inline parent callbacks).
    for (const ch of ['A', 'B', 'C', ' ']) {
      act(() => {
        view.dispatch({
          changes: { from: 0, to: 0, insert: ch },
          selection: { anchor: 1 },
        });
      });
    }

    const afterNode = container.querySelector('.cm-query-block-preview');
    expect(afterNode).toBe(beforeNode);
    expect(screen.queryByText('Loading rows…')).toBeNull();
    // Unrelated prose edits should not trigger query re-execution.
    expect(runFind.mock.calls.length).toBe(initialCalls);
  });

  it('peeks embedded query block result links on unmodified click while allowing Cmd/Ctrl+Click natively', async () => {
    await host.cleanup();
    host = await setupPlaygroundTestHost({
      world: {
        notes: [
          {
            id: 'note-fran-1',
            title: 'Fran Benchmark',
            type: 'note',
            rawContent: '# Fran Benchmark\n\n```wod\n21-15-9\n  Thruster\n  Pull-up\n```\n',
          },
        ],
      },
    });
    const onPeekEntity = mock(() => {});
    const noteQueryDoc = 'Intro prose.\n\n```query\n:note{}\n```\n';
    const { container } = render(
      <NoteEditor
        value={noteQueryDoc}
        onChange={() => {}}
        noteId="journal/2026-08-04"
        onPeekEntity={onPeekEntity}
      />,
    );

    const link = await waitFor(() => {
      const el = container.querySelector<HTMLAnchorElement>('.cm-query-block-preview a[href="/note/note-fran-1"]');
      expect(el).toBeTruthy();
      return el!;
    });

    // Cmd/Ctrl+Click must NOT intercept with Peek
    fireEvent.click(link, { metaKey: true, button: 0 });
    fireEvent.click(link, { ctrlKey: true, button: 0 });
    expect(onPeekEntity).not.toHaveBeenCalled();

    // Unmodified left-click opens Peek without leaving the live draft
    fireEvent.click(link, { button: 0 });
    expect(onPeekEntity).toHaveBeenCalledTimes(1);
    expect(onPeekEntity).toHaveBeenCalledWith({
      kind: 'note',
      noteId: 'note-fran-1',
      title: 'Fran Benchmark',
    });
  });
});
