import type { Tree } from '@lezer/common';
import type { ICodeStatement, IMetric } from '@bitcobblers/wod-wiki-core';
import { CodeMetadata, MetricContainer, MetricType, isStructuralContainerEffort } from '@bitcobblers/wod-wiki-core';
import { classifyStatements, resolveFusedEffortReferences } from './semantic-classifier';
import type { ParseReferences } from './semantic-classifier';
import { extractSyntaxFacts } from './syntax-parser';
import { EffortMetric } from '../runtime/compiler/metrics/EffortMetric';
import { dialectStack } from '../dialects/DialectStack';

export type SourceInput = string | { tree?: Tree; source: string; doc?: { toString(): string } } | { doc: { toString(): string } };

function resolveSourceInput(sourceOrTree: SourceInput, treeArg?: Tree): { source: string; tree?: Tree } {
  if (typeof sourceOrTree === 'string') {
    return { source: sourceOrTree, tree: treeArg };
  }
  if ('source' in sourceOrTree) {
    return { source: sourceOrTree.source, tree: treeArg ?? sourceOrTree.tree };
  }
  if ('doc' in sourceOrTree) {
    return { source: sourceOrTree.doc.toString(), tree: treeArg };
  }
  return { source: '' };
}

/**
 * Extract statements WITHOUT running the Dialect Stack.
 *
 * Used by the parser test harness (which applies its own Dialect set) and by
 * any consumer that needs the classified statements without Dialect
 * processing. Production consumers should use {@link extractStatements}.
 *
 * Inline rounds normalization still runs here so every parser entrypoint —
 * with or without dialects — produces the same deterministic Statement tree.
 */
const CONJUNCTION_EFFORT_RE = /^\s*(?:and|[&+])\s+(.+)$/i;

function isRoundsHeaderParent(stmt: ICodeStatement | undefined): boolean {
  if (!stmt) return false;
  if (stmt.metrics.some(m => m.type === MetricType.Rounds)) return true;
  return stmt.metrics.rawMetrics.filter(m => m.type === MetricType.Rep).length >= 2;
}

function splitStatementCompoundEfforts(
  stmt: ICodeStatement,
): { metrics: IMetric[]; meta: Map<IMetric, CodeMetadata> }[] | null {
  const segments: { metrics: IMetric[]; meta: Map<IMetric, CodeMetadata> }[] = [];
  let current: { metrics: IMetric[]; meta: Map<IMetric, CodeMetadata> } = {
    metrics: [],
    meta: new Map(),
  };
  let seenEffort = false;

  for (const m of stmt.metrics.rawMetrics) {
    const isMovementEffort =
      m.type === MetricType.Effort &&
      typeof m.value === 'string' &&
      !isStructuralContainerEffort(m.value);

    if (isMovementEffort) {
      const sourceText =
        typeof m.image === 'string' && m.image.length > 0 ? m.image : String(m.value);
      const match = seenEffort ? CONJUNCTION_EFFORT_RE.exec(sourceText) : null;
      if (match) {
        const strippedLabel = match[1]!.trim();
        if (strippedLabel.length > 0) {
          if (current.metrics.length > 0) {
            segments.push(current);
            current = { metrics: [], meta: new Map() };
          }
          const nextEffort = new EffortMetric(strippedLabel);
          current.metrics.push(nextEffort);
          const origMeta = stmt.metricMeta.get(m);
          if (origMeta) {
            const prefixLen = sourceText.length - match[1]!.length;
            current.meta.set(
              nextEffort,
              new CodeMetadata(
                origMeta.line,
                origMeta.startOffset + prefixLen,
                origMeta.endOffset,
                Math.max(strippedLabel.length, origMeta.length - prefixLen),
                origMeta.columnStart + prefixLen,
                origMeta.columnEnd,
                strippedLabel,
              ),
            );
          }
          continue;
        }
      }
      seenEffort = true;
    }

    current.metrics.push(m);
    const origMeta = stmt.metricMeta.get(m);
    if (origMeta) {
      current.meta.set(m, origMeta);
    }
  }

  if (current.metrics.length > 0) {
    segments.push(current);
  }
  return segments.length >= 2 ? segments : null;
}

/**
 * WW-212 / WW-200: Under a Rounds / multi-rep parent (`Rounds of 21-15-9`),
 * a single-line compound child such as `Thrusters (42.5kg) and Pull-ups` parses
 * as `[Effort("Thrusters"), Resistance(42.5, "kg"), Effort("and Pull-ups")]`.
 * Split each conjunction-joined Effort into sequential sibling child statements
 * so every movement receives its own split row, rep attribution, and volume.
 */
