import {
  getReferenceMetadata,
  getTagReference,
  type ICodeStatement,
  type IMetric,
  type ReferenceMetadata,
  type TagReferenceMetadata,
} from '@bitcobblers/wod-wiki-core';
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

function areMetricValuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function areStringArraysEqual(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return (a?.length ?? 0) === 0 && (b?.length ?? 0) === 0;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areReferenceMetadataEqual(
  a: ReferenceMetadata | undefined,
  b: ReferenceMetadata | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.matched !== b.matched || a.source !== b.source || a.remaining !== b.remaining) {
    return false;
  }

  const aRefs = a.refs ?? [];
  const bRefs = b.refs ?? [];
  if (aRefs.length !== bRefs.length) return false;
  for (let i = 0; i < aRefs.length; i++) {
    const x = aRefs[i];
    const y = bRefs[i];
    if (
      x.kind !== y.kind ||
      x.slug !== y.slug ||
      x.label !== y.label ||
      x.matchedAlias !== y.matchedAlias
    ) {
      return false;
    }
  }

  const aDiags = a.diagnostics ?? [];
  const bDiags = b.diagnostics ?? [];
  if (aDiags.length !== bDiags.length) return false;
  for (let i = 0; i < aDiags.length; i++) {
    const x = aDiags[i];
    const y = bDiags[i];
    if (
      x.reason !== y.reason ||
      x.token !== y.token ||
      x.message !== y.message ||
      !areStringArraysEqual(x.candidates, y.candidates)
    ) {
      return false;
    }
  }

  return true;
}

function areTagReferenceEqual(
  a: TagReferenceMetadata | undefined,
  b: TagReferenceMetadata | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.slug === b.slug &&
    a.label === b.label &&
    a.soundProfileId === b.soundProfileId &&
    areStringArraysEqual(a.functions, b.functions)
  );
}

function areMetricsEqual(
  a: IMetric | null | undefined,
  b: IMetric | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.type === b.type &&
    (a.image ?? null) === (b.image ?? null) &&
    (a.name ?? null) === (b.name ?? null) &&
    (a.icon ?? null) === (b.icon ?? null) &&
    areMetricValuesEqual(a.value, b.value) &&
    areReferenceMetadataEqual(getReferenceMetadata(a.metadata), getReferenceMetadata(b.metadata)) &&
    areTagReferenceEqual(getTagReference(a.metadata), getTagReference(b.metadata))
  );
}

function extractStatementMetrics(statement: ICodeStatement): readonly IMetric[] {
  const metrics = statement.metrics;
  if (!metrics) return [];
  if (typeof metrics.toArray === 'function') {
    return metrics.toArray();
  }
  return Array.isArray(metrics) ? metrics : [];
}

function areStatementsEqual(
  a: ICodeStatement | null | undefined,
  b: ICodeStatement | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    (a.meta?.line ?? null) !== (b.meta?.line ?? null) ||
    (a.meta?.raw ?? null) !== (b.meta?.raw ?? null) ||
    (a.raw ?? null) !== (b.raw ?? null) ||
    (a.text ?? null) !== (b.text ?? null)
  ) {
    return false;
  }
  const aMetrics = extractStatementMetrics(a);
  const bMetrics = extractStatementMetrics(b);
  if (aMetrics.length !== bMetrics.length) return false;
  for (let i = 0; i < aMetrics.length; i++) {
    if (!areMetricsEqual(aMetrics[i], bMetrics[i])) return false;
  }
  return true;
}

function areStatementListsEqual(
  a: readonly ICodeStatement[] | undefined,
  b: readonly ICodeStatement[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!areStatementsEqual(a[i], b[i])) return false;
  }
  return true;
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
    areMetricsEqual(a.focusedMetric, b.focusedMetric) &&
    areStatementsEqual(a.statement, b.statement) &&
    areStatementListsEqual(a.allStatements, b.allStatements)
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
