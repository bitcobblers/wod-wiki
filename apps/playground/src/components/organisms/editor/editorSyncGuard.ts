import type { EditorSection, SectionRect } from '@bitcobblers/wod-wiki-ui/extensions';
import type { CursorFocusState } from '@/app/editor/cursorFocusExtension';

export interface PanelPositionLike {
  top: number;
  left: number;
  maxWidth: number;
  belowLine: boolean;
}

export interface ExternalEditorSyncInput {
  value: string;
  identityRawContent: string;
  sourceRevision?: number;
  identitySourceRevision: number;
  hasNoteBlocks: boolean;
  pendingEmittedValues: readonly string[];
}

export type ExternalEditorSyncPlan =
  | { action: 'noop'; clearPending: boolean }
  | { action: 'save-revision'; normalizedRevision: number; clearPending: boolean }
  | { action: 'consume-echo'; consumeCount: number }
  | { action: 'replace-doc'; normalizedRevision: number; clearPending: boolean };

/**
 * Normalizes a persisted note sourceRevision to match sectionField's 1-based floor
 * so an initial `0` revision never triggers an infinite `sectionSaved` dispatch loop.
 */
export function normalizeSourceRevision(sourceRevision?: number): number {
  return Math.max(1, sourceRevision ?? 1);
}

/**
 * Plans how NoteEditor's external-sync effect should reconcile incoming React props
 * with CodeMirror's current `sectionField` state without creating feedback loops or
 * clobbering in-flight typing bursts.
 */
export function planExternalEditorSync(input: ExternalEditorSyncInput): ExternalEditorSyncPlan {
  const normalizedRevision = normalizeSourceRevision(input.sourceRevision);
  const normalizedIdentityRevision = normalizeSourceRevision(input.identitySourceRevision);

  if (input.value === input.identityRawContent) {
    if (input.hasNoteBlocks && normalizedRevision !== normalizedIdentityRevision) {
      return { action: 'save-revision', normalizedRevision, clearPending: true };
    }
    return { action: 'noop', clearPending: true };
  }

  const echoIdx = input.pendingEmittedValues.indexOf(input.value);
  if (echoIdx !== -1) {
    return { action: 'consume-echo', consumeCount: echoIdx + 1 };
  }

  return { action: 'replace-doc', normalizedRevision, clearPending: true };
}

export function arePanelPositionsEqual(
  a: PanelPositionLike | null,
  b: PanelPositionLike | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.top === b.top &&
    a.left === b.left &&
    a.maxWidth === b.maxWidth &&
    a.belowLine === b.belowLine
  );
}

export function areCursorFocusEqual(
  a: CursorFocusState | null,
  b: CursorFocusState | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.sectionId === b.sectionId &&
    a.section.id === b.section.id &&
    a.section.type === b.section.type &&
    a.section.from === b.section.from &&
    a.section.to === b.section.to &&
    a.section.startLine === b.section.startLine &&
    a.section.endLine === b.section.endLine &&
    a.cursorLine === b.cursorLine &&
    a.docLine === b.docLine &&
    a.lineFrom === b.lineFrom &&
    a.lineTo === b.lineTo &&
    a.statementIndex === b.statementIndex &&
    a.focusedMetricIndex === b.focusedMetricIndex &&
    (a.statement?.meta?.raw ?? null) === (b.statement?.meta?.raw ?? null) &&
    (a.statement?.metrics?.length ?? 0) === (b.statement?.metrics?.length ?? 0) &&
    (a.focusedMetric?.type ?? null) === (b.focusedMetric?.type ?? null) &&
    (a.focusedMetric?.image ?? null) === (b.focusedMetric?.image ?? null) &&
    (a.allStatements?.length ?? 0) === (b.allStatements?.length ?? 0)
  );
}

export function areSectionRectsEqual(
  a: readonly SectionRect[],
  b: readonly SectionRect[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.sectionId !== y.sectionId ||
      x.top !== y.top ||
      x.height !== y.height ||
      x.firstLineHeight !== y.firstLineHeight ||
      x.type !== y.type ||
      x.subtype !== y.subtype ||
      x.widgetName !== y.widgetName
    ) {
      return false;
    }
  }
  return true;
}

export function areSectionsStructurallyEqual(
  a: readonly EditorSection[],
  b: readonly EditorSection[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.type !== y.type ||
      x.subtype !== y.subtype ||
      x.from !== y.from ||
      x.to !== y.to ||
      x.startLine !== y.startLine ||
      x.endLine !== y.endLine ||
      x.contentFrom !== y.contentFrom ||
      x.contentTo !== y.contentTo ||
      x.sport !== y.sport ||
      x.widgetName !== y.widgetName ||
      x.contentId !== y.contentId ||
      x.queryType !== y.queryType ||
      x.queryError !== y.queryError
    ) {
      return false;
    }
  }
  return true;
}
