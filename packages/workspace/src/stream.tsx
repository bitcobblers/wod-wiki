import React, { useCallback, useEffect, useState } from 'react';
import type { Note, PrincipalId, ScheduleItem, Session } from '@bitcobblers/wod-wiki-core';
import {
  getJournalDayOverlay,
  scheduleNoteOnDate,
  type JournalDayOverlay,
} from '@bitcobblers/wod-wiki-engine';
import {
  WorkspaceVisibilityBadge,
  useWorkspace,
  useWorkspaceNotes,
} from './context';

export interface UseJournalDayOptions {
  subjectId?: PrincipalId;
}

export interface UseJournalDayResult {
  overlay: JournalDayOverlay | null;
  loading: boolean;
  error: Error | null;
  scheduleNote: (noteId: string, opts?: { slot?: string; notes?: string }) => Promise<ScheduleItem>;
  refresh: () => Promise<void>;
}

export function useJournalDay(
  date: string,
  options: UseJournalDayOptions = {},
): UseJournalDayResult {
  const { storage, actor } = useWorkspace();
  const [overlay, setOverlay] = useState<JournalDayOverlay | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await getJournalDayOverlay(storage, date, {
        ...(options.subjectId ? { subjectId: options.subjectId } : {}),
      });
      setOverlay(result);
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLoading(false);
    }
  }, [storage, date, options.subjectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const scheduleNote = useCallback(
    async (noteId: string, opts?: { slot?: string; notes?: string }) => {
      const targetOwnerId = options.subjectId ?? actor.actorId;
      const item = await scheduleNoteOnDate(storage, {
        noteId,
        date,
        ownerId: targetOwnerId,
        assignedById: targetOwnerId !== actor.actorId ? actor.actorId : undefined,
        slot: opts?.slot,
        notes: opts?.notes,
      });
      await refresh();
      return item;
    },
    [storage, date, options.subjectId, actor.actorId, refresh],
  );

  return { overlay, loading, error, scheduleNote, refresh };
}

export interface JournalDayStreamProps {
  date: string;
  subjectId?: PrincipalId;
  onOpenNote?: (noteId: string) => void;
  onStartWorkout?: (noteId: string, scheduleItemId?: string) => void;
  onOpenSession?: (session: Session) => void;
  emptyLabel?: string;
}

export function JournalDayStream({
  date,
  subjectId,
  onOpenNote,
  onStartWorkout,
  onOpenSession,
  emptyLabel = 'No workouts scheduled or logged for this day.',
}: JournalDayStreamProps): React.ReactElement {
  const { resolvePrincipalLabel } = useWorkspace();
  const { overlay, loading, error } = useJournalDay(date, { subjectId });

  if (loading) {
    return (
      <div className="text-sm text-zinc-500" role="status">
        Loading {date}…
      </div>
    );
  }
  if (error) {
    return (
      <div className="text-sm text-red-600" role="alert">
        {error.message}
      </div>
    );
  }

  const planned = overlay?.planned ?? [];
  const adhoc = overlay?.adhocSessions ?? [];

  if (planned.length === 0 && adhoc.length === 0) {
    return <p className="text-sm text-zinc-500">{emptyLabel}</p>;
  }

  return (
    <div className="space-y-4">
      {planned.length > 0 && (
        <section aria-label="Planned workouts" className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Scheduled
          </h3>
          <ul className="space-y-2" role="list">
            {planned.map(({ item, note, pairedSessions }) => {
              const title = note?.title || item.fallbackTitle || item.noteId;
              return (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 p-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm truncate">{title}</span>
                      <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                        {item.status}
                      </span>
                      {item.assignedById && item.assignedById !== item.ownerId && (
                        <span className="text-xs text-sky-700 dark:text-sky-300">
                          Assigned by {resolvePrincipalLabel(item.assignedById)}
                        </span>
                      )}
                    </div>
                    {pairedSessions.length > 0 && (
                      <p className="text-xs text-zinc-500 mt-0.5">
                        {pairedSessions.length} logged session{pairedSessions.length === 1 ? '' : 's'}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {onOpenNote && (
                      <button
                        type="button"
                        onClick={() => onOpenNote(item.noteId)}
                        className="rounded-md border border-zinc-300 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      >
                        Open
                      </button>
                    )}
                    {onStartWorkout && (
                      <button
                        type="button"
                        onClick={() => onStartWorkout(item.noteId, item.id)}
                        className="rounded-md bg-zinc-900 dark:bg-zinc-100 px-2.5 py-1 text-xs font-medium text-white dark:text-zinc-900"
                      >
                        Start
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {adhoc.length > 0 && (
        <section aria-label="Logged sessions" className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Logged Sessions
          </h3>
          <ul className="space-y-2" role="list">
            {adhoc.map(({ session, note }) => (
              <li
                key={session.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 p-3"
              >
                <div className="min-w-0">
                  <div className="font-medium text-sm truncate">{note?.title || session.noteId}</div>
                  <div className="text-xs text-zinc-500">
                    {Math.round(session.duration / 1000)}s · {session.status}
                  </div>
                </div>
                {onOpenSession && (
                  <button
                    type="button"
                    onClick={() => onOpenSession(session)}
                    className="rounded-md border border-zinc-300 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium"
                  >
                    Inspect
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export interface NotebookStreamProps {
  notebookId: string;
  search?: string;
  onSelectNote?: (note: Note) => void;
  onStartWorkout?: (note: Note) => void;
  emptyLabel?: string;
}

export function NotebookStream({
  notebookId,
  search,
  onSelectNote,
  onStartWorkout,
  emptyLabel = 'No notes in this notebook yet.',
}: NotebookStreamProps): React.ReactElement {
  const { resolvePrincipalLabel, onOpenShare } = useWorkspace();
  const { notes, loading, error } = useWorkspaceNotes({ notebookId, search });

  if (loading) {
    return (
      <div className="text-sm text-zinc-500" role="status">
        Loading notebook…
      </div>
    );
  }
  if (error) {
    return (
      <div className="text-sm text-red-600" role="alert">
        {error.message}
      </div>
    );
  }

  const contentNotes = notes.filter((entry) => entry.note.id !== notebookId);
  if (contentNotes.length === 0) {
    return <p className="text-sm text-zinc-500">{emptyLabel}</p>;
  }

  return (
    <ul className="space-y-2" role="list">
      {contentNotes.map(({ note, ownerId, visibility, ownership }) => (
        <li
          key={note.id}
          className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 dark:border-zinc-800 p-3"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-medium text-sm truncate">{note.title || note.id}</span>
              <WorkspaceVisibilityBadge visibility={visibility} />
              {ownership.kind === 'shared' && (
                <span className="text-xs text-zinc-500">
                  by {resolvePrincipalLabel(ownerId)}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {ownership.kind === 'user' && onOpenShare && (
              <button
                type="button"
                onClick={() => onOpenShare({ kind: 'note', id: note.id, title: note.title })}
                className="rounded-md border border-zinc-300 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium"
              >
                Share
              </button>
            )}
            {onSelectNote && (
              <button
                type="button"
                onClick={() => onSelectNote(note)}
                className="rounded-md border border-zinc-300 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium"
              >
                Open
              </button>
            )}
            {onStartWorkout && (
              <button
                type="button"
                onClick={() => onStartWorkout(note)}
                className="rounded-md bg-zinc-900 dark:bg-zinc-100 px-2.5 py-1 text-xs font-medium text-white dark:text-zinc-900"
              >
                Run
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
