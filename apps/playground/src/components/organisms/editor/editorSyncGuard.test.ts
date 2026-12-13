import { describe, expect, it } from 'vitest';
import type { EditorSection, SectionRect } from '@bitcobblers/wod-wiki-ui/extensions';
import type { CursorFocusState } from '@/app/editor/cursorFocusExtension';
import {
  areCursorFocusEqual,
  arePanelPositionsEqual,
  areSectionRectsEqual,
  areSectionsStructurallyEqual,
  normalizeSourceRevision,
  planExternalEditorSync,
  type PanelPositionLike,
} from './editorSyncGuard';

function makeSection(overrides: Partial<EditorSection> = {}): EditorSection {
  return {
    id: 'sec-1',
    type: 'time',
    from: 0,
    to: 40,
    startLine: 1,
    endLine: 4,
    contentFrom: 8,
    contentTo: 36,
    ...overrides,
  };
}

describe('editorSyncGuard (WW-258)', () => {
  describe('normalizeSourceRevision & planExternalEditorSync', () => {
    it('treats sourceRevision 0 and identitySourceRevision 1 as identical (prevents sectionSaved loop)', () => {
      expect(normalizeSourceRevision(0)).toBe(1);
      expect(normalizeSourceRevision(undefined)).toBe(1);
      expect(normalizeSourceRevision(3)).toBe(3);

      const plan = planExternalEditorSync({
        value: '```time\n15 Kettlebell Swings\n```',
        identityRawContent: '```time\n15 Kettlebell Swings\n```',
        sourceRevision: 0,
        identitySourceRevision: 1,
        hasNoteBlocks: true,
        pendingEmittedValues: [],
      });
      expect(plan).toEqual({ action: 'noop', clearPending: true });
    });

    it('dispatches save-revision only when normalized revision actually advances', () => {
      const plan = planExternalEditorSync({
        value: '```time\n15 Kettlebell Swings\n```',
        identityRawContent: '```time\n15 Kettlebell Swings\n```',
        sourceRevision: 2,
        identitySourceRevision: 1,
        hasNoteBlocks: true,
        pendingEmittedValues: ['```time\n15 Kettlebell Swings\n```'],
      });
      expect(plan).toEqual({ action: 'save-revision', normalizedRevision: 2, clearPending: true });
    });

    it('consumes a mid-burst save echo without dropping newer pending keystrokes', () => {
      const plan = planExternalEditorSync({
        value: 'line 1',
        identityRawContent: 'line 1\nline 2\nline 3',
        sourceRevision: 2,
        identitySourceRevision: 1,
        hasNoteBlocks: true,
        pendingEmittedValues: ['line 1', 'line 1\nline 2', 'line 1\nline 2\nline 3'],
      });
      expect(plan).toEqual({ action: 'consume-echo', consumeCount: 1 });
    });

    it('replaces doc when external value is not in pending emitted values', () => {
      const plan = planExternalEditorSync({
        value: '# Restored Note\n',
        identityRawContent: '# Old Note\n',
        sourceRevision: 4,
        identitySourceRevision: 3,
        hasNoteBlocks: true,
        pendingEmittedValues: ['# Old Note\n'],
      });
      expect(plan).toEqual({ action: 'replace-doc', normalizedRevision: 4, clearPending: true });
    });
  });

  describe('structural equality guards', () => {
    it('compares PanelPosition values without false positives on cloned objects', () => {
      const a: PanelPositionLike = { top: 120, left: 24, maxWidth: 320, belowLine: true };
      expect(arePanelPositionsEqual(null, null)).toBe(true);
      expect(arePanelPositionsEqual(a, null)).toBe(false);
      expect(arePanelPositionsEqual(a, { ...a })).toBe(true);
      expect(arePanelPositionsEqual(a, { ...a, top: 121 })).toBe(false);
      expect(arePanelPositionsEqual(a, { ...a, belowLine: false })).toBe(false);
    });

    it('compares CursorFocusState structurally so unchanged cursor positions do not churn React state', () => {
      const metric = { type: 'reps', image: '15', value: 15, origin: 'parser', source: { line: 2, column: 1, start: 0, end: 2 } } as any;
      const statement = { id: 1, metrics: [metric], meta: { line: 2, columnStart: 1, columnEnd: 20, startOffset: 0, endOffset: 20, length: 20, raw: '15 Kettlebell Swings' } } as any;
      const base: CursorFocusState = {
        sectionId: 'sec-1',
        section: makeSection(),
        statement,
        statementIndex: 0,
        cursorLine: 2,
        docLine: 2,
        lineFrom: 8,
        lineTo: 28,
        focusedMetric: metric,
        focusedMetricIndex: 0,
      };
      expect(areCursorFocusEqual(null, null)).toBe(true);
      expect(areCursorFocusEqual(base, null)).toBe(false);
      expect(areCursorFocusEqual(base, { ...base, section: makeSection() })).toBe(true);
      expect(areCursorFocusEqual(base, { ...base, cursorLine: 3 })).toBe(false);
      expect(areCursorFocusEqual(base, { ...base, lineTo: 29 })).toBe(false);
      expect(areCursorFocusEqual(base, { ...base, focusedMetricIndex: 1 })).toBe(false);
    });

    it('compares SectionRect arrays structurally', () => {
      const a: SectionRect[] = [
        { sectionId: 'sec-1', top: 10, height: 100, firstLineHeight: 22, type: 'time' },
      ];
      expect(areSectionRectsEqual(a, [{ ...a[0] }])).toBe(true);
      expect(areSectionRectsEqual(a, [{ ...a[0], height: 120 }])).toBe(false);
      expect(areSectionRectsEqual(a, [])).toBe(false);
    });

    it('compares EditorSection arrays structurally', () => {
      const a = [makeSection()];
      expect(areSectionsStructurallyEqual(a, [makeSection()])).toBe(true);
      expect(areSectionsStructurallyEqual(a, [makeSection({ to: 45 })])).toBe(false);
      expect(areSectionsStructurallyEqual(a, [makeSection({ id: 'sec-2' })])).toBe(false);
    });
  });
});
