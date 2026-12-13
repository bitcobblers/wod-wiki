import { describe, expect, it } from 'vitest';
import {
  CodeMetadata,
  MetricContainer,
  MetricType,
  ParsedCodeStatement,
  REFERENCE_METADATA_KEY,
  TAG_REFERENCE_METADATA_KEY,
  type ICodeStatement,
  type IMetric,
  type ReferenceMetadata,
  type TagReferenceMetadata,
} from '@bitcobblers/wod-wiki-core';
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

function makeMetric(overrides: Partial<IMetric> = {}): IMetric {
  return {
    type: MetricType.Rep,
    image: '15',
    value: 15,
    origin: 'parser',
    ...overrides,
  };
}

function makeStatement(
  raw: string,
  metrics: IMetric[],
  line = 1,
  id = 1,
): ICodeStatement {
  const statement = new ParsedCodeStatement();
  statement.id = id;
  statement.metrics = MetricContainer.from(metrics, id);
  statement.meta = new CodeMetadata(line, 1, raw.length, 0, raw.length, raw.length, raw);
  return statement;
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
      const metric = makeMetric();
      const statement = makeStatement('15 Kettlebell Swings', [metric], 1, 1);
      const clonedMetric = makeMetric();
      const clonedStatement = makeStatement('15 Kettlebell Swings', [clonedMetric], 1, 1);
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
        allStatements: [statement],
      };
      expect(areCursorFocusEqual(null, null)).toBe(true);
      expect(areCursorFocusEqual(base, null)).toBe(false);
      expect(
        areCursorFocusEqual(base, {
          ...base,
          section: makeSection(),
          statement: clonedStatement,
          focusedMetric: clonedMetric,
          allStatements: [clonedStatement],
        }),
      ).toBe(true);
      expect(areCursorFocusEqual(base, { ...base, cursorLine: 3 })).toBe(false);
      expect(areCursorFocusEqual(base, { ...base, lineTo: 29 })).toBe(false);
      expect(areCursorFocusEqual(base, { ...base, focusedMetricIndex: 1 })).toBe(false);
    });

    it('returns false when a catalog reload resolves an unknown effort diagnostic on unchanged line text', () => {
      const unresolvedRef: ReferenceMetadata = {
        matched: 'none',
        source: 'Kettlebell Swings',
        diagnostics: [
          {
            reason: 'unknown-effort',
            message: 'Unknown effort: Kettlebell Swings',
            token: 'Kettlebell Swings',
          },
        ],
      };
      const resolvedRef: ReferenceMetadata = {
        matched: 'whole',
        source: 'Kettlebell Swings',
        refs: [{ kind: 'effort', slug: 'kettlebell-swing', label: 'Kettlebell Swing' }],
      };

      const beforeEffort = makeMetric({
        type: MetricType.Effort,
        image: 'Kettlebell Swings',
        value: 'Kettlebell Swings',
        metadata: { [REFERENCE_METADATA_KEY]: unresolvedRef },
      });
      const afterEffort = makeMetric({
        type: MetricType.Effort,
        image: 'Kettlebell Swings',
        value: 'Kettlebell Swings',
        metadata: { [REFERENCE_METADATA_KEY]: resolvedRef },
      });

      const beforeStmt = makeStatement('15 Kettlebell Swings', [makeMetric(), beforeEffort], 1, 1);
      const afterStmt = makeStatement('15 Kettlebell Swings', [makeMetric(), afterEffort], 1, 1);

      const before: CursorFocusState = {
        sectionId: 'sec-1',
        section: makeSection(),
        statement: beforeStmt,
        statementIndex: 0,
        cursorLine: 2,
        docLine: 2,
        lineFrom: 8,
        lineTo: 28,
        focusedMetric: beforeEffort,
        focusedMetricIndex: 1,
        allStatements: [beforeStmt],
      };
      const after: CursorFocusState = {
        ...before,
        statement: afterStmt,
        focusedMetric: afterEffort,
        allStatements: [afterStmt],
      };

      expect(areCursorFocusEqual(before, after)).toBe(false);
    });

    it('returns false when a catalog reload resolves a tag reference or updates its soundProfileId on unchanged line text', () => {
      const unresolvedTag = makeMetric({
        type: MetricType.Custom,
        image: '#bell',
        value: '#bell',
      });
      const resolvedTagMeta: TagReferenceMetadata = {
        slug: 'bell',
        label: 'bell',
        soundProfileId: 'boxing-bell',
      };
      const resolvedTag = makeMetric({
        type: MetricType.Custom,
        image: '#bell',
        value: '#bell',
        metadata: { [TAG_REFERENCE_METADATA_KEY]: resolvedTagMeta },
      });
      const changedSoundTag = makeMetric({
        type: MetricType.Custom,
        image: '#bell',
        value: '#bell',
        metadata: {
          [TAG_REFERENCE_METADATA_KEY]: {
            ...resolvedTagMeta,
            soundProfileId: 'chime',
          } satisfies TagReferenceMetadata,
        },
      });

      const beforeStmt = makeStatement('15 Swings #bell', [makeMetric(), unresolvedTag], 1, 1);
      const resolvedStmt = makeStatement('15 Swings #bell', [makeMetric(), resolvedTag], 1, 1);
      const changedSoundStmt = makeStatement('15 Swings #bell', [makeMetric(), changedSoundTag], 1, 1);

      const base: CursorFocusState = {
        sectionId: 'sec-1',
        section: makeSection(),
        statement: beforeStmt,
        statementIndex: 0,
        cursorLine: 2,
        docLine: 2,
        lineFrom: 8,
        lineTo: 23,
        focusedMetric: unresolvedTag,
        focusedMetricIndex: 1,
        allStatements: [beforeStmt],
      };

      expect(
        areCursorFocusEqual(base, {
          ...base,
          statement: resolvedStmt,
          focusedMetric: resolvedTag,
          allStatements: [resolvedStmt],
        }),
      ).toBe(false);

      expect(
        areCursorFocusEqual(
          {
            ...base,
            statement: resolvedStmt,
            focusedMetric: resolvedTag,
            allStatements: [resolvedStmt],
          },
          {
            ...base,
            statement: changedSoundStmt,
            focusedMetric: changedSoundTag,
            allStatements: [changedSoundStmt],
          },
        ),
      ).toBe(false);
    });

    it('returns false when another statement in allStatements changes while keeping the same length', () => {
      const first = makeStatement('15 Swings', [makeMetric()], 1, 1);
      const secondBefore = makeStatement('400m Run', [makeMetric({ type: MetricType.Distance, image: '400m', value: { amount: 400, unit: 'm' } })], 1, 2);
      const secondAfter = makeStatement('800m Run', [makeMetric({ type: MetricType.Distance, image: '800m', value: { amount: 800, unit: 'm' } })], 1, 2);

      const before: CursorFocusState = {
        sectionId: 'sec-1',
        section: makeSection(),
        statement: first,
        statementIndex: 0,
        cursorLine: 2,
        docLine: 2,
        lineFrom: 8,
        lineTo: 26,
        focusedMetric: first.metrics.toArray()[0] ?? null,
        focusedMetricIndex: 0,
        allStatements: [first, secondBefore],
      };
      const after: CursorFocusState = {
        ...before,
        allStatements: [first, secondAfter],
      };

      expect(areCursorFocusEqual(before, after)).toBe(false);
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
