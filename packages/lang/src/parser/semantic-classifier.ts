import { IMetric, MetricType, ParsedCodeStatement } from '@bitcobblers/wod-wiki-core';
import { ActionMetric } from '../runtime/compiler/metrics/ActionMetric';
import { DistanceMetric } from '../runtime/compiler/metrics/DistanceMetric';
import { DurationMetric } from '../runtime/compiler/metrics/DurationMetric';
import { EffortMetric } from '../runtime/compiler/metrics/EffortMetric';
import { EquipmentMetric } from '../runtime/compiler/metrics/EquipmentMetric';
import { GroupMetric } from '../runtime/compiler/metrics/GroupMetric';
import { PropertyMetric } from '../runtime/compiler/metrics/PropertyMetric';
import { RepMetric } from '../runtime/compiler/metrics/RepMetric';
import { ResistanceMetric } from '../runtime/compiler/metrics/ResistanceMetric';
import { RoundsMetric } from '../runtime/compiler/metrics/RoundsMetric';
import { TextMetric } from '../runtime/compiler/metrics/TextMetric';
import { hintMetric } from '../metrics/hints';
import type { ReferenceIndex, ReferenceResolutionDefaults, ResolvedReferences } from '../effort-registry/reference-resolution';
import { UnitRegistry } from '../metrics/units';
import { EMPTY_UNIT, metricForDimension } from '../runtime/compiler/metrics/dimensionFactory';
import { SyntaxFacts, SyntaxMeta, SyntaxPrimitive, SyntaxStatement } from './syntax-facts';
import type { PropertyPrimitive, TagRefPrimitive } from './syntax-facts';
import {
    resolveTagContributions,
    tagContributionMetrics,
    tagMarkerType,
    tagReferenceFor,
} from '../tags/TagContributions';
import { isStructuralContainerEffort } from '../metrics/presentation/labelFormatting';
import { getReferenceMetadata, TAG_REFERENCE_METADATA_KEY, type TagIndex, type TagReferenceMetadata } from '@bitcobblers/wod-wiki-core';

type MetricPair = { metrics: IMetric; meta: SyntaxMeta };

/**
 * One classified metric and where it came from.
 *
 * `explicit` is what the line states, `contributed` is what a tag brings,
 * and `marker` records that a tag applied to the statement.
 */
type ClassifiedSlot =
  | { kind: 'explicit'; pair: MetricPair }
  | { kind: 'contributed'; pair: MetricPair }
  | { kind: 'marker'; pair: MetricPair };

/** Property keys the classifier understands, mapped to their metric type. */
export const PROPERTY_KEY_TO_METRIC_TYPE: Record<string, MetricType> = {
  rpe: MetricType.SessionRPE,
  rir: MetricType.RIR,
  intensity: MetricType.Intensity,
  load: MetricType.Load,
  volume: MetricType.Volume,
  work: MetricType.Work,
  // `sound: classic` names a sound profile, the same way a `#sound-classic`
  // tag reference does.
  sound: MetricType.Sound,
};

/** Parser-level reference configuration: shared index + note-level defaults. */
export interface ParseReferences {
  index?: ReferenceIndex;
  defaults?: ReferenceResolutionDefaults;
  /** Tags a script can reference with `#tag-slug`. */
  tags?: TagIndex;
}

/** Structural keywords that lex as effort words but are not movements. */
export const STRUCTURAL_EFFORT_WORDS: ReadonlySet<string> = new Set(['rest', 'amrap', 'emom', 'tabata', 'for time']);

const STANDARD_UNITS = UnitRegistry.standard();

/** Sport-dialect mass unit tokens recognized outside the base standard unit set. */
const DIALECT_UNIT_WORDS: ReadonlySet<string> = new Set(['pood', 'poods', 'pd']);

/** Explicit count labels inside parentheses that denote rounds/sets rather than physical units. */
const ROUNDS_LABEL_WORDS = /^(rounds?|rds?|sets?|laps?|cycles?|intervals?)$/i;

/** Time unit suffixes inside parenthesized durations such as `(20s)` or `(2min)`. */
const TIME_UNIT_SECONDS: Readonly<Record<string, number>> = {
  s: 1,
  sec: 1,
  secs: 1,
  second: 1,
  seconds: 1,
  min: 60,
  mins: 60,
  minute: 60,
  minutes: 60,
  hr: 3600,
  hrs: 3600,
  hour: 3600,
  hours: 3600,
};

