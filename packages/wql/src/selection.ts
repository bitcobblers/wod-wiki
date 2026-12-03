/**
 * Contribution selection — grain integrity and coverage (wayfinder
 * datadog-analytics ticket 16, per the automatic grain contract).
 *
 * Coverage is chosen within each workout/result and typed metric — never by
 * an `any attributed record exists` check over the whole query:
 *
 * - Detail observations and substitute summaries of the same population are
 *   duplicate representations: only one is aggregated (detail wins).
 * - A summary with a coverage partition (effort / group tags) disjoint from
 *   the present detail substitutes exactly for its uncovered partition —
 *   provided its retained statistics answer the requested operation.
 * - A retained population represented only by an insufficient summary
 *   reports insufficient evidence — never an invented observation.
 * - Explicit grain filters are hard source constraints and report
 *   limitations rather than silently switching representation.
 */

import type { AnalyticsDataPoint, ReducerStats, SummaryCoverage } from '@bitcobblers/wod-wiki-core';
import type { Aggregator } from './wql';

/** Compact coverage references carried on aggregate results (ticket 16
 *  explainability; ticket 18's drill-down consumes the on-demand detail). */
export interface CoverageReport {
    /** (resultId, metric) populations selected as detail observations. */
    detailPopulations: number;
    /** Substitute summaries that answered the requested operation. */
    selectedSummaries: Array<{ resultId: string; metricKey: string; coverage?: SummaryCoverage }>;
    /** Duplicate representations dropped because detail covered them. */
    ignoredDuplicates: Array<{ resultId: string; metricKey: string; id: string }>;
    /** Populations that could not answer the operation — reported, never
     *  silently omitted and never fabricated. */
    insufficientScopes: Array<{ resultId: string; metricKey: string; reason: string }>;
}

function normalizePartitionSlug(slug: string): string {
    return slug.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

/** The partition a representation covers — normalized effort + non-redundant group-tag identity. */
function partitionKey(coverage: SummaryCoverage | undefined, effortSlug: string | undefined): string {
    const rawEffort = coverage?.effortSlug ?? effortSlug ?? '';
    const normEffort = rawEffort ? normalizePartitionSlug(rawEffort) : '';
    const tags = coverage?.groupTags
        ? Object.entries(coverage.groupTags)
            .filter(([k, v]) => !(k === 'effort' && normalizePartitionSlug(v) === normEffort))
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, v]) => `${k}=${v}`)
            .join(',')
        : '';
    return `${normEffort}|${tags}`;
}

/** Whether the retained statistics answer the requested operation. */
function statsSufficient(stats: ReducerStats | undefined, agg: Aggregator): boolean {
    if (!stats) {
        // A summary VALUE is itself the normalized total: sum-shaped and
        // endpoint aggregations are answerable from the value alone
        // (delta's two-observation rule is enforced by the reducer).
        return agg === 'sum' || agg === 'min' || agg === 'max' || agg === 'last' || agg === 'delta';
    }
    switch (agg) {
        case 'sum':
        case 'min':
        case 'max':
        case 'last':
            return true;
        case 'avg':
        case 'count':
            return typeof stats.observedCount === 'number';
        case 'delta':
            // Each summary contributes its value as one observation at its
            // metric date; the <2-observation rule is enforced by the
            // reducer (absent, not insufficient).
            return true;
    }
}

export interface SelectionContext {
    readonly groupBy?: readonly string[];
    readonly filters?: readonly { key: string }[];
}

export interface CoverageSelection {
    /** Facts to aggregate — one complete, non-overlapping representation. */
    selected: AnalyticsDataPoint[];
    report: CoverageReport;
}

/**
 * Coverage-based selection over the matched facts of one aggregate query.
 * Groups by (resultId, metricKey); within a group picks detail over
 * substituting summaries, admits only disjoint summary partitions, and
 * picks a single authoritative scope when only summaries exist.
 */
