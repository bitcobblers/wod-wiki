import React, { useState } from 'react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { EditorView } from '@codemirror/view';
import {
  saveScopedPropertyOverride,
  MetricType,
  ParsedCodeStatement,
  type ICodeStatement,
  type IMetric,
} from '@bitcobblers/wod-wiki-engine';
import type { EditorSection } from '@bitcobblers/wod-wiki-ui/extensions';
import type { EditorState } from '@codemirror/state';
import { NoteEditor, parseEntityPeekUrl } from '@/components/organisms/editor/NoteEditor';
import { MetricInlinePanel } from '@/components/organisms/editor/MetricInlinePanel';
import { getActivePeekBridge } from '@/agent/surfaceBridges';
import { getAppEffortRegistry, getAppEquipmentRegistry, storageService } from '@/hooks/useBrowserServices';
import { notebookService } from '@/services/NotebookService';
import { TEST_IDS } from '@/lib/testIds';
import { renderWithPlaygroundHost, setupPlaygroundTestHost, type PlaygroundHostHandle } from '@/testing/host';
import { exportPlaygroundUiToolsManifest, uiPeekEntitySchema } from '../../agent/uiToolSpecs';
import { NavProvider, useNav } from '../../nav/NavContext';
import { journalSchedule } from '../../services/journalSchedule';
import { EntityPeekDrawer, type EntityPeekTarget } from './EntityPeekDrawer';
import { MobileDetentSheet } from './MobileDetentSheet';
import { WhiteboardInspectorDrawer } from '@/components/organisms/editor/whiteboard-inspector/WhiteboardInspectorDrawer';
import * as feedCatalog from '@/services/feed/feedCatalog';

const zeroRect = {
  x: 0,
  y: 0,
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  width: 0,
  height: 0,
  toJSON: () => ({}),
};
Object.defineProperty(window.Range.prototype, 'getClientRects', {
  configurable: true,
  value: () => [],
});
Object.defineProperty(window.Range.prototype, 'getBoundingClientRect', {
  configurable: true,
  value: () => zeroRect,
});

const originalMatchMedia = window.matchMedia;

function setDesktopMatchMedia() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