function formatSecondsAsTimer(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad2 = (n: number): string => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  if (minutes > 0) {
    return `${minutes}:${pad2(seconds)}`;
  }
  return `:${pad2(seconds)}`;
}

/** Property keys resolved against the reference catalog (effort/equipment). */
export const REFERENCE_PAIR_KEYS: ReadonlySet<string> = new Set(['effort', 'equipment']);

function referenceMetadata(resolution: ResolvedReferences): Record<string, unknown> {
  return {
    matched: resolution.matched,
    source: resolution.label,
    ...(resolution.effortRef || resolution.equipment.length > 0
      ? { refs: [...(resolution.effortRef ? [resolution.effortRef] : []), ...resolution.equipment] }
      : {}),
    ...(resolution.remaining ? { remaining: resolution.remaining } : {}),
    ...(resolution.diagnostics.length > 0 ? { diagnostics: resolution.diagnostics } : {}),
  };
}

export function classifyStatements(facts: SyntaxFacts, references?: ParseReferences): ParsedCodeStatement[] {
  return facts.statements.map((fact) => {
    const statement = new ParsedCodeStatement();

    const slots: ClassifiedSlot[] = [];
    for (const primitive of fact.primitives) {
      slots.push(...classifySlots(primitive, references));
    }

    // What the line states wins over what a tag brings: a contributed metric
    // only fills a type the statement does not already carry. The explicit
    // metrics are known only once every primitive is classified, so the slots
    // are separated first and merged after.
    const explicitTypes = new Set<string>();
    for (const slot of slots) {
      if (slot.kind === 'explicit') explicitTypes.add(slot.pair.metrics.type);
    }
    const contributedTypes = new Set<string>();
    const metricPairs: MetricPair[] = [];
    for (const slot of slots) {
      if (slot.kind !== 'contributed') {
        metricPairs.push(slot.pair);
        continue;
      }
      const type = slot.pair.metrics.type;
      if (explicitTypes.has(type) || contributedTypes.has(type)) continue;
      contributedTypes.add(type);
      metricPairs.push(slot.pair);
    }

    const mergedPairs = mergeFragments(metricPairs);
    const finalPairs = references?.index
      ? applyReferenceResolution(mergedPairs, fact, references)
      : mergedPairs;

    statement.metrics = finalPairs.map((pair) => pair.metrics);
    statement.metricMeta = new Map(finalPairs.map((pair) => [pair.metrics, pair.meta]));
    const effortMetric = finalPairs.find((p) => p.metrics.type === MetricType.Effort)?.metrics;
    const effortRef = getReferenceMetadata(effortMetric?.metadata)?.refs?.find((r) => r.kind === 'effort');
    if (effortRef?.slug) {
      statement.exerciseId = effortRef.slug;
    }
    statement.id = fact.id;
    statement.line = fact.line;
    statement.text = fact.meta.raw;
    statement.raw = fact.meta.raw;
    statement.meta = fact.meta;
    statement.parent = fact.parentId;
    statement.children = fact.children;
    statement.isLeaf = fact.isLeaf;

    return statement;
  });
}

/**
 * The meta of the equipment token itself — prefix or suffix of the authored label.
 *
 * `KB swings` resolves to equipment `KB` (prefix) and effort `swings`;
 * `Snatch Kettlebell` resolves to effort `Snatch` and equipment `Kettlebell` (suffix).
 * Their marks cover disjoint ranges and never overlap.
 */
function equipmentMeta(resolution: ResolvedReferences, authored: string, meta: SyntaxMeta): SyntaxMeta {
  if (resolution.matched !== 'split' || !resolution.remaining) return meta;
  if (resolution.equipmentSpan) {
    const leadingTrim = authored.length - authored.trimStart().length;
    const start = leadingTrim + resolution.equipmentSpan.start;
    const end = leadingTrim + resolution.equipmentSpan.end;
    const raw = meta.raw.slice(start, end);
    const length = raw.length;
    if (length > 0) {
      return {
        ...meta,
        startOffset: meta.startOffset + start,
        endOffset: meta.startOffset + end,
        length,
        columnStart: meta.columnStart + start,
        columnEnd: meta.columnStart + end,
        raw,
      };
    }
  }
  const prefixEnd = authored.trimEnd().length - resolution.remaining.length;
  if (prefixEnd <= 0) return meta;
  const raw = meta.raw.slice(0, prefixEnd).trimEnd();
  const length = raw.length;
  if (length <= 0) return meta;
  return {
    ...meta,
    endOffset: meta.startOffset + length,
    length,
    columnEnd: meta.columnStart + length,
    raw,
  };
}

