/**
 * SchedulePeekDrawer — thin compatibility facade over the unified
 * `EntityPeekDrawer` shell.
 *
 * Schedule entry & Day summary inspection/editing now live inside the single
 * unified `EntityPeekDrawer` (`?peek=schedule:<id>` / `?peek=day:<date>`) so
 * there is ONE peek shell, ONE z-index layer, and ONE Escape handler across
 * the app. `forkScheduleItemForDay` and `SchedulePeekDrawer` remain exported
 * for existing callers and unit tests.
 */
import { useEffect, useMemo } from 'react';
import { TEST_IDS } from '@/lib/testIds';
import {
  EntityPeekDrawer,
  forkScheduleItemForDay,
  type EntityPeekTarget,
} from '../../components/organisms/EntityPeekDrawer';
import type { Entry } from '../../lib/entryMapper';
import { useOptionalNav } from '../../nav/NavContext';

export { forkScheduleItemForDay };

export interface SchedulePeekDrawerProps {
  entry: Entry | null;
  /** Civil date (`YYYY-MM-DD`) for Day-level peek mode when no individual entry is active. */
  dayDate?: string | null;
  /** Optional pre-projected calendar overlay entries for `dayDate` (fallback when storage is empty). */
  dayEntries?: readonly Entry[];
  onClose: () => void;
  onRunEntry?: (entry: Entry) => void;
  /** Trigger the Plan-for-date flow from Day-level peek mode. */
  onPlanForDate?: (dateKey: string) => void;
  /** Drill from Day-level peek into a specific entry peek. */
  onSelectEntry?: (entry: Entry) => void;
  onMutated?: () => void;
}

export function SchedulePeekDrawer({
  entry,
  dayDate = null,
  dayEntries,
  onClose,
  onRunEntry,
  onPlanForDate,
  onSelectEntry,
  onMutated,
}: SchedulePeekDrawerProps) {
  const nav = useOptionalNav();
  const navDispatch = nav?.dispatch;
  const isOpen = Boolean(entry || dayDate);

  useEffect(() => {
    if (!isOpen || !navDispatch) return;
    navDispatch({ type: 'SET_INSPECTOR_DRAWER', open: true });
    return () => {
      navDispatch({ type: 'SET_INSPECTOR_DRAWER', open: false });
    };
  }, [isOpen, navDispatch]);
  const target = useMemo<EntityPeekTarget | null>(() => {
    if (entry) {
      return {
        kind: 'schedule',
        scheduleId: entry.scheduleItemId ?? (entry.adHocSessionId ? `adhoc:${entry.adHocSessionId}` : undefined),
        entry,
      };
    }
    if (dayDate) {
      return { kind: 'day', date: dayDate };
    }
    return null;
  }, [entry, dayDate]);

  const scheduleCallbacks = useMemo(
    () => ({
      dayEntries,
      onRunEntry,
      onPlanForDate,
      onSelectEntry,
      onMutated,
    }),
    [dayEntries, onRunEntry, onPlanForDate, onSelectEntry, onMutated],
  );

  return (
    <EntityPeekDrawer
      target={target}
      onClose={onClose}
      layout="docked-right"
      scheduleCallbacks={scheduleCallbacks}
      testIdOverride={TEST_IDS.CALENDAR_PEEK_DRAWER}
      closeTestIdOverride={TEST_IDS.CALENDAR_PEEK_CLOSE}
      backdropTestIdOverride={TEST_IDS.CALENDAR_PEEK_BACKDROP}
    />
  );
}