function splitCompoundEfforts<T extends ICodeStatement>(statements: T[]): T[] {
  const byId = new Map(statements.map(s => [s.id, s]));
  const splitPartsByOldId = new Map<number, { metrics: IMetric[]; meta: Map<IMetric, CodeMetadata> }[]>();

  for (const stmt of statements) {
    if (stmt.children.length > 0 || stmt.parent === undefined) continue;
    if (!isRoundsHeaderParent(byId.get(stmt.parent))) continue;
    const parts = splitStatementCompoundEfforts(stmt);
    if (parts) {
      splitPartsByOldId.set(stmt.id, parts);
    }
  }

  if (splitPartsByOldId.size === 0) return statements;

  const out: T[] = [];
  const oldToNew = new Map<number, number>();
  const splitNewIdsByOldId = new Map<number, number[]>();

  for (const stmt of statements) {
    const parts = splitPartsByOldId.get(stmt.id);
    if (!parts) {
      oldToNew.set(stmt.id, out.length);
      out.push(stmt);
      continue;
    }

    const firstNewId = out.length;
    oldToNew.set(stmt.id, firstNewId);
    const newIds: number[] = [];
    parts.forEach((part, idx) => {
      const seg = cloneStatement(stmt);
      const nextId = out.length;
      seg.id = nextId;
      seg.metrics = MetricContainer.from(part.metrics, nextId);
      seg.metricMeta = part.meta;
      seg.children = [];
      seg.isLeaf = true;
      if (idx > 0) {
        seg.exerciseId = undefined;
      }
      newIds.push(nextId);
      out.push(seg);
    });
    splitNewIdsByOldId.set(stmt.id, newIds);
  }

  return out.map((stmt, id) => {
    stmt.id = id;
    stmt.metrics = MetricContainer.from(stmt.metrics, id);
    stmt.parent = stmt.parent === undefined ? undefined : oldToNew.get(stmt.parent);
    if (stmt.children.length > 0) {
      const nextGroups: number[][] = [];
      for (const group of stmt.children) {
        let currentGroup: number[] = [];
        for (const childId of group) {
          const splitIds = splitNewIdsByOldId.get(childId);
          if (splitIds) {
            if (currentGroup.length > 0) {
              nextGroups.push(currentGroup);
              currentGroup = [];
            }
            for (const sid of splitIds) {
              nextGroups.push([sid]);
            }
          } else {
            currentGroup.push(oldToNew.get(childId) ?? childId);
          }
        }
        if (currentGroup.length > 0) {
          nextGroups.push(currentGroup);
        }
      }
      stmt.children = nextGroups;
    }
    return stmt;
  });
}

export function extractStatementsRaw(
  sourceOrTree: SourceInput,
  treeArg?: Tree,
  references?: ParseReferences,
): ICodeStatement[] {
  const { source, tree } = resolveSourceInput(sourceOrTree, treeArg);
  const facts = extractSyntaxFacts(source, tree);
  return splitCompoundEfforts(normalizeInlineRounds(adoptUnindentedChildren(classifyStatements(facts, references))));
}

/**
 * Extracts WhiteboardScript statements from source or Lezer tree.
 *
 * The Dialect Stack (base Units + sport Dialects + personal-overrides) runs on
 * every statement here, so every parse consumer gets fused units and sport
 * hints uniformly. See `DialectStack.ts`.
 *
 * @param sourceOrTree - WhiteboardScript source text or pre-parsed Lezer tree.
 * @param sportOrTree - The block's `:sport` fence suffix (` ```log:climbing `) or pre-parsed Lezer tree.
 *   Omitted → the full registry stack runs. See {@link DialectStack.dialectsFor}.
 * @param sportArg - Optional `:sport` suffix when `sportOrTree` is a `Tree`.
 * @param references - Optional resolved catalog references for enrichment.
 */
export function extractStatements(
  sourceOrTree: SourceInput,
  sportOrTree?: string | Tree,
  sportArg?: string,
  references?: ParseReferences,
): ICodeStatement[] {
  let sport: string | undefined;
  let tree: Tree | undefined;

  if (typeof sportOrTree === 'string') {
    sport = sportOrTree;
  } else if (sportOrTree && typeof sportOrTree === 'object') {
    tree = sportOrTree as Tree;
    sport = sportArg;
  }

  const resolved = resolveSourceInput(sourceOrTree, tree);
  const facts = extractSyntaxFacts(resolved.source, resolved.tree);
  const statements = classifyStatements(facts, references);
  dialectStack.processAll(statements, sport);
  resolveFusedEffortReferences(statements, references);
  const normalized = normalizeInlineRounds(adoptUnindentedChildren(statements));
  const result = splitCompoundEfforts(normalized);
  if (result !== normalized) {
    resolveFusedEffortReferences(result, references);
  }
  return result;
}