describe('EntityPeekDrawer', () => {
  let host: PlaygroundHostHandle | undefined;

  beforeEach(async () => {
    setDesktopMatchMedia();
    host = await setupPlaygroundTestHost({
      world: {
        propertyNotes: [
          {
            kind: 'effort',
            slug: 'back-squat',
            label: 'Back Squat',
            aliases: ['bs', 'barbell squat'],
            baseAttributes: {
              met: 7.5,
              discipline: 'strength',
              intensityTier: 'high',
            },
          },
          {
            kind: 'equipment',
            slug: 'kettlebell',
            label: 'Kettlebell',
            aliases: ['kb', 'bell'],
          },
          {
            kind: 'effort',
            slug: 'swing',
            label: 'Swing',
            aliases: ['swings'],
          },
          {
            kind: 'tag',
            slug: 'strength',
            label: 'strength',
          },
        ],
      },
    });
  });

  afterEach(async () => {
    cleanup();
    vi.restoreAllMocks();
    await host?.cleanup();
    host = undefined;
    if (originalMatchMedia) {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
    }
  });

  it('renders nothing when target is null', () => {
    render(<EntityPeekDrawer target={null} onClose={vi.fn()} />);
    expect(screen.queryByTestId(TEST_IDS.ENTITY_PEEK_DRAWER)).toBeNull();
  });

  it('previews an Effort with discipline, MET, intensity, aliases, scoped overrides, top 5 notes, and View all N link', async () => {
    // Seed 6 notes referencing back-squat
    for (let i = 1; i <= 6; i++) {
      await storageService.saveNoteSource({
        noteId: `squat-note-${i}`,
        rawContent: `# Squat Day ${i}\n\n\`\`\`time\n5x5 Back Squat @100kg\n\`\`\`\n`,
        expectedSourceRevision: 0,
        createdAt: 1_700_000_000_000 + i * 1000,
        metadata: { title: `Squat Day ${i}`, type: 'note' },
      });
    }

    await saveScopedPropertyOverride(storageService.storage, {
      targetNotebookId: 'notebook/fall-cycle',
      kind: 'effort',
      slug: 'back-squat',
      rawContent: [
        '---',
        'id: ov-bs',
        'slug: back-squat',
        'label: Back Squat (Paused)',
        'baseAttributes:',
        '  met: 8.0',
        '  discipline: strength',
        '---',
      ].join('\n'),
      title: 'Back Squat (Paused)',
    });

    const onClose = vi.fn();
    render(
      <EntityPeekDrawer
        target={{ kind: 'effort', slug: 'back-squat' }}
        onClose={onClose}
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    expect(drawer.tagName).toBe('ASIDE');
    expect(drawer.getAttribute('role')).toBe('complementary');
    expect(drawer.getAttribute('aria-label')).toBe('Entity Peek Drawer');
    expect(drawer.className).toContain('w-[340px]');

    await waitFor(() => {
      expect(drawer.textContent).toContain('Back Squat');
      expect(drawer.textContent).toContain('back-squat');
      expect(drawer.textContent).toContain('strength');
      expect(drawer.textContent).toContain('7.5');
      expect(drawer.textContent).toContain('high');
      expect(drawer.textContent).toContain('barbell squat');
      expect(drawer.textContent).toContain('Scoped Overrides (1)');
      expect(drawer.textContent).toContain('fall-cycle');
      expect(drawer.textContent).toContain('Used in Notes (6)');
    });

    // Top 5 newest notes rendered (Squat Day 6..2), oldest (#1) capped out
    expect(drawer.textContent).toContain('Squat Day 6');
    expect(drawer.textContent).toContain('Squat Day 2');
    expect(drawer.textContent).not.toContain('Squat Day 1');

    const viewAll = screen.getByTestId(TEST_IDS.ENTITY_PEEK_VIEW_ALL_NOTES);
    expect(viewAll.textContent).toContain('View all 6 in Notes →');
    expect(viewAll.getAttribute('href')).toContain('/notes?q=');

    const openFull = screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL);
    expect(openFull.getAttribute('href')).toBe('/effort/back-squat');

    const filterNotes = screen.getByTestId(TEST_IDS.ENTITY_PEEK_FILTER_NOTES);
    expect(filterNotes.getAttribute('href')).toContain('/notes?q=');
    expect(decodeURIComponent(filterNotes.getAttribute('href') ?? '')).toContain(':note{effort:back-squat}');
  });

  it('previews Equipment with aliases and related notes capped at 5', async () => {
    for (let i = 1; i <= 6; i++) {
      await storageService.saveNoteSource({
        noteId: `kb-note-${i}`,
        rawContent: `# KB Session ${i}\n\n\`\`\`time\n20 Kettlebell Swing @24kg\n\`\`\`\n`,
        expectedSourceRevision: 0,
        createdAt: 1_700_000_000_000 + i * 1000,
        metadata: { title: `KB Session ${i}`, type: 'note' },
      });
    }

    render(
      <EntityPeekDrawer
        target={{ kind: 'equipment', slug: 'kettlebell' }}
        onClose={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('Kettlebell');
      expect(drawer.textContent).toContain('kettlebell');
      expect(drawer.textContent).toContain('kb');
      expect(drawer.textContent).toContain('Related Notes (6)');
    });

    const viewAll = screen.getByTestId(TEST_IDS.ENTITY_PEEK_VIEW_ALL_NOTES);
    expect(viewAll.textContent).toContain('View all 6 in Notes →');
    expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL).getAttribute('href')).toBe('/equipment/kettlebell');
  });

  it('previews a Tag with category, note count, and top 5 notes', async () => {
    for (let i = 1; i <= 6; i++) {
      await storageService.saveNoteSource({
        noteId: `tag-note-${i}`,
        rawContent: `# Strength Block ${i}\n`,
        expectedSourceRevision: 0,
        createdAt: 1_700_000_000_000 + i * 1000,
        metadata: { title: `Strength Block ${i}`, type: 'note', tags: ['strength'] },
      });
      await storageService.setNoteTags(`tag-note-${i}`, [{ label: 'strength', type: 'domain' }]);
    }

    render(
      <EntityPeekDrawer
        target={{ kind: 'tag', tagType: 'domain', label: 'strength' }}
        onClose={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('#strength');
      expect(drawer.textContent).toContain('domain');
      expect(drawer.textContent).toContain('Top Notes (6)');
      expect(drawer.textContent).toContain('Strength Block 6');
    });

    expect(drawer.textContent).not.toContain('Strength Block 1');
    expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_VIEW_ALL_NOTES).textContent).toContain('View all 6 in Notes →');
    expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL).getAttribute('href')).toBe('/t/domain/strength');
  });

  it('creates an Effort, Equipment, or Tag inline from an unrecognized term via commitReferenceNote without leaving the editor', async () => {
    const onCreated = vi.fn();

    // 1. Create Effort
    const { rerender } = render(
      <EntityPeekDrawer
        target={{ kind: 'unrecognized', term: 'ring dip' }}
        onClose={vi.fn()}
        onCreatedReference={onCreated}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_CREATE_FORM)).toBeDefined();
    expect((screen.getByTestId(TEST_IDS.ENTITY_PEEK_CREATE_LABEL) as HTMLInputElement).value).toBe('Ring Dip');
    expect((screen.getByTestId(TEST_IDS.ENTITY_PEEK_CREATE_SLUG) as HTMLInputElement).value).toBe('ring-dip');

    fireEvent.click(screen.getByTestId(TEST_IDS.ENTITY_PEEK_CREATE_SUBMIT));

    await waitFor(async () => {
      expect(onCreated).toHaveBeenCalledTimes(1);
      const saved = await storageService.getEffort('ring-dip');
      expect(saved?.label).toBe('Ring Dip');
      expect(getAppEffortRegistry().resolve('ring-dip')?.slug).toBe('ring-dip');
    });
    expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL).getAttribute('href')).toBe('/effort/ring-dip');

    // 2. Create Equipment
    rerender(
      <EntityPeekDrawer
        target={{ kind: 'unrecognized', term: 'macebell' }}
        onClose={vi.fn()}
        onCreatedReference={onCreated}
      />,
    );

    const kindGroup = screen.getByTestId(TEST_IDS.ENTITY_PEEK_CREATE_KIND);
    fireEvent.click(within(kindGroup).getByRole('button', { name: /^equipment$/i }));
    fireEvent.click(screen.getByTestId(TEST_IDS.ENTITY_PEEK_CREATE_SUBMIT));

    await waitFor(async () => {
      expect(onCreated).toHaveBeenCalledTimes(2);
      const savedEq = await storageService.getEquipment('macebell');
      expect(savedEq?.label).toBe('Macebell');
      expect(getAppEquipmentRegistry().resolve('macebell')?.slug).toBe('macebell');
    });
    expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL).getAttribute('href')).toBe('/equipment/macebell');

    // 3. Create Tag
    rerender(
      <EntityPeekDrawer
        target={{ kind: 'unrecognized', term: '#grip-work' }}
        onClose={vi.fn()}
        onCreatedReference={onCreated}
      />,
    );

    const catSelect = screen.getByTestId(TEST_IDS.ENTITY_PEEK_CREATE_CATEGORY) as HTMLSelectElement;
    fireEvent.change(catSelect, { target: { value: 'domain' } });
    fireEvent.click(screen.getByTestId(TEST_IDS.ENTITY_PEEK_CREATE_SUBMIT));

    await waitFor(async () => {
      expect(onCreated).toHaveBeenCalledTimes(3);
      const savedTag = await storageService.getTagByLabel('grip-work');
      expect(savedTag?.label).toBe('grip-work');
      expect(savedTag?.type).toBe('domain');
    });
    expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL).getAttribute('href')).toBe('/t/domain/grip-work');
  });

  it('previews a Note with tags, first WOD block preview, M:N schedule count, and session count', async () => {
    const noteId = 'note-fran-1';
    const savedNote = await storageService.saveNoteSource({
      noteId,
      rawContent: '# Fran Benchmark\n\nClassic sprint couplet.\n\n```time\n(21-15-9)\n  Thruster @43kg\n  Pull-up\n```\n',
      expectedSourceRevision: 0,
      metadata: { title: 'Fran Benchmark', type: 'note', tags: ['benchmark', 'conditioning'] },
    });
    const wodBlock = Object.values(savedNote.blocks).find((b) => b.kind === 'wod')!;
    await storageService.setNoteTags(noteId, [{ label: 'benchmark', type: 'format' }]);
    await journalSchedule.scheduleNote({ noteId, date: '2026-11-22' });
    await journalSchedule.scheduleNote({ noteId, date: '2026-11-29' });
    await storageService.saveSession({
      id: 'sess-fran-1',
      noteId,
      blockId: wodBlock.id,
      blockVersion: wodBlock.version,
      noteSourceRevision: savedNote.sourceRevision,
      startTime: 1_700_000_000_000,
      endTime: 1_700_000_198_000,
      duration: 198_000,
      completed: true,
      createdAt: 1_700_000_198_000,
      status: 'completed',
    });

    render(
      <EntityPeekDrawer
        target={{ kind: 'note', noteId }}
        onClose={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('Fran Benchmark');
      expect(drawer.textContent).toContain('#benchmark');
      expect(drawer.textContent).toContain('#conditioning');
      expect(drawer.textContent).toContain('Thruster @43kg');
      expect(drawer.textContent).toContain('2 days');
      expect(drawer.textContent).toContain('1 logged');
    });

    expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL).getAttribute('href')).toBe('/note/note-fran-1');
  });

  it('previews a Notebook with description, note count, and recent 5 notes', async () => {
    const nb = await notebookService.create('Fall Strength', 'Heavy barbell progression', '🏋️');
    for (let i = 1; i <= 6; i++) {
      const saved = await storageService.saveNoteSource({
        noteId: `fall-note-${i}`,
        rawContent: `# Week ${i} Squat\n`,
        expectedSourceRevision: 0,
        createdAt: 1_700_000_000_000 + i * 1000,
        metadata: { title: `Week ${i} Squat`, type: 'note' },
      });
      await notebookService.moveNote(saved.id, nb.notebookId);
    }

    render(
      <EntityPeekDrawer
        target={{ kind: 'notebook', slug: nb.slug }}
        onClose={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('Fall Strength');
      expect(drawer.textContent).toContain('Heavy barbell progression');
      expect(drawer.textContent).toContain('Recent Notes (6)');
      expect(drawer.textContent).toContain('Week 6 Squat');
    });

    expect(drawer.textContent).not.toContain('Week 1 Squat');
    expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_VIEW_ALL_NOTES).textContent).toContain('View all 6 in Notes →');
    expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL).getAttribute('href')).toBe(`/notebook/${nb.slug}`);
  });

  it('dismisses on Escape, close button (with mobile min-h-11 target), and backdrop click', async () => {
    const onClose = vi.fn();
    render(
      <EntityPeekDrawer
        target={{ kind: 'effort', slug: 'back-squat' }}
        onClose={onClose}
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('Back Squat');
    });

    const closeBtn = screen.getByTestId(TEST_IDS.ENTITY_PEEK_CLOSE);
    expect(closeBtn.className).toContain('max-lg:min-h-11');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByTestId(TEST_IDS.ENTITY_PEEK_BACKDROP));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('routes MetricInlinePanel Effort, Equipment, Tag, and unrecognized clicks to onPeekEntity and closes peek on drawer open', () => {
    const onPeekEntity = vi.fn();
    const onClosePeek = vi.fn();
    const onToggleDrawer = vi.fn();

    const statement: ICodeStatement = new ParsedCodeStatement({
      id: 0,
      line: 1,
      raw: '10 Back Squat #strength #mystery-tag Zercher',
      metrics: [
        {
          type: MetricType.Effort,
          value: 'Back Squat',
          image: 'Back Squat',
          origin: 'parser',
          metadata: {
            references: {
              matched: 'whole',
              source: 'Back Squat',
              refs: [
                { kind: 'effort', slug: 'back-squat', label: 'Back Squat' },
                { kind: 'equipment', slug: 'kettlebell', label: 'Kettlebell' },
              ],
            },
          },
        } as IMetric,
        {
          type: 'domain',
          value: 'strength',
          image: '#strength',
          origin: 'parser',
          metadata: {
            tagReference: { slug: 'strength', label: 'strength', functions: [] },
          },
        } as IMetric,
        {
          type: MetricType.Effort,
          value: 'Zercher',
          image: 'Zercher',
          origin: 'parser',
          metadata: {
            references: {
              matched: 'none',
              source: 'Zercher',
              diagnostics: [{ reason: 'unknown-effort', message: 'Unknown effort', token: 'Zercher' }],
            },
          },
        } as IMetric,
        {
          type: MetricType.Custom,
          value: '#mystery-tag',
          image: '#mystery-tag',
          origin: 'parser',
        } as IMetric,
      ] as unknown as ConstructorParameters<typeof ParsedCodeStatement>[0]['metrics'],
    });

    const section: EditorSection = {
      id: 's1',
      type: 'time',
      from: 0,
      to: 60,
      contentFrom: 8,
      contentTo: 55,
      startLine: 1,
      endLine: 3,
    };

    const mockView = {
      coordsAtPos: () => ({ top: 20, bottom: 40, left: 10, right: 80 }),
      dom: { getBoundingClientRect: () => ({ top: 0, left: 0, width: 600, height: 240 }) },
      contentDOM: { getBoundingClientRect: () => ({ left: 0, width: 600 }) },
      state: {} as unknown as EditorState,
    };

    render(
      <MetricInlinePanel
        view={mockView as unknown as EditorView}
        cursorVersion={1}
        drawerOpen={false}
        onPeekEntity={onPeekEntity}
        onClosePeek={onClosePeek}
        onToggleDrawer={onToggleDrawer}
        getCursorFocusState={() => ({
          section,
          statement,
          cursorLine: 2,
          lineFrom: 8,
          lineTo: 52,
          focusedMetric: null,
        })}
      />,
    );

    fireEvent.click(screen.getByText('Back Squat').closest('button')!);
    expect(onPeekEntity).toHaveBeenLastCalledWith({
      kind: 'effort',
      slug: 'back-squat',
      label: 'Back Squat',
    });

    fireEvent.click(screen.getByText('Kettlebell').closest('button')!);
    expect(onPeekEntity).toHaveBeenLastCalledWith({
      kind: 'equipment',
      slug: 'kettlebell',
      label: 'Kettlebell',
    });

    fireEvent.click(screen.getByText('strength').closest('button')!);
    expect(onPeekEntity).toHaveBeenLastCalledWith({
      kind: 'tag',
      label: 'strength',
    });

    fireEvent.click(screen.getByTestId('editor-define-token'));
    expect(onPeekEntity).toHaveBeenLastCalledWith({
      kind: 'unrecognized',
      term: 'Zercher',
    });

    fireEvent.click(screen.getByText('#mystery-tag'));
    expect(onPeekEntity).toHaveBeenLastCalledWith({
      kind: 'unrecognized',
      term: '#mystery-tag',
    });

    // Opening Token Inspector Drawer calls onClosePeek
    fireEvent.click(screen.getByTestId(TEST_IDS.EDITOR_INSPECTOR_DRAWER_TOGGLE));
    expect(onClosePeek).toHaveBeenCalledTimes(1);
    expect(onToggleDrawer).toHaveBeenCalledTimes(1);
  });

  it('enforces mutual exclusion between NoteEditor WhiteboardInspectorDrawer and EntityPeekDrawer, and preserves normal cursor clicks in edit mode', async () => {
    const doc = '# Strength\n\n```time\n10 Back Squat @100kg\n```';
    let editorView: EditorView | undefined;

    function TestNoteSurface() {
      const [peekTarget, setPeekTarget] = useState<EntityPeekTarget | null>(null);
      return (
        <div>
          <NoteEditor
            value={doc}
            onChange={() => {}}
            onPeekEntity={(t) => setPeekTarget(t)}
            onClosePeek={() => setPeekTarget(null)}
            onViewCreated={(v) => {
              editorView = v;
            }}
          />
          <EntityPeekDrawer
            target={peekTarget}
            onClose={() => setPeekTarget(null)}
          />
        </div>
      );
    }

    render(<TestNoteSurface />);
    expect(editorView).toBeDefined();

    const coordsSpy = vi.spyOn(editorView!, 'coordsAtPos').mockReturnValue({
      left: 24,
      right: 160,
      top: 24,
      bottom: 44,
    });

    try {
      const squatOffset = doc.indexOf('Back Squat') + 2;
      act(() => {
        editorView!.dispatch({ selection: { anchor: squatOffset } });
        editorView!.focus();
      });

      // 1. Open WhiteboardInspectorDrawer first
      const drawerToggle = await screen.findByTestId(TEST_IDS.EDITOR_INSPECTOR_DRAWER_TOGGLE);
      act(() => {
        fireEvent.click(drawerToggle);
      });
      expect(await screen.findByTestId(TEST_IDS.EDITOR_INSPECTOR_DRAWER)).toBeDefined();
      expect(screen.queryByTestId(TEST_IDS.ENTITY_PEEK_DRAWER)).toBeNull();

      // 2. Plain click in editor body does NOT hijack normal editing to open peek
      const posSpy = vi.spyOn(editorView!, 'posAtCoords').mockReturnValue(squatOffset);
      act(() => {
        fireEvent.click(editorView!.contentDOM, { button: 0 });
      });
      expect(screen.queryByTestId(TEST_IDS.ENTITY_PEEK_DRAWER)).toBeNull();

      // 3. Clicking Back Squat pill in MetricInlinePanel opens EntityPeekDrawer AND closes WhiteboardInspectorDrawer
      const strip = await screen.findByTestId(TEST_IDS.EDITOR_TOKEN_STRIP);
      const effortBtn = within(strip).getByText('Back Squat').closest('button')!;
      act(() => {
        fireEvent.click(effortBtn);
      });

      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER)).toBeDefined();
        expect(screen.queryByTestId(TEST_IDS.EDITOR_INSPECTOR_DRAWER)).toBeNull();
      });

      // 4. Re-opening WhiteboardInspectorDrawer closes EntityPeekDrawer
      act(() => {
        fireEvent.click(screen.getByTestId(TEST_IDS.EDITOR_INSPECTOR_DRAWER_TOGGLE));
      });
      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.EDITOR_INSPECTOR_DRAWER)).toBeDefined();
        expect(screen.queryByTestId(TEST_IDS.ENTITY_PEEK_DRAWER)).toBeNull();
      });

      // 5. Ctrl+Click on an editor reference opens EntityPeekDrawer and closes WhiteboardInspectorDrawer
      act(() => {
        fireEvent.click(editorView!.contentDOM, { button: 0, ctrlKey: true });
      });
      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER)).toBeDefined();
        expect(screen.queryByTestId(TEST_IDS.EDITOR_INSPECTOR_DRAWER)).toBeNull();
      });

      // 6. WebMCP peekBridge exposes status/open/close cleanly
      const bridge = getActivePeekBridge();
      expect(bridge).not.toBeNull();
      expect(bridge!.getTarget()).toEqual({
        kind: 'effort',
        slug: 'back-squat',
        label: 'Back Squat',
      });

      act(() => {
        bridge!.openPeek({ kind: 'equipment', slug: 'kettlebell' });
      });
      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER).textContent).toContain('Kettlebell');
      });

      act(() => {
        bridge!.closePeek();
      });
      await waitFor(() => {
        expect(screen.queryByTestId(TEST_IDS.ENTITY_PEEK_DRAWER)).toBeNull();
      });

      posSpy.mockRestore();
    } finally {
      coordsSpy.mockRestore();
    }
  });

  it('triggers onPeekEntity on plain click in readonly mode for inline references and frontmatter URLs', async () => {
    const doc = '---\ntitle: Read Mode\n---\n\n```time\n10 Back Squat\n```\n';
    const onPeekEntity = vi.fn();
    let editorView: EditorView | undefined;

    render(
      <NoteEditor
        value={doc}
        onChange={() => {}}
        readonly
        onPeekEntity={onPeekEntity}
        onViewCreated={(v) => {
          editorView = v;
        }}
      />,
    );
    expect(editorView).toBeDefined();

    const squatOffset = doc.indexOf('Back Squat') + 2;
    const posSpy = vi.spyOn(editorView!, 'posAtCoords').mockReturnValue(squatOffset);
    try {
      act(() => {
        fireEvent.click(editorView!.contentDOM, { button: 0 });
      });
      expect(onPeekEntity).toHaveBeenCalledWith({
        kind: 'effort',
        slug: 'back-squat',
        label: 'Back Squat',
      });
    } finally {
      posSpy.mockRestore();
    }

    expect(parseEntityPeekUrl('/effort/back-squat')).toEqual({ kind: 'effort', slug: 'back-squat' });
    expect(parseEntityPeekUrl('/equipment/kettlebell')).toEqual({ kind: 'equipment', slug: 'kettlebell' });
    expect(parseEntityPeekUrl('/t/domain/strength')).toEqual({ kind: 'tag', tagType: 'domain', label: 'strength' });
    expect(parseEntityPeekUrl('/note/abc-123')).toEqual({ kind: 'note', noteId: 'abc-123' });
    expect(parseEntityPeekUrl('/notebook/fall-cycle')).toEqual({ kind: 'notebook', slug: 'fall-cycle' });
    expect(parseEntityPeekUrl('/day/2026-11-22')).toEqual({ kind: 'day', date: '2026-11-22' });
  });

  it('registers ui_peek_entity in Playground UI WebMCP tool manifest with valid schema', async () => {
    const manifest = exportPlaygroundUiToolsManifest();
    const peekEntry = manifest.find((t) => t.name === 'ui_peek_entity');
    expect(peekEntry).toBeDefined();
    expect(peekEntry!.tier).toBe(1);
    expect(peekEntry!.surfaces).toEqual(['webmcp']);
    expect(peekEntry!.mountScope).toBeTruthy();

    expect(uiPeekEntitySchema.safeParse({ action: 'status' }).success).toBe(true);
    expect(
      uiPeekEntitySchema.safeParse({ action: 'open', kind: 'effort', slug: 'back-squat' }).success,
    ).toBe(true);
    expect(
      uiPeekEntitySchema.safeParse({ action: 'open', kind: 'unrecognized', term: 'ring dip' }).success,
    ).toBe(true);
    expect(uiPeekEntitySchema.safeParse({ action: 'close' }).success).toBe(true);
    expect(
      uiPeekEntitySchema.safeParse({ action: 'open', kind: 'day', date: 'not-a-date' }).success,
    ).toBe(false);

    // Also verify router navigation integration inside PlaygroundHost
    let renderResult: Awaited<ReturnType<typeof renderWithPlaygroundHost>> | undefined;
    try {
      renderResult = await renderWithPlaygroundHost(
        <EntityPeekDrawer
          target={{ kind: 'effort', slug: 'back-squat' }}
          onClose={vi.fn()}
        />,
        {
          route: '/note/test-note',
          world: {
            propertyNotes: [
              { kind: 'effort', slug: 'back-squat', label: 'Back Squat' },
            ],
          },
        },
      );
      expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL).getAttribute('href')).toBe('/effort/back-squat');
    } finally {
      await renderResult?.cleanup();
    }
  });

  it('supports layout="slot" without duplicate backdrop or fixed wrapper for SidebarLayout.peekSlot', async () => {
    const onClose = vi.fn();
    render(
      <EntityPeekDrawer
        target={{ kind: 'effort', slug: 'back-squat' }}
        onClose={onClose}
        layout="slot"
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('Back Squat');
    });

    expect(screen.queryByTestId(TEST_IDS.ENTITY_PEEK_BACKDROP)).toBeNull();
    expect(drawer.className).toContain('h-full');
    expect(drawer.className).toContain('w-full');
    expect(drawer.className).not.toContain('fixed');
  });

  it('pushes a single history entry when clicking Open full page or Filter in Notes inside React Router', async () => {
    const onClose = vi.fn();
    const locations: string[] = [];

    function RouterHarness({ initialTarget }: { initialTarget: EntityPeekTarget }) {
      const location = useLocation();
      const navigate = useNavigate();
      const fullPath = `${location.pathname}${location.search}`;
      if (locations[locations.length - 1] !== fullPath) {
        locations.push(fullPath);
      }
      return (
        <div>
          <button type="button" onClick={() => void navigate(-1)}>
            Go Back
          </button>
          <EntityPeekDrawer target={initialTarget} onClose={onClose} />
        </div>
      );
    }

    const { unmount } = render(
      <MemoryRouter initialEntries={['/note/test-note']}>
        <RouterHarness initialTarget={{ kind: 'effort', slug: 'back-squat' }} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER).textContent).toContain('Back Squat');
    });

    fireEvent.click(screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(locations[locations.length - 1]).toBe('/effort/back-squat');

    // A single Back step returns straight to /note/test-note (no duplicate history push).
    fireEvent.click(screen.getByRole('button', { name: 'Go Back' }));
    expect(locations[locations.length - 1]).toBe('/note/test-note');

    // Same single-push check for Filter in Notes ->
    fireEvent.click(screen.getByTestId(TEST_IDS.ENTITY_PEEK_FILTER_NOTES));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(locations[locations.length - 1]).toContain('/notes?q=');

    fireEvent.click(screen.getByRole('button', { name: 'Go Back' }));
    expect(locations[locations.length - 1]).toBe('/note/test-note');

    unmount();
  });

  it('renders first-class session peek (duration, RPE, PRs, splits, Open full analysis) and guide peek (syntax & WQL quick reference)', async () => {
    const note = await storageService.saveNoteSource({
      noteId: 'note-session-peek',
      rawContent: '# Fran Session\n\n```time\n(21-15-9)\n  Thruster\n  Pull-up\n```\n',
      expectedSourceRevision: 0,
      metadata: { title: 'Fran Session', type: 'note' },
    });
    const wodBlock = Object.values(note.blocks).find((b) => b.kind === 'wod')!;
    await storageService.saveSession({
      id: 'sess-peek-42',
      noteId: 'note-session-peek',
      blockId: wodBlock.id,
      blockVersion: wodBlock.version,
      startTime: 1_700_000_000_000,
      endTime: 1_700_000_215_000,
      duration: 215_000,
      completed: true,
      status: 'completed',
      sessionDate: '2026-12-06',
      createdAt: 1_700_000_215_000,
    });
    await storageService.storage.readwrite('events').put({
      id: 'sess-peek-42:summary:rpe',
      resultId: 'sess-peek-42',
      noteId: 'note-session-peek',
      timestamp: 1_700_000_215_000,
      grain: 'summary',
      outputType: 'summary',
      metrics: [
        { type: MetricType.Custom, value: 9, image: 'RPE 9', origin: 'user', metadata: { canonicalKey: 'rpe' } },
      ],
    });
    await storageService.storage.readwrite('events').put({
      id: 'sess-peek-42:0',
      resultId: 'sess-peek-42',
      noteId: 'note-session-peek',
      timestamp: 1_700_000_060_000,
      grain: 'event',
      effortSlug: 'thruster',
      outputType: 'segment',
      timeSpan: { started: 1_700_000_000_000, ended: 1_700_000_060_000 },
      metrics: [
        { type: MetricType.Rep, value: 21, image: '21', origin: 'runtime', metadata: { isPr: true } },
      ],
    });

    const { rerender } = render(
      <EntityPeekDrawer
        target={{ kind: 'session', sessionId: 'sess-peek-42' }}
        onClose={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('Fran Session');
      expect(drawer.textContent).toContain('03:35');
      expect(drawer.textContent).toContain('9/10');
      expect(drawer.textContent).toContain('Thruster');
    });
    const openAnalysis = screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL);
    expect(openAnalysis.getAttribute('href')).toBe('/results/sess-peek-42');
    expect(openAnalysis.textContent).toContain('Open full analysis ↗');
    // Zero raw emerald/sky tokens
    expect(drawer.innerHTML).not.toContain('emerald-');
    expect(drawer.innerHTML).not.toContain('sky-');

    // Guide quick reference peek
    rerender(
      <EntityPeekDrawer
        target={{ kind: 'guide', slug: 'wql' }}
        onClose={vi.fn()}
      />,
    );
    await waitFor(() => {
      expect(drawer.textContent).toContain('WQL Quick Reference');
      expect(drawer.textContent).toContain('sum:totalVolume');
    });
    const openGuide = screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL);
    expect(openGuide.getAttribute('href')).toBe('/page/guide-wql');
    expect(openGuide.textContent).toContain('Open full guide ↗');
  });

  it('uses role="dialog" + aria-modal="true" with focus management in overlay mode and hides Esc copy on coarse pointers', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes('1279px') || query.includes('coarse'),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    const opener = document.createElement('button');
    opener.textContent = 'Open Peek';
    document.body.appendChild(opener);
    opener.focus();

    const onClose = vi.fn();
    const { rerender } = render(
      <EntityPeekDrawer
        target={{ kind: 'effort', slug: 'back-squat' }}
        onClose={onClose}
        layout="overlay"
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    expect(drawer.getAttribute('role')).toBe('dialog');
    expect(drawer.getAttribute('aria-modal')).toBe('true');
    // Coarse pointer hides desktop keyboard Esc hint
    expect(drawer.textContent).not.toContain('Press Esc');

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByTestId(TEST_IDS.ENTITY_PEEK_CLOSE));
    });

    // Closing restores focus to opener
    rerender(<EntityPeekDrawer target={null} onClose={onClose} layout="overlay" />);
    await waitFor(() => {
      expect(document.activeElement).toBe(opener);
    });
    opener.remove();
  });

  it('WW-036: tag peek resolves case-insensitive tag variants via indexed lookups without getAllNotes()', async () => {
    await storageService.saveNoteSource({
      noteId: 'tag-ci-lower',
      rawContent: '# Lower Strength\n',
      expectedSourceRevision: 0,
      createdAt: 1_700_000_010_000,
      metadata: { title: 'Lower Strength', type: 'note', tags: ['strength'] },
    });
    await storageService.setNoteTags('tag-ci-lower', [{ label: 'strength', type: 'domain' }]);

    await storageService.saveNoteSource({
      noteId: 'tag-ci-upper',
      rawContent: '# Upper Strength\n',
      expectedSourceRevision: 0,
      createdAt: 1_700_000_020_000,
      metadata: { title: 'Upper Strength', type: 'note', tags: ['STRENGTH'] },
    });
    await storageService.setNoteTags('tag-ci-upper', [{ label: 'STRENGTH', type: 'domain' }]);

    const getAllNotesSpy = vi.spyOn(storageService, 'getAllNotes');

    render(
      <EntityPeekDrawer
        target={{ kind: 'tag', tagType: 'domain', label: 'Strength' }}
        onClose={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('Upper Strength');
      expect(drawer.textContent).toContain('Lower Strength');
    });
    expect(getAllNotesSpy).not.toHaveBeenCalled();
  });

  it('WW-036: non-builtin guide peek resolves via page/id/canvas-chunk indexed lookups without getAllNotes()', async () => {
    await storageService.saveNoteSource({
      noteId: 'guides/custom-pacing',
      rawContent: '---\nslug: custom-pacing\n---\n# Custom Pacing Guide\n\nKeep steady cadence.\n',
      expectedSourceRevision: 0,
      createdAt: 1_700_000_030_000,
      metadata: { title: 'Custom Pacing Guide', type: 'note', slug: 'custom-pacing' },
    });

    const getAllNotesSpy = vi.spyOn(storageService, 'getAllNotes');

    render(
      <EntityPeekDrawer
        target={{ kind: 'guide', slug: 'custom-pacing' }}
        onClose={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('Custom Pacing Guide');
      expect(drawer.textContent).toContain('Keep steady cadence.');
    });
    expect(getAllNotesSpy).not.toHaveBeenCalled();
  });

  it('does not hijack Escape when a foreground modal, top-layer dialog, or native select is active above Peek', async () => {
    const onClose = vi.fn();
    render(
      <EntityPeekDrawer
        target={{ kind: 'effort', slug: 'back-squat' }}
        onClose={onClose}
      />,
    );
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER).textContent).toContain('Back Squat');
    });

    // 1. Foreground Radix/ui-sdk dialog (e.g. PaletteShell z-[200])
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(0);
    modal.remove();

    // 2. Native top-layer <dialog open>
    const nativeDialog = document.createElement('dialog');
    nativeDialog.setAttribute('open', '');
    document.body.appendChild(nativeDialog);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(0);
    nativeDialog.remove();

    // 3. Native <select> owns Escape first
    const select = document.createElement('select');
    document.body.appendChild(select);
    fireEvent.keyDown(select, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(0);
    select.remove();

    // 4. Once no foreground modal is open, Escape dismisses Peek cleanly
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('clears stale prior entity content immediately on target change, shows skeleton, and hides broken Open full page on missing entities', async () => {
    const { rerender } = render(
      <EntityPeekDrawer
        target={{ kind: 'effort', slug: 'back-squat' }}
        onClose={vi.fn()}
      />,
    );
    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('Back Squat');
      expect(drawer.textContent).toContain('7.5');
    });

    // Switch to a missing effort: stale Back Squat MET 7.5 must clear immediately
    rerender(
      <EntityPeekDrawer
        target={{ kind: 'effort', slug: 'does-not-exist-effort' }}
        onClose={vi.fn()}
      />,
    );
    expect(drawer.textContent).not.toContain('7.5');

    await waitFor(() => {
      expect(drawer.textContent).toContain('This effort was not found in your catalog.');
    });
    expect(screen.queryByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL)).toBeNull();

    // Missing equipment
    rerender(<EntityPeekDrawer target={{ kind: 'equipment', slug: 'missing-eq' }} onClose={vi.fn()} />);
    await waitFor(() => {
      expect(drawer.textContent).toContain('This equipment item was not found in your catalog.');
    });
    expect(screen.queryByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL)).toBeNull();

    // Missing tag
    rerender(<EntityPeekDrawer target={{ kind: 'tag', label: 'missing-tag' }} onClose={vi.fn()} />);
    await waitFor(() => {
      expect(drawer.textContent).toContain('This tag was not found in your catalog.');
    });
    expect(screen.queryByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL)).toBeNull();

    // Missing notebook
    rerender(<EntityPeekDrawer target={{ kind: 'notebook', slug: 'missing-nb' }} onClose={vi.fn()} />);
    await waitFor(() => {
      expect(drawer.textContent).toContain('This notebook was not found in local storage.');
    });
    expect(screen.queryByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL)).toBeNull();
  });

  it('preserves peek state on Cmd/Ctrl/Shift/middle-click on SafeLink', async () => {
    const onClose = vi.fn();
    render(
      <MemoryRouter initialEntries={['/notes?peek=effort:back-squat']}>
        <EntityPeekDrawer
          target={{ kind: 'effort', slug: 'back-squat' }}
          onClose={onClose}
        />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER).textContent).toContain('Back Squat');
    });

    const openFull = screen.getByTestId(TEST_IDS.ENTITY_PEEK_OPEN_FULL);
    fireEvent.click(openFull, { metaKey: true });
    fireEvent.click(openFull, { ctrlKey: true });
    fireEvent.click(openFull, { shiftKey: true });
    fireEvent.click(openFull, { button: 1 });
    expect(onClose).toHaveBeenCalledTimes(0);

    fireEvent.click(openFull, { button: 0 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hydrates remote:<feedId>:<uuid> and retention="indexed" notes cleanly without not-found error', async () => {
    const resolveSpy = vi.spyOn(feedCatalog, 'resolveRemoteWorkout').mockResolvedValueOnce({
      note: {
        id: 'uuid-remote-1',
        title: 'Remote Hero WOD',
        rawContent: '# Remote Hero WOD\n\n```time\n20:00 AMRAP\n10 Pull-up\n```\n',
        sourceRevision: 1,
        blocks: {},
        createdAt: 1_700_000_000_000,
        tags: ['hero'],
      },
      seedRow: {} as never,
      row: {} as never,
      feedId: 'daily-feed',
      canonicalNoteId: 'uuid-remote-1',
      fromCache: false,
    });

    const { rerender } = render(
      <EntityPeekDrawer
        target={{ kind: 'note', noteId: 'remote:daily-feed:uuid-remote-1', title: 'Remote Hero WOD' }}
        onClose={vi.fn()}
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('Remote Hero WOD');
      expect(drawer.textContent).toContain('20:00 AMRAP');
      expect(drawer.textContent).toContain('#hero');
    });
    expect(drawer.textContent).not.toContain('not found in local storage');
    expect(resolveSpy).toHaveBeenCalled();

    // Indexed lazy-body note when offline falls back to clean indexed preview notice
    await storageService.storage.readwrite('notes').put({
      id: 'indexed-stub-1',
      title: 'Indexed Bench Press',
      rawContent: '',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1_700_000_000_000,
      tags: ['bench'],
      retention: 'indexed',
      feedOrigin: 'feed',
      seedOrigin: 'seed',
      feedSourceId: 'community',
    } as never);
    vi.spyOn(feedCatalog, 'resolveRemoteWorkout').mockResolvedValueOnce(undefined);

    rerender(
      <EntityPeekDrawer
        target={{ kind: 'note', noteId: 'indexed-stub-1' }}
        onClose={vi.fn()}
      />,
    );
    await waitFor(() => {
      expect(drawer.textContent).toContain('Indexed Bench Press');
      expect(drawer.textContent).toContain('Indexed feed preview');
    });
    expect(drawer.textContent).not.toContain('not found in local storage');
  });

  it('hydrates reloaded schedule:entry:<date>:<noteId>, schedule:note:<noteId>, and preserves wodBlock on schedule:adhoc:<sessionId>', async () => {
    const saved = await storageService.saveNoteSource({
      noteId: 'note-reload-1',
      rawContent: '# Reloadable Cindy\n\n```time\n20:00 AMRAP\n5 Pull-up\n```\n',
      expectedSourceRevision: 0,
      metadata: { title: 'Reloadable Cindy', type: 'note' },
    });
    const wodBlock = Object.values(saved.blocks).find((b) => b.kind === 'wod')!;
    await storageService.saveSession({
      id: 'sess-adhoc-reload',
      noteId: 'note-reload-1',
      blockId: wodBlock.id,
      blockVersion: wodBlock.version,
      sessionDate: '2026-12-10',
      startTime: 1_700_000_000_000,
      endTime: 1_700_000_600_000,
      duration: 600_000,
      completed: true,
      createdAt: 1_700_000_600_000,
      status: 'completed',
    });

    const { rerender } = render(
      <MemoryRouter initialEntries={['/journal?peek=schedule:adhoc:sess-adhoc-reload']}>
        <EntityPeekDrawer
          target={{ kind: 'schedule', scheduleId: 'adhoc:sess-adhoc-reload' }}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('Reloadable Cindy');
      expect(screen.getByRole('button', { name: /Run workout now/i })).toBeDefined();
    });

    // Dated entry reload: schedule:entry:<date>:<noteId>
    rerender(
      <MemoryRouter initialEntries={['/journal?peek=schedule:entry:2026-12-10:note-reload-1']}>
        <EntityPeekDrawer
          target={{ kind: 'schedule', scheduleId: 'entry:2026-12-10:note-reload-1' }}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(drawer.textContent).toContain('Reloadable Cindy');
      expect(drawer.textContent).toContain('2026-12-10');
      expect(screen.getByRole('button', { name: /Run workout now/i })).toBeDefined();
    });

    // Note-keyed reload: schedule:note:<noteId>
    rerender(
      <MemoryRouter initialEntries={['/journal?peek=schedule:note:note-reload-1']}>
        <EntityPeekDrawer
          target={{ kind: 'schedule', scheduleId: 'note:note-reload-1' }}
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(drawer.textContent).toContain('Reloadable Cindy');
      expect(screen.getByRole('button', { name: /Run workout now/i })).toBeDefined();
    });
  });

  it('distills ScheduleEntryEditorBody behind Manage schedule, protects Unschedule with 2-step confirm, enforces <=1 primary CTA, and supports 1-hop Day -> Schedule Back stack', async () => {
    const saved = await storageService.saveNoteSource({
      noteId: 'note-distill-1',
      rawContent: '# Morning Strength\n\n```time\n5x5 Back Squat @100kg\n```\n',
      expectedSourceRevision: 0,
      metadata: { title: 'Morning Strength', type: 'note' },
    });
    const wodBlock = Object.values(saved.blocks).find((b) => b.kind === 'wod')!;
    const sched = await journalSchedule.scheduleNote({
      id: 'sched-distill-1',
      noteId: 'note-distill-1',
      date: '2026-12-06',
      slot: 'AM',
    });
    await storageService.saveSession({
      id: 'sess-day-direct-1',
      noteId: 'note-distill-1',
      blockId: wodBlock.id,
      blockVersion: wodBlock.version,
      sessionDate: '2026-12-06',
      startTime: 1_700_000_000_000,
      endTime: 1_700_000_300_000,
      duration: 300_000,
      completed: true,
      createdAt: 1_700_000_300_000,
      status: 'completed',
    });

    function NavPeekHarness() {
      const { peekTarget, closePeek } = useNav();
      return <EntityPeekDrawer target={peekTarget ?? null} onClose={() => closePeek?.()} />;
    }

    render(
      <MemoryRouter initialEntries={['/journal?peek=day:2026-12-06']}>
        <NavProvider tree={[]}>
          <NavPeekHarness />
        </NavProvider>
      </MemoryRouter>,
    );

    const drawer = screen.getByTestId(TEST_IDS.ENTITY_PEEK_DRAWER);
    await waitFor(() => {
      expect(drawer.textContent).toContain('Morning Strength');
      expect(drawer.textContent).toContain('Logged Sessions (1)');
    });

    // Day peek has at most ONE bg-primary CTA (Plan for date primary, Open day secondary)
    const dayFooter = drawer.querySelector('footer')!;
    const dayPrimaryCount = Array.from(dayFooter.querySelectorAll('a, button')).filter((el) =>
      el.className.includes('bg-primary'),
    ).length;
    expect(dayPrimaryCount).toBeLessThanOrEqual(1);

    // Logged session link inside Day peek is a direct-navigate <a href="/results/...">
    const sessionLink = drawer.querySelector('a[href="/results/sess-day-direct-1"]');
    expect(sessionLink).not.toBeNull();

    // Drill from Day -> Schedule (1-hop)
    fireEvent.click(screen.getByRole('button', { name: 'Morning Strength' }));
    await waitFor(() => {
      expect(drawer.getAttribute('data-peek-mode')).toBe('entry');
      expect(screen.getByRole('button', { name: /Back to Sun, Dec 6/i })).toBeDefined();
    });

    // Focus moved to Back button on transition (never dropped to document.body)
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: /Back to Sun, Dec 6/i }));
    });

    // Deduplicated Open note CTA: only 1 Open note link, at most 1 bg-primary CTA in footer
    expect(within(drawer).getAllByText('Open note')).toHaveLength(1);
    const schedFooter = drawer.querySelector('footer')!;
    const schedPrimaryCount = Array.from(schedFooter.querySelectorAll('a, button')).filter((el) =>
      el.className.includes('bg-primary'),
    ).length;
    expect(schedPrimaryCount).toBeLessThanOrEqual(1);

    // Manage schedule disclosure starts closed
    const details = drawer.querySelector('details') as HTMLDetailsElement;
    expect(details).not.toBeNull();
    expect(details.open).toBe(false);

    // Open Manage schedule & test 2-step Unschedule protection
    fireEvent.click(details.querySelector('summary')!);
    fireEvent.click(screen.getByRole('button', { name: 'Unschedule' }));
    expect(screen.getByText('Confirm unschedule?')).toBeDefined();
    // Still scheduled until confirmed!
    expect(await storageService.storage.readonly('schedule_items').get(sched.id)).toBeDefined();

    // Test Back to Day returns to Day peek and keeps focus in drawer
    fireEvent.click(screen.getByRole('button', { name: /Back to Sun, Dec 6/i }));
    await waitFor(() => {
      expect(drawer.getAttribute('data-peek-mode')).toBe('day');
    });
    expect(document.activeElement).not.toBe(document.body);

    // Drill again and confirm unschedule removes slot while keeping canonical Note
    fireEvent.click(screen.getByRole('button', { name: 'Morning Strength' }));
    await waitFor(() => {
      expect(drawer.getAttribute('data-peek-mode')).toBe('entry');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Unschedule' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm unschedule' }));
    await waitFor(async () => {
      expect(await storageService.storage.readonly('schedule_items').get(sched.id)).toBeUndefined();
    });
    expect(await storageService.getNote('note-distill-1')).toBeDefined();
  });

  it('hardens MobileDetentSheet: Tab focus trap, fast-flick ref drag dismiss, pointerCancel reset, and foreground modal Escape layering', () => {
    const onClose = vi.fn();
    render(
      <MobileDetentSheet
        open
        onClose={onClose}
        ariaLabel="Test Sheet"
        testId="test-mobile-sheet"
        header={<button type="button">Header Btn</button>}
        footer={<button type="button">Footer Btn</button>}
      >
        <div>Sheet body</div>
      </MobileDetentSheet>,
    );

    const sheet = screen.getByTestId('test-mobile-sheet');
    const handle = screen.getByTestId(TEST_IDS.MOBILE_PEEK_HANDLE);
    const footerBtn = screen.getByRole('button', { name: 'Footer Btn' });

    // 1. Focus trap wraps Tab from last element to first (handle)
    footerBtn.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(handle);

    // Shift+Tab from first wraps back to last
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(footerBtn);

    // 2. pointerCancel resets drag cleanly without toggling detent
    expect(sheet.getAttribute('data-detent')).toBe('compact');
    fireEvent.pointerDown(handle, { clientY: 200, pointerId: 1 });
    fireEvent.pointerCancel(handle, { pointerId: 1 });
    expect(sheet.getAttribute('data-detent')).toBe('compact');
    expect(onClose).toHaveBeenCalledTimes(0);

    // 3. Foreground modal blocks Escape
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(0);
    modal.remove();

    // 4. Synchronous fast-flick (down > 90px in one tick) uses ref offset and dismisses cleanly
    fireEvent.pointerDown(handle, { clientY: 100, pointerId: 2 });
    fireEvent.pointerMove(handle, { clientY: 230, pointerId: 2 });
    fireEvent.pointerUp(handle, { clientY: 230, pointerId: 2 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('aligns WhiteboardInspectorDrawer to 1280px xl modal overlay (<1280px dialog+z-[35]) vs docked complementary (>=1280px)', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes('1279px'),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });

    const onClose = vi.fn();
    render(
      <WhiteboardInspectorDrawer
        open
        view={null}
        mode="token"
        inspection={{
          contextKind: 'workout',
          section: null,
          focus: null,
          lineNum: 1,
          lineFrom: 0,
          lineTo: 0,
          lineText: '',
          tokens: [],
          lintFixes: [],
        }}
        token={null}
        scope={{ tags: [], defaultEquipment: [], customMetricTypes: [] }}
        docText=""
        lastEditDiff={null}
        onClose={onClose}
      />,
    );

    const drawer = screen.getByTestId(TEST_IDS.EDITOR_INSPECTOR_DRAWER);
    expect(drawer.getAttribute('role')).toBe('dialog');
    expect(drawer.getAttribute('aria-modal')).toBe('true');
    expect(drawer.className).toContain('z-[35]');

    // Foreground modal blocks Escape
    const modal = document.createElement('div');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(0);
    modal.remove();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