export function selectContributions(
    matched: readonly AnalyticsDataPoint[],
    agg: Aggregator,
    context?: SelectionContext,
): CoverageSelection {
    const report: CoverageReport = {
        detailPopulations: 0,
        selectedSummaries: [],
        ignoredDuplicates: [],
        insufficientScopes: [],
    };
    const selected: AnalyticsDataPoint[] = [];

    // Population = one result × one metric key.
    const populations = new Map<string, AnalyticsDataPoint[]>();
    for (const fact of matched) {
        const key = `${fact.resultId}\u0000${fact.metricKey ?? fact.type}`;
        const bucket = populations.get(key);
        if (bucket) bucket.push(fact);
        else populations.set(key, [fact]);
    }

    for (const [populationKey, facts] of populations) {
        const [resultId, metricKey] = populationKey.split('\u0000');
        // Direct observations are detail regardless of storage grain —
        // user-recorded summary-grain values (wellness) are genuine
        // observations, not substitutes.
        const detail = facts.filter(
            (f) => f.grain !== 'summary' || f.representationKind === 'direct',
        );
        const summaries = facts.filter((f) => f.grain === 'summary' && f.representationKind !== 'direct');

        if (detail.length > 0) {
            report.detailPopulations += 1;
            selected.push(...detail);
            // Detail wins over all engine-calculated summaries for the same
            // (resultId, metricKey) population as well as any workout-wide or
            // overlapping summary partition. Only genuine substitute summaries
            // for disjoint partitions may supplement missing detail.
            const detailPartitions = new Set(detail.map((f) => partitionKey(undefined, f.effortSlug)));
            for (const summary of summaries) {
                const summaryPartition = partitionKey(summary.summaryCoverage, summary.effortSlug);
                if (
                    summary.representationKind !== 'calculated' &&
                    summary.summaryCoverage !== undefined &&
                    summary.summaryCoverage.scope !== 'workout' &&
                    summaryPartition !== '|' &&
                    !detailPartitions.has(summaryPartition) &&
                    statsSufficient(summary.reducerStats, agg)
                ) {
                    report.selectedSummaries.push({ resultId, metricKey, coverage: summary.summaryCoverage });
                    selected.push(summary);
                } else {
                    report.ignoredDuplicates.push({ resultId, metricKey, id: summary.id });
                }
            }
            continue;
        }

        // Summaries only: never sum both workout-level and effort/partition-level
        // summaries for the same (resultId, metricKey). Pick the single
        // authoritative scope matching the query's grouping/filter dimensions.
        const workoutSummaries = summaries.filter(
            (s) =>
                s.summaryCoverage?.scope === 'workout' ||
                (!s.summaryCoverage && !s.effortSlug && !s.dimensions),
        );
        const partitionSummaries = summaries.filter((s) => !workoutSummaries.includes(s));

        const partitionTagKeys = new Set<string>(['effort', 'discipline', 'intensityTier', 'grade']);
        for (const ps of partitionSummaries) {
            if (ps.dimensions) {
                for (const k of Object.keys(ps.dimensions)) partitionTagKeys.add(k);
            }
            if (ps.summaryCoverage?.groupTags) {
                for (const k of Object.keys(ps.summaryCoverage.groupTags)) partitionTagKeys.add(k);
            }
        }
        const needsPartitionScope = Boolean(
            context?.groupBy?.some((d) => partitionTagKeys.has(d)) ||
            context?.filters?.some((f) => partitionTagKeys.has(f.key)),
        );

        const candidatePool = needsPartitionScope
            ? (partitionSummaries.length > 0 ? partitionSummaries : workoutSummaries)
            : (workoutSummaries.length > 0 ? workoutSummaries : partitionSummaries);
        const candidateSet = new Set(candidatePool);
        for (const summary of summaries) {
            if (!candidateSet.has(summary)) {
                report.ignoredDuplicates.push({ resultId, metricKey, id: summary.id });
            }
        }

        let anyUsable = false;
        for (const summary of candidatePool) {
            if (statsSufficient(summary.reducerStats, agg)) {
                report.selectedSummaries.push({ resultId, metricKey, coverage: summary.summaryCoverage });
                selected.push(summary);
                anyUsable = true;
            }
        }
        if (!anyUsable) {
            report.insufficientScopes.push({
                resultId,
                metricKey,
                reason: agg === 'avg' || agg === 'count' || agg === 'delta'
                    ? 'summary lacks the retained observation count this operation requires'
                    : 'no detail rows and no sufficient summary for this population',
            });
        }
    }

    return { selected, report };
}

/**
 * Dedupe facts by stable observation identity — overlapping scope fetches
 * (note feed + explicit result:, content joins) contribute each observation
 * once. Repeated same-valued measurements keep their distinct ids.
 */
export function dedupeById<T extends { id: string }>(facts: readonly T[]): T[] {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const fact of facts) {
        if (seen.has(fact.id)) continue;
        seen.add(fact.id);
        out.push(fact);
    }
    return out;
}
