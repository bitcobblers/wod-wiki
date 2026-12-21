/**
 * useAnalyticsRange — URL-backed analytics range selector state.
 *
 * App-side hook (nuqs + react-router URL): the ui package's RangeSelector is
 * state-free, so the weeks value lives in the app's `?weeks=` query param
 * with a 16-week default and `'all'` for unbounded history.
 */
import { useQueryState } from 'nuqs';

export type AnalyticsRangeWeeks = 4 | 8 | 16;
export type AnalyticsRangeValue = AnalyticsRangeWeeks | 'all';

const VALID_WEEKS: readonly AnalyticsRangeWeeks[] = [4, 8, 16];

const parseAsWeeks = {
  parse(value: string): AnalyticsRangeValue | null {
    if (value === 'all') return 'all';
    const n = Number.parseInt(value, 10);
    return (VALID_WEEKS as readonly number[]).includes(n) ? (n as AnalyticsRangeWeeks) : null;
  },
  serialize(value: AnalyticsRangeValue): string {
    return String(value);
  },
  withDefault(defaultValue: AnalyticsRangeValue) {
    return { ...this, defaultValue };
  },
};

export function useAnalyticsRange(): [AnalyticsRangeValue, (weeks: AnalyticsRangeValue) => void] {
  return useQueryState('weeks', parseAsWeeks.withDefault(16));
}