/**
 * Statement-level reference resolution: explicit JSON refs, equipment-prefix
 * split with canonical EffortMetric/EquipmentMetric emission, and note-default
 * effort fill for leaf exercise lines missing a movement. Rest/group headings
 * and timer-only lines never receive defaults.
 */
function applyReferenceResolution(pairs: MetricPair[], fact: SyntaxStatement, references: ParseReferences): MetricPair[] {
  const index = references.index!;
  const { defaults } = references;
  const result: MetricPair[] = [];

  const emitResolution = (resolution: ResolvedReferences, authored: string, meta: SyntaxMeta): void => {
    if (resolution.effortRef || resolution.matched !== 'none' || resolution.diagnostics.length > 0) {
      result.push({
        metrics: new EffortMetric(authored, {
          resolvedSlug: resolution.effortRef?.slug,
          canonicalLabel: resolution.effortRef?.label,
          references: referenceMetadata(resolution),
        }),
        meta,
      });
    }
    if (resolution.equipment.length > 0) {
      const eqMeta = equipmentMeta(resolution, authored, meta);
      const eqSource = resolution.matched === 'split'
        ? eqMeta.raw
        : resolution.matched === 'explicit' || resolution.matched === 'whole'
          ? resolution.equipment.map(ref => ref.label).join(', ')
          : authored;
      result.push({
        metrics: new EquipmentMetric(
          resolution.equipment.map(ref => ref.slug),
          {
            refs: resolution.equipment,
            source: eqSource,
            matched: resolution.matched,
            diagnostics: resolution.diagnostics,
            ...(resolution.matched === 'whole' ? { origin: 'compiler' as const } : {}),
          },
        ),
        meta: eqMeta,
      });
    }
  };

  // Explicit JSON reference objects — classify their pairs up front.
  const handledRawObjects = new Set<string>();
  const malformedHints: MetricPair[] = [];
  for (const primitive of fact.primitives) {
    if (primitive.kind !== 'metric_object') continue;
    if (handledRawObjects.has(primitive.raw)) continue;
    handledRawObjects.add(primitive.raw);

    if (primitive.pairs.length === 0) {
      // Malformed JSON — currently silent; make the rejection visible.
      malformedHints.push({
        metrics: {
          ...hintMetric('reference.malformed_json', 'parser'),
          metadata: referenceMetadata(index.resolve(primitive.raw)),
        },
        meta: primitive.meta,
      });
      continue;
    }
    const hasReferenceKeys = primitive.pairs.some(pair => REFERENCE_PAIR_KEYS.has(pair.key.toLowerCase()));
    if (!hasReferenceKeys) continue;

    const resolution = index.resolve(primitive.raw);
    if (resolution.matched === 'explicit') {
      emitResolution(resolution, primitive.raw, primitive.meta);
    }
    // Non-reference sibling keys stay authored properties.
    for (const pair of primitive.pairs) {
      if (REFERENCE_PAIR_KEYS.has(pair.key.toLowerCase())) continue;
      const metricType = PROPERTY_KEY_TO_METRIC_TYPE[pair.key.toLowerCase()] ?? MetricType.Custom;
      const rawValue = Array.isArray(pair.value) ? pair.value.join(', ') : pair.value;
      result.push({
        metrics: new PropertyMetric(pair.key, rawValue, { type: metricType, image: `${pair.key}: ${rawValue}` }),
        meta: primitive.meta,
      });
    }
  }

  let sawEffortMetric = false;
  let sawDurationMetric = false;
  let sawMovementQuantity = false;
  let statementMeta: SyntaxMeta | undefined;

  for (const pair of pairs) {
    const metric = pair.metrics;

    // JSON-object property pairs already handled above.
    if (metric.type === MetricType.Custom && handledRawObjects.has(pair.meta.raw)) continue;

    if (metric.type === MetricType.Effort) {
      const authored = metric instanceof EffortMetric ? metric.effort : String(metric.value ?? '');
      const normalized = authored.trim().toLowerCase();
      if (
        STRUCTURAL_EFFORT_WORDS.has(normalized)
        || isStructuralContainerEffort(authored)
        || STANDARD_UNITS.has(normalized)
        || DIALECT_UNIT_WORDS.has(normalized)
      ) {
        result.push(pair);
        continue;
      }
      sawEffortMetric = true;
      const resolution = index.resolve(authored, defaults);
      if (resolution.matched === 'none' && resolution.diagnostics.length === 0) {
        result.push(pair);
        continue;
      }
      emitResolution(resolution, authored, pair.meta);
      continue;
    }

    if (metric.type === MetricType.Duration) sawDurationMetric = true;
    if (metric.type === MetricType.Rep || metric.type === MetricType.Rounds
      || metric.type === MetricType.Resistance || metric.type === MetricType.Distance) {
      sawMovementQuantity = true;
    }

    result.push(pair);
    statementMeta ??= pair.meta;
  }

  // Note defaults fill an otherwise missing movement on leaf exercise lines only —
  // never rest/group headings or timer-only lines.
  if (defaults && !sawEffortMetric && fact.isLeaf && sawMovementQuantity && !sawDurationMetric) {
    const resolution = index.resolve('', defaults);
    if (resolution.effortRef) {
      emitResolution(resolution, resolution.effortRef.label, statementMeta ?? fact.meta);
    }
  }

  result.push(...malformedHints);
  return result;
}

