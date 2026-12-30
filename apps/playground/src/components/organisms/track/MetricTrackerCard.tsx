import React, { useContext } from 'react';
import { createPortal } from 'react-dom';
import { useLiveSessionTelemetry, type LiveSummaryMetric } from '@/hooks/useRuntimeTimer';
import { cn } from '@/lib/utils';
import { computeColumnLabel, formatDurationSmart } from '@bitcobblers/wod-wiki-engine';
import { getMetricColorClasses } from '@/views/runtime/metricColorMap';
import { FocusedDialogHeaderCenterContext } from '@/components/molecules/FocusedDialog';

export interface MetricTrackerCardProps {
    className?: string;
    /** `tv` scales summary metrics for 10-foot legibility on Chromecast. */
    size?: 'default' | 'tv';
    /** Direct typed summary metrics (used by stateless Cast receiver frames). */
    summariesOverride?: readonly LiveSummaryMetric[];
    /** Fixture/test seam for static entries without a live runtime. */
    entriesOverride?: Array<{ label: string; value: unknown; unit?: string; metricType?: string }>;
}

/** Time-like metric types whose numeric values represent milliseconds. */
const TIME_LIKE_TYPES: Record<string, true> = {
    duration: true,
    time: true,
    elapsed: true,
    total: true,
    spans: true,
};

/** Format a tracker value based on inferred metric type and unit. */
export function formatTrackerValue(value: unknown, type: string, unit?: string): string {
    if (value === undefined || value === null) return '—';
    if (typeof value === 'string') return value;
    if (typeof value !== 'number' || !Number.isFinite(value)) return String(value);

    // Time-like values: assume milliseconds if no explicit time unit
    if (TIME_LIKE_TYPES[type]) {
        const timeUnit = unit?.toLowerCase();
        if (timeUnit === 'sec' || timeUnit === 's') {
            return formatDurationSmart(value * 1000);
        }
        if (timeUnit === 'min' || timeUnit === 'm') {
            return formatDurationSmart(value * 60 * 1000);
        }
        if (timeUnit === 'h' || timeUnit === 'hr') {
            return formatDurationSmart(value * 60 * 60 * 1000);
        }
        return formatDurationSmart(value);
    }

    // Standard numeric formatting
    if (Number.isInteger(value)) return String(value);
    return value.toFixed(1);
}

/**
 * MetricTrackerCard - Renders typed live Summary Metrics as compact bubbles.
 * Collapses to 0px when no summaries exist so narrow/short screens lose zero
 * vertical space.
 */
export const MetricTrackerCard: React.FC<MetricTrackerCardProps> = ({
    className,
    size = 'default',
    summariesOverride,
    entriesOverride,
}) => {
    const liveTelemetry = useLiveSessionTelemetry();
    const headerCenterSlot = useContext(FocusedDialogHeaderCenterContext);

    const items: Array<{ key: string; label: string; value: unknown; unit?: string; metricType: string }> =
        summariesOverride
            ? summariesOverride
                .filter((s): s is LiveSummaryMetric => Boolean(s))
                .map((s) => ({
                    key: s.key,
                    label: s.label,
                    value: s.value,
                    unit: s.unit || undefined,
                    metricType: String(s.metricType || 'metric'),
                }))
            : entriesOverride
                ? entriesOverride
                    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
                    .map((entry) => ({
                        key: entry.label,
                        label: computeColumnLabel(entry.label),
                        value: entry.value,
                        unit: entry.unit || undefined,
                        metricType: entry.metricType ?? 'metric',
                    }))
                : liveTelemetry.summaries
                    .filter((s): s is LiveSummaryMetric => Boolean(s))
                    .map((s) => ({
                        key: s.key,
                        label: s.label,
                        value: s.value,
                        unit: s.unit || undefined,
                        metricType: String(s.metricType || 'metric'),
                    }));

    if (items.length === 0) {
        return null;
    }

    const isTv = size === 'tv';
    const content = (
        <div className={cn("flex flex-wrap items-center justify-center overflow-hidden", isTv ? "gap-5 px-4 py-1" : "gap-3.5 px-2 py-0.5", className)}>
            {items.map((item, idx) => {
                const colorClasses = getMetricColorClasses(item.metricType);
                const textColorClass = colorClasses.split(' ').find((c) => c.startsWith('text-')) ?? 'text-foreground';
                const formattedValue = formatTrackerValue(item.value, item.metricType, item.unit);

                return (
                    <React.Fragment key={`tick-${item.key}`}>
                        {idx > 0 && <span className={cn("w-px bg-border/80", isTv ? "h-5" : "h-3")} aria-hidden="true" />}
                        <div className={cn("inline-flex items-baseline", isTv ? "gap-2" : "gap-1")} title={item.label}>
                            <span className={cn("font-medium text-muted-foreground", isTv ? "text-base" : "text-xs")}>{item.label}</span>
                            <span className={cn("font-mono font-bold tabular-nums", isTv ? "text-xl" : "text-xs", textColorClass)}>
                                {formattedValue}
                            </span>
                            {item.unit && !TIME_LIKE_TYPES[item.metricType] && (
                                <span className={cn("font-mono text-muted-foreground", isTv ? "text-base" : "text-xs")}>{item.unit}</span>
                            )}
                        </div>
                    </React.Fragment>
                );
            })}
        </div>
    );

    if (headerCenterSlot && !summariesOverride && !entriesOverride) {
        return createPortal(content, headerCenterSlot);
    }

    return content;
};
