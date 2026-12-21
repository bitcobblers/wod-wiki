import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PrincipalId, Session } from '@bitcobblers/wod-wiki-core';
import {
  logSessionAgainstExternalWorkout,
  prepareJournalSessionRun,
  type PreparedJournalSessionRun,
} from '@bitcobblers/wod-wiki-engine';
import { useWorkspace } from './context';

export interface WorkoutTimerShellProps {
  noteId: string;
  blockId?: string;
  journalDate?: string;
  scheduleItemId?: string;
  /** Subject principal ID whose session is recorded (defaults to active workspace actor). */
  subjectId?: PrincipalId;
  /** Optional recorder principal ID when logging on another subject's behalf. */
  recordedById?: PrincipalId;
  onComplete?: (session: Session) => void;
  onCancel?: () => void;
}

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function WorkoutTimerShell({
  noteId,
  blockId,
  journalDate,
  scheduleItemId,
  subjectId,
  recordedById,
  onComplete,
  onCancel,
}: WorkoutTimerShellProps): React.ReactElement {
  const { storage, actor, resolvePrincipalLabel } = useWorkspace();
  const [prepared, setPrepared] = useState<PreparedJournalSessionRun | null>(null);
  const [running, setRunning] = useState<boolean>(false);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const accumulatedRef = useRef<number>(0);

  const effectiveSubjectId = subjectId ?? actor.actorId;
  const effectiveRecorderId = recordedById ?? actor.actorId;

  useEffect(() => {
    let active = true;
    setError(null);
    void prepareJournalSessionRun(storage, {
      noteId,
      blockId,
      journalDate,
      scheduleItemId,
      actorId: actor.actorId,
      subjectId: effectiveSubjectId,
      recordedById: effectiveRecorderId,
    })
      .then((run) => {
        if (active) setPrepared(run);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [storage, noteId, blockId, journalDate, scheduleItemId, actor.actorId, effectiveSubjectId, effectiveRecorderId]);

  useEffect(() => {
    if (!running) return;
    startedAtRef.current = Date.now();
    const timer = setInterval(() => {
      if (startedAtRef.current !== null) {
        setElapsedMs(accumulatedRef.current + (Date.now() - startedAtRef.current));
      }
    }, 250);
    return () => {
      clearInterval(timer);
      if (startedAtRef.current !== null) {
        accumulatedRef.current += Date.now() - startedAtRef.current;
        startedAtRef.current = null;
      }
    };
  }, [running]);

  const handleToggle = useCallback(() => {
    setRunning((prev) => !prev);
  }, []);

  const handleFinish = useCallback(async () => {
    if (!prepared) return;
    setRunning(false);
    setSubmitting(true);
    setError(null);
    const totalMs =
      startedAtRef.current !== null
        ? accumulatedRef.current + (Date.now() - startedAtRef.current)
        : elapsedMs;
    try {
      const logged = await logSessionAgainstExternalWorkout(storage, {
        noteId: prepared.note.id,
        blockId: prepared.session.blockId,
        sessionId: prepared.session.id,
        journalDate: prepared.session.sessionDate,
        scheduleItemId,
        startedAt: prepared.session.startTime,
        durationMs: Math.max(1000, totalMs),
        completed: true,
        actorId: actor.actorId,
        subjectId: effectiveSubjectId,
        recordedById: effectiveRecorderId,
      });
      onComplete?.(logged.session);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }, [
    prepared,
    elapsedMs,
    storage,
    scheduleItemId,
    actor.actorId,
    effectiveSubjectId,
    effectiveRecorderId,
    onComplete,
  ]);

  if (error) {
    return (
      <div className="text-sm text-red-600" role="alert">
        {error}
      </div>
    );
  }
  if (!prepared) {
    return (
      <div className="text-sm text-zinc-500" role="status">
        Preparing workout…
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{prepared.note.title}</h2>
          {effectiveSubjectId !== actor.actorId && (
            <p className="text-xs text-sky-700 dark:text-sky-300">
              Logging for {resolvePrincipalLabel(effectiveSubjectId)}
            </p>
          )}
        </div>
        <div className="font-mono text-2xl font-bold tabular-nums" aria-live="off">
          {formatClock(elapsedMs)}
        </div>
      </div>

      <pre className="rounded-lg bg-zinc-50 dark:bg-zinc-900 p-3 text-xs font-mono whitespace-pre-wrap">
        {prepared.revision.rawContent}
      </pre>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleToggle}
          className="rounded-md bg-zinc-900 dark:bg-zinc-100 px-3 py-1.5 text-xs font-medium text-white dark:text-zinc-900"
        >
          {running ? 'Pause' : elapsedMs > 0 ? 'Resume' : 'Start'}
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleFinish()}
          className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {submitting ? 'Saving…' : 'Complete Session'}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