/**
 * Re-resolve EffortMetrics produced by dialect unit fusion (e.g. `20m Row` →
 * `Distance(20, "m")` + `Effort("Row")`) so their canonical effort/equipment
 * references, display labels, and `statement.exerciseId` are attached.
 */
export function resolveFusedEffortReferences(
  statements: readonly ParsedCodeStatement[],
  references?: ParseReferences,
): void {
  if (!references?.index) return;
  const { index, defaults } = references;
  for (const statement of statements) {
    const current = statement.metrics.toArray();
    if (!current.some(m => m.type === MetricType.Effort && !m.metadata)) continue;
    const nextMetrics: IMetric[] = [];
    const nextMeta = new Map(statement.metricMeta);
    for (const metric of current) {
      if (metric.type !== MetricType.Effort || metric.metadata) {
        nextMetrics.push(metric);
        continue;
      }
      const authored = metric instanceof EffortMetric ? metric.effort : String(metric.value ?? '');
      const normalized = authored.trim().toLowerCase();
      if (
        STRUCTURAL_EFFORT_WORDS.has(normalized)
        || isStructuralContainerEffort(authored)
        || STANDARD_UNITS.has(normalized)
      ) {
        nextMetrics.push(metric);
        continue;
      }
      const meta = statement.metricMeta?.get(metric);
      const resolution = index.resolve(authored, defaults);
      if (resolution.matched === 'none' && resolution.diagnostics.length === 0) {
        nextMetrics.push(metric);
        continue;
      }
      nextMeta.delete(metric);
      if (resolution.effortRef || resolution.matched !== 'none' || resolution.diagnostics.length > 0) {
        const resolvedEffort = new EffortMetric(authored, {
          resolvedSlug: resolution.effortRef?.slug,
          canonicalLabel: resolution.effortRef?.label,
          references: referenceMetadata(resolution),
        });
        nextMetrics.push(resolvedEffort);
        if (meta) nextMeta.set(resolvedEffort, meta);
        if (resolution.effortRef?.slug) {
          statement.exerciseId = resolution.effortRef.slug;
        }
      }
      if (resolution.equipment.length > 0) {
        const eqMeta = meta ? equipmentMeta(resolution, authored, meta) : undefined;
        const eqSource = resolution.matched === 'split' && eqMeta
          ? eqMeta.raw
          : resolution.matched === 'whole' || resolution.matched === 'explicit'
            ? resolution.equipment.map(ref => ref.label).join(', ')
            : authored;
        const eqMetric = new EquipmentMetric(
          resolution.equipment.map(ref => ref.slug),
          {
            refs: resolution.equipment,
            source: eqSource,
            matched: resolution.matched,
            diagnostics: resolution.diagnostics,
            ...(resolution.matched === 'whole' ? { origin: 'compiler' as const } : {}),
          },
        );
        nextMetrics.push(eqMetric);
        if (eqMeta) nextMeta.set(eqMetric, eqMeta);
      }
    }
    statement.metrics.clear().add(...nextMetrics);
    statement.metricMeta = nextMeta;
  }
}