function hasNonStructuralPayload(stmt: ICodeStatement): boolean {
  return stmt.metrics.rawMetrics.some(m => {
    if (
      m.type === MetricType.Rounds ||
      m.type === MetricType.Rep ||
      m.type === MetricType.Hint ||
      m.type === MetricType.Text ||
      m.type === MetricType.Group
    ) {
      return false;
    }
    if (m.type === MetricType.Effort) {
      return typeof m.value === 'string' && !isStructuralContainerEffort(m.value);
    }
    return true;
  });
}

function isBareRoundsHeader(stmt: ICodeStatement): boolean {
  if (stmt.children.length > 0) return false;
  if (stmt.metrics.some(m => m.type === MetricType.Duration)) return false;
  if (hasNonStructuralPayload(stmt)) return false;
  if (stmt.metrics.some(m => m.type === MetricType.Rounds)) return true;
  // Handle "Rounds of N" where semantic-classifier stripped "Rounds of" leaving only RepMetric
  const hasRep = stmt.metrics.some(m => m.type === MetricType.Rep);
  return hasRep && typeof stmt.text === 'string' && /^\s*rounds?\s+of\b/i.test(stmt.text);
}

function isAdoptableMovementLine(stmt: ICodeStatement): boolean {
  if (stmt.children.length > 0) return false;
  if (stmt.metrics.some(m => m.type === MetricType.Rounds || m.type === MetricType.Duration)) return false;
  if (isBareRoundsHeader(stmt)) return false;
  return stmt.metrics.rawMetrics.some(m => {
    if (m.type === MetricType.Action || m.type === MetricType.Resistance || m.type === MetricType.Distance) {
      return true;
    }
    if (m.type === MetricType.Effort) {
      return typeof m.value === 'string' && !isStructuralContainerEffort(m.value);
    }
    return false;
  });
}

/**
 * When a bare rounds/rep-scheme header (`21-15-9`, `(21-15-9)`, `FOR TIME (21-15-9)`,
 * `3 rounds`, `Rounds of 21`) has no indented children and is immediately followed
 * by contiguous unindented movement lines, attach those movement lines as its children
 * so reps, movements, and loads remain properly attributed across rounds.
 */
function adoptUnindentedChildren<T extends ICodeStatement>(statements: T[]): T[] {
  if (statements.length < 2) return statements;
  const byId = new Map(statements.map(s => [s.id, s]));

  for (let i = 0; i < statements.length; i++) {
    const header = statements[i]!;
    if (!isBareRoundsHeader(header)) continue;
    if (header.line === undefined) continue;

    const adoptedIds: number[] = [];
    let prevLine: number = header.line;
    for (let j = i + 1; j < statements.length; j++) {
      const candidate = statements[j]!;
      if (candidate.parent !== header.parent) break;
      if (candidate.line === undefined || candidate.line !== prevLine + 1) break;
      if (!isAdoptableMovementLine(candidate)) break;
      adoptedIds.push(candidate.id);
      prevLine = candidate.line;
    }

    if (adoptedIds.length === 0) continue;
    const adoptedSet = new Set(adoptedIds);

    if (header.parent !== undefined) {
      const enclosing = byId.get(header.parent);
      if (enclosing) {
        enclosing.children = enclosing.children
          .map(group => group.filter(id => !adoptedSet.has(id)))
          .filter(group => group.length > 0);
      }
    }

    const groups: number[][] = [];
    for (const childId of adoptedIds) {
      const child = byId.get(childId)!;
      child.parent = header.id;
      const isCompose = child.metrics.rawMetrics.some(
        m => m.type === MetricType.Group && m.value === 'compose',
      );
      if (isCompose && groups.length > 0) {
        groups[groups.length - 1]!.push(childId);
      } else {
        groups.push([childId]);
      }
    }
    header.children = groups;
    header.isLeaf = false;
  }

  return statements;
}