function classifyPrimitive(primitive: SyntaxPrimitive): MetricPair[] {
  switch (primitive.kind) {
    case 'lap':
      return [{ metrics: new GroupMetric(primitive.lapType, primitive.raw), meta: primitive.meta }];

    case 'duration': {
      const pairs: MetricPair[] = [];
      if (primitive.timerRaw) {
        pairs.push({ metrics: new DurationMetric(primitive.timerRaw, primitive.hasTrend, primitive.isRequired), meta: primitive.meta });
      }
      if (primitive.isRequired) {
        pairs.push({ metrics: hintMetric('behavior.required_timer', 'parser'), meta: primitive.meta });
      }
      return pairs;
    }

    case 'rounds': {
      if (primitive.sequence) {
        if (primitive.sequence.length === 1) {
          const amount = primitive.sequence[0];
          const trimmedLabel = primitive.label?.trim();
          if (!trimmedLabel || ROUNDS_LABEL_WORDS.test(trimmedLabel)) {
            return [{ metrics: new RoundsMetric(amount), meta: primitive.meta }];
          }

          const lowerLabel = trimmedLabel.toLowerCase();
          const unitSeconds = TIME_UNIT_SECONDS[lowerLabel];
          if (unitSeconds !== undefined) {
            const totalSeconds = Math.max(0, Math.round(amount * unitSeconds));
            return [{ metrics: new DurationMetric(formatSecondsAsTimer(totalSeconds)), meta: primitive.meta }];
          }

          if (/^(reps?)$/i.test(trimmedLabel)) {
            return [{ metrics: new RepMetric(amount), meta: primitive.meta }];
          }

          return [
            { metrics: new RepMetric(amount), meta: primitive.sequenceMeta ?? primitive.meta },
            { metrics: new EffortMetric(trimmedLabel), meta: primitive.labelMeta ?? primitive.meta },
          ];
        }

        return [
          { metrics: new RoundsMetric(primitive.sequence.length), meta: primitive.meta },
          ...primitive.sequence.map((value) => ({ metrics: new RepMetric(value), meta: primitive.meta })),
        ];
      }

      if (!primitive.label) {
        return [];
      }

      const trimmedLabel = primitive.label.trim();
      const lowerLabel = trimmedLabel.toLowerCase();
      if (/^(reps?)$/i.test(trimmedLabel)) {
        return [{ metrics: new RepMetric(undefined), meta: primitive.meta }];
      }
      const stdUnit = STANDARD_UNITS.get(lowerLabel);
      if (stdUnit) {
        return [{ metrics: metricForDimension(undefined, trimmedLabel, stdUnit.dimension), meta: primitive.meta }];
      }
      if (DIALECT_UNIT_WORDS.has(lowerLabel)) {
        return [{ metrics: new ResistanceMetric(undefined, trimmedLabel), meta: primitive.meta }];
      }
      if (TIME_UNIT_SECONDS[lowerLabel] !== undefined) {
        return [{ metrics: new DurationMetric(':?'), meta: primitive.meta }];
      }

      return [{ metrics: new RoundsMetric(primitive.label), meta: primitive.meta }];
    }

    case 'round_scheme': {
      // NxM — N rounds of M reps each; same Rounds+Rep scheme as paren ladders.
      return [
        { metrics: new RoundsMetric(primitive.rounds), meta: primitive.meta },
        { metrics: new RepMetric(primitive.reps), meta: primitive.meta },
      ];
    }

    case 'action': {
      const actionText = primitive.hasColonPrefix
        ? primitive.raw.substring(2, primitive.raw.length - 1).trim()
        : primitive.raw.substring(1, primitive.raw.length - 1).trim();
      return [{ metrics: new ActionMetric(actionText, { raw: actionText }), meta: primitive.meta }];
    }

    case 'text': {
      const content = primitive.raw.substring(2).trim();
      return [{ metrics: new TextMetric(content, undefined), meta: primitive.meta }];
    }

    case 'heading': {
      const match = primitive.raw.match(/^(#+)\s*(.*)$/);
      const level = match ? String(match[1].length) : '1';
      const content = match ? match[2].trim() : primitive.raw.substring(1).trim();
      return [{ metrics: new TextMetric(content, level), meta: primitive.meta }];
    }

    case 'quantity': {
      if (primitive.hasAtSign) {
        return [{ metrics: new ResistanceMetric(primitive.value, EMPTY_UNIT), meta: primitive.meta }];
      }

      return [{ metrics: new RepMetric(primitive.value), meta: primitive.meta }];
    }

    case 'effort':
      return [{ metrics: new EffortMetric(primitive.raw), meta: primitive.meta }];

    case 'property': {
      return [propertyPair(primitive)];
    }

    case 'metric_object': {
      const pairs = primitive.pairs;
      return pairs.map((pair) => {
        const metricType = PROPERTY_KEY_TO_METRIC_TYPE[pair.key.toLowerCase()] ?? MetricType.Custom;
        const rawValue = Array.isArray(pair.value) ? pair.value.join(', ') : pair.value;
        return {
          metrics: new PropertyMetric(pair.key, rawValue, {
            type: metricType,
            image: `${pair.key}: ${rawValue}`,
          }),
          meta: primitive.meta,
        };
      });
    }

    default:
      return [];
  }
}

/**
 * Classify one primitive into the metrics it states, contributes, or marks.
 *
 * A tag reference (`#tag-slug`) is not a value the line states — it points
 * at what the tag brings — so it is classified separately from the other
 * primitives.
 */
function classifySlots(primitive: SyntaxPrimitive, references?: ParseReferences): ClassifiedSlot[] {
  if (primitive.kind === 'property' && primitive.tagRefs !== undefined) {
    return propertyTagSlots(primitive, references);
  }
  if (primitive.kind === 'tag_ref') {
    return fragmentTagSlots(primitive, references);
  }
  return classifyPrimitive(primitive).map(pair => ({ kind: 'explicit', pair }));
}

/**
 * The slots a tag reference produces: the metrics the tag contributes, and a
 * marker recording that the tag applied to the statement.
 *
 * Several references can be stacked on one line, so every one contributes.
 * A reference to a tag the catalogue does not know keeps the line's own
 * property metric, so the reference stays visible exactly as written.
 */
function propertyTagSlots(primitive: PropertyPrimitive, references?: ParseReferences): ClassifiedSlot[] {
  const { slots, resolved } = referenceSlots(primitive.tagRefs ?? [], primitive.meta, references);
  if (resolved) {
    // Stacked tag references ARE the explicit value of a property line, so every
    // referenced tag contributes rather than colliding on metric type.
    return slots.map(slot => (slot.kind === 'contributed' ? { kind: 'explicit', pair: slot.pair } : slot));
  }
  return [{ kind: 'explicit', pair: propertyPair(primitive) }];
}

/**
 * The slots a tag reference standing on a line produces.
 *
 * A reference the catalogue does not know keeps a metric showing the
 * reference as written, so an unresolved tag stays visible.
 */
function fragmentTagSlots(primitive: TagRefPrimitive, references?: ParseReferences): ClassifiedSlot[] {
  const { slots, resolved } = referenceSlots([primitive.slug], primitive.meta, references);
  if (resolved) return slots;
  return [{
    kind: 'explicit',
    pair: {
      metrics: {
        type: MetricType.Custom,
        value: primitive.raw,
        origin: 'parser',
        image: primitive.raw,
      },
      meta: primitive.meta,
    },
  }];
}

/**
 * The slots a set of tag references produces, and whether any of them
 * resolved to a tag the catalogue knows.
 */
function referenceSlots(
  slugs: readonly string[],
  meta: SyntaxMeta,
  references?: ParseReferences,
): { slots: ClassifiedSlot[]; resolved: boolean } {
  const slots: ClassifiedSlot[] = [];
  let resolved = false;

  for (const slug of slugs) {
    const contributions = resolveTagContributions(references?.tags, slug);
    // The tag the line points at: the metrics it brings record where they
    // came from, so the editor can link to the tag.
    const reference = tagReferenceFor(references?.tags, slug);

    const contributed = tagContributionMetrics(contributions.metrics);
    if (contributed.length > 0) resolved = true;
    for (const metric of contributed) {
      slots.push({
        kind: 'contributed',
        pair: { metrics: withTagReference(metric, reference), meta },
      });
    }

    for (const tag of contributions.tags) {
      resolved = true;
      // Each tag that applied carries its own reference — a tag a tag
      // applies is a reference of its own, not of the tag that applied it.
      const tagReference = tag === slug
        ? reference
        : tagReferenceFor(references?.tags, tag);
      slots.push({
        kind: 'marker',
        pair: {
          metrics: withTagReference({
            type: tagMarkerType(tag),
            value: tag,
            origin: 'parser',
            image: tag,
          }, tagReference),
          meta,
        },
      });
    }
  }

  return { slots, resolved };
}

/** A metric that records the tag it came from. */
function withTagReference(metric: IMetric, reference: TagReferenceMetadata): IMetric {
  return {
    ...metric,
    metadata: { ...(metric.metadata ?? {}), [TAG_REFERENCE_METADATA_KEY]: reference },
  };
}

/** The property metric a line states outright. */
function propertyPair(primitive: PropertyPrimitive): MetricPair {
  const metricType = PROPERTY_KEY_TO_METRIC_TYPE[primitive.key.toLowerCase()] ?? MetricType.Custom;
  return {
    metrics: new PropertyMetric(primitive.key, primitive.value, {
      type: metricType,
      image: primitive.raw,
    }),
    meta: primitive.meta,
  };
}

function foldRepLadders(pairs: MetricPair[]): MetricPair[] {
  const folded: MetricPair[] = [];
  let i = 0;
  while (i < pairs.length) {
    const first = pairs[i];
    if (first.metrics instanceof RepMetric && typeof first.metrics.reps === 'number') {
      const repItems: MetricPair[] = [first];
      let j = i;
      while (
        j + 2 < pairs.length &&
        pairs[j + 1].metrics instanceof EffortMetric &&
        (pairs[j + 1].metrics as EffortMetric).effort === '-' &&
        pairs[j + 1].meta.startOffset - pairs[j].meta.endOffset === 0 &&
        pairs[j + 2].metrics instanceof RepMetric &&
        typeof (pairs[j + 2].metrics as RepMetric).reps === 'number' &&
        pairs[j + 2].meta.startOffset - pairs[j + 1].meta.endOffset === 0
      ) {
        repItems.push(pairs[j + 2]);
        j += 2;
      }
      if (repItems.length >= 3) {
        const last = repItems[repItems.length - 1];
        const ladderMeta: SyntaxMeta = {
          ...first.meta,
          endOffset: last.meta.endOffset,
          columnEnd: last.meta.columnEnd,
          length: last.meta.endOffset - first.meta.startOffset,
          raw: repItems.map((item) => item.meta.raw).join('-'),
        };
        folded.push({ metrics: new RoundsMetric(repItems.length), meta: ladderMeta });
        folded.push(...repItems);
        i = j + 1;
        continue;
      }
    }
    folded.push(first);
    i++;
  }
  return folded;
}

function mergeFragments(pairs: MetricPair[]): MetricPair[] {
  const normalized = foldRepLadders(pairs);
  if (normalized.length < 2) return normalized;

  const result: MetricPair[] = [];
  let current = normalized[0];

  for (let index = 1; index < normalized.length; index++) {
    const next = normalized[index];

    if (current.metrics instanceof EffortMetric && next.metrics instanceof EffortMetric) {
      if (current.metrics.effort === '/' || current.metrics.effort === '|' ||
          next.metrics.effort === '/' || next.metrics.effort === '|') {
        result.push(current);
        current = next;
        continue;
      }
      const gap = next.meta.startOffset - current.meta.endOffset;
      if (gap <= 1) {
        const mergedMeta: SyntaxMeta = {
          ...current.meta,
          endOffset: next.meta.endOffset,
          columnEnd: next.meta.columnEnd,
          length: next.meta.endOffset - current.meta.startOffset,
          raw: current.meta.raw + (gap === 1 ? ' ' : '') + next.meta.raw,
        };
        current = {
          metrics: new EffortMetric(current.metrics.effort + (gap === 1 ? ' ' : '') + next.metrics.effort),
          meta: mergedMeta,
        };
        continue;
      }
    }

    if (current.metrics instanceof RepMetric && next.metrics instanceof EffortMetric && /^(reps?)$/i.test(next.metrics.effort)) {
      const gap = next.meta.startOffset - current.meta.endOffset;
      if (gap <= 1) {
        const mergedMeta: SyntaxMeta = {
          ...current.meta,
          endOffset: next.meta.endOffset,
          columnEnd: next.meta.columnEnd,
          length: next.meta.endOffset - current.meta.startOffset,
          raw: current.meta.raw + (gap === 1 ? ' ' : '') + next.meta.raw,
        };
        current = {
          metrics: current.metrics,
          meta: mergedMeta,
        };
        continue;
      }
    }

    if (
      current.metrics instanceof RepMetric &&
      typeof current.metrics.reps === 'number' &&
      next.metrics instanceof EffortMetric &&
      ROUNDS_LABEL_WORDS.test(next.metrics.effort.trim())
    ) {
      const gap = next.meta.startOffset - current.meta.endOffset;
      if (gap <= 1) {
        const mergedMeta: SyntaxMeta = {
          ...current.meta,
          endOffset: next.meta.endOffset,
          columnEnd: next.meta.columnEnd,
          length: next.meta.endOffset - current.meta.startOffset,
          raw: current.meta.raw + (gap === 1 ? ' ' : '') + next.meta.raw,
        };
        current = {
          metrics: new RoundsMetric(current.metrics.reps),
          meta: mergedMeta,
        };
        continue;
      }
    }

    // Consume trailing "of" / "of:" after RoundsMetric (e.g. "3 Rounds of").
    if (
      current.metrics instanceof RoundsMetric &&
      next.metrics instanceof EffortMetric &&
      /^of:?$/i.test(next.metrics.effort.trim())
    ) {
      const gap = next.meta.startOffset - current.meta.endOffset;
      if (gap <= 1) {
        const mergedMeta: SyntaxMeta = {
          ...current.meta,
          endOffset: next.meta.endOffset,
          columnEnd: next.meta.columnEnd,
          length: next.meta.endOffset - current.meta.startOffset,
          raw: current.meta.raw + (gap === 1 ? ' ' : '') + next.meta.raw,
        };
        current = {
          metrics: current.metrics,
          meta: mergedMeta,
        };
        continue;
      }
    }

    // Absorb leading "Rounds of" / "Round of" before a RepMetric or folded RoundsMetric
    // (e.g. "Rounds of 21", "Rounds of 21-15-9").
    if (
      current.metrics instanceof EffortMetric &&
      /^rounds?\s+of:?$/i.test(current.metrics.effort.trim()) &&
      (next.metrics instanceof RoundsMetric ||
        (next.metrics instanceof RepMetric && typeof next.metrics.reps === 'number'))
    ) {
      const gap = next.meta.startOffset - current.meta.endOffset;
      if (gap <= 1) {
        const mergedMeta: SyntaxMeta = {
          ...current.meta,
          endOffset: next.meta.endOffset,
          columnEnd: next.meta.columnEnd,
          length: next.meta.endOffset - current.meta.startOffset,
          raw: current.meta.raw + (gap === 1 ? ' ' : '') + next.meta.raw,
        };
        current = {
          metrics: next.metrics,
          meta: mergedMeta,
        };
        continue;
      }
    }

    if (current.metrics instanceof RepMetric && (next.metrics instanceof ResistanceMetric || next.metrics instanceof DistanceMetric)) {
      const gap = next.meta.startOffset - current.meta.endOffset;
      if (gap <= 1) {
        const mergedMeta: SyntaxMeta = {
          ...current.meta,
          endOffset: next.meta.endOffset,
          columnEnd: next.meta.columnEnd,
          length: next.meta.endOffset - current.meta.startOffset,
          raw: current.meta.raw + (gap === 1 ? ' ' : '') + next.meta.raw,
        };
        if (next.metrics instanceof ResistanceMetric && next.metrics.value.amount === undefined) {
          current = {
            metrics: new ResistanceMetric(current.metrics.reps, next.metrics.unit),
            meta: mergedMeta,
          };
          continue;
        }
        if (next.metrics instanceof DistanceMetric && next.metrics.value.amount === undefined) {
          current = {
            metrics: new DistanceMetric(current.metrics.reps, next.metrics.unit),
            meta: mergedMeta,
          };
          continue;
        }
      }
    }

    result.push(current);
    current = next;
  }

  result.push(current);
  return result;
}