function isInlineRoundsPrescription(stmt: ICodeStatement): boolean {
  if (stmt.children.length > 0) return false;
  if (!stmt.metrics.some(m => m.type === MetricType.Rounds)) return false;
  if (!stmt.metrics.some(m => m.type === MetricType.Rep)) return false;
  if (stmt.metrics.some(m => m.type === MetricType.Duration)) return false;
  if (hasNonStructuralPayload(stmt)) return true;

  // Preserve asymmetrical "(5) 3" where a distinct scalar Rep token follows a Rounds token,
  // but never split a bare rep-scheme header ("21-15-9", "(21-15-9)", "Rounds of 21-15-9")
  // into a phantom empty child.
  const repMetrics = stmt.metrics.rawMetrics.filter(m => m.type === MetricType.Rep);
  if (repMetrics.length === 1) {
    const roundsMetric = stmt.metrics.rawMetrics.find(m => m.type === MetricType.Rounds);
    const roundsRaw = roundsMetric ? stmt.metricMeta.get(roundsMetric)?.raw : undefined;
    const repRaw = stmt.metricMeta.get(repMetrics[0]!)?.raw;
    if (repRaw !== undefined && roundsRaw !== undefined && repRaw !== roundsRaw && !roundsRaw.includes('-')) {
      return true;
    }
  }
  return false;
}

function cloneStatement<T extends ICodeStatement>(stmt: T): T {
  const clone = Object.create(Object.getPrototypeOf(stmt));
  Object.assign(clone, stmt);
  return clone;
}

/**
 * Splits an inline rounds prescription (`5x5 Back Squat @100kg`, `(5) 5 …`) on
 * one source line into a parent Statement carrying the Rounds+Rep scheme and a
 * child Statement carrying movement/load/hints. Both keep the original line and
 * per-metric source slices; ids stay structural (document order), so identity is
 * independent of the physical line. Split descendants are owned exactly once —
 * by their direct parent; higher ancestors drop the stale reference.
 */
function normalizeInlineRounds<T extends ICodeStatement>(statements: T[]): T[] {
  if (!statements.some(isInlineRoundsPrescription)) return statements;

  const out: T[] = [];
  const oldToNew = new Map<number, number>();
  const directParentOf = new Map<number, number>();
  const childCloneOf = new Map<T, T>();
  const splitOriginOf = new Map<T, number>();

  for (const stmt of statements) {
    if (!isInlineRoundsPrescription(stmt)) {
      oldToNew.set(stmt.id, out.length);
      out.push(stmt);
      continue;
    }
    if (stmt.parent !== undefined) directParentOf.set(stmt.id, stmt.parent);

    const parent = cloneStatement(stmt);
    const child = cloneStatement(stmt);
    const isScheme = (m: IMetric) => m.type === MetricType.Rounds || m.type === MetricType.Rep;
    parent.metrics = MetricContainer.from(stmt.metrics.filter(isScheme), parent.id);
    child.metrics = MetricContainer.from(stmt.metrics.filter(m => !isScheme(m)), child.id);
    parent.metricMeta = new Map([...stmt.metricMeta].filter(([m]) => isScheme(m)));
    child.metricMeta = new Map([...stmt.metricMeta].filter(([m]) => !isScheme(m)));
    parent.isLeaf = false;
    child.isLeaf = true;
    parent.children = [];
    child.children = [];
    childCloneOf.set(child, parent);
    splitOriginOf.set(parent, stmt.id);
    oldToNew.set(stmt.id, out.length);
    out.push(parent, child);
  }

  return out.map((stmt, id) => {
    const oldId = stmt.id;
    stmt.id = id;
    // Rebuild containers so the metric owner equals the final statement id.
    stmt.metrics = MetricContainer.from(stmt.metrics, stmt.id);

    const parentClone = childCloneOf.get(stmt);
    if (parentClone) {
      stmt.parent = id - 1;
      return stmt;
    }
    if (splitOriginOf.has(stmt)) {
      stmt.children = [[id + 1]];
      const oldParent = directParentOf.get(splitOriginOf.get(stmt)!);
      stmt.parent = oldParent === undefined ? undefined : oldToNew.get(oldParent);
      return stmt;
    }

    stmt.parent = stmt.parent === undefined ? undefined : oldToNew.get(stmt.parent);
    stmt.children = stmt.children
      .map(group => group
        // Split descendants are owned exactly once — by their direct parent.
        .filter(childId => !directParentOf.has(childId) || directParentOf.get(childId) === oldId)
        .map(childId => oldToNew.get(childId) ?? childId))
      .filter(group => group.length > 0);
    return stmt;
  });
}
