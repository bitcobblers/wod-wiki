import React, { useCallback, useEffect, useState } from 'react';
import {
  KNOWN_SECTION_WIDGETS,
  reconcileNoteBlocks,
  resolveNoteOwnership,
  resolveRecordOwnerId,
  resolveResourceVisibility,
  type BlockRevision,
  type Note,
  type ResolvedNoteOwnership,
} from '@bitcobblers/wod-wiki-core';
import { forkNoteToUserNotebook } from '@bitcobblers/wod-wiki-engine';
import { notebookOfItem, notebookOriginOfItem } from '@bitcobblers/wod-wiki-wql';
import { WorkspaceVisibilityBadge, useWorkspace } from './context';

export interface NoteEditorShellProps {
  noteId: string;
  /** Target notebook used when forking a read-only shared note into the actor's own space. */
  forkTargetNotebookId?: string;
  /** Optional custom editor renderer (e.g., CodeMirror 6 wrapper from `@bitcobblers/wod-wiki-ui`). */
  renderEditor?: (props: {
    value: string;
    readOnly: boolean;
    onChange: (next: string) => void;
  }) => React.ReactNode;
  onSaved?: (note: Note) => void;
  onForked?: (forkedNote: Note) => void;
  onStartWorkout?: (note: Note) => void;
}

export function NoteEditorShell({
  noteId,
  forkTargetNotebookId = 'notebook/journal',
  renderEditor,
  onSaved,
  onForked,
  onStartWorkout,
}: NoteEditorShellProps): React.ReactElement {
  const { storage, actor, resolvePrincipalLabel, onOpenShare } = useWorkspace();
  const [note, setNote] = useState<Note | null>(null);
  const [ownership, setOwnership] = useState<ResolvedNoteOwnership | null>(null);
  const [draft, setDraft] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const loaded = await storage.readonly('notes').get(noteId);
      if (!loaded) {
        setNote(null);
        setOwnership(null);
        return;
      }
      const resolved = resolveNoteOwnership(
        loaded,
        notebookOriginOfItem(loaded),
        notebookOfItem(loaded),
        { actorId: actor.actorId },
      );
      setNote(loaded);
      setOwnership(resolved);
      setDraft(loaded.rawContent);
      setTitle(loaded.title);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [storage, noteId, actor.actorId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = useCallback(async () => {
    if (!note || !ownership?.editable) return;
    setSaving(true);
    setError(null);
    try {
      const now = Date.now();
      const nextRev = note.sourceRevision + 1;
      const blocks = reconcileNoteBlocks(draft, {
        sourceRevision: nextRev,
        registeredWidgets: KNOWN_SECTION_WIDGETS,
      });
      const updated: Note = {
        ...note,
        title: title.trim() || note.title,
        rawContent: draft,
        sourceRevision: nextRev,
        blocks,
      };
      const revisions: BlockRevision[] = Object.values(blocks).map((b) => ({
        noteId: updated.id,
        blockId: b.id,
        version: b.version,
        kind: b.kind,
        rawContent: draft.slice(b.from, b.to),
        savedAt: now,
        ...(b.dialect ? { dialect: b.dialect } : {}),
        ...(b.sport ? { sport: b.sport } : {}),
      }));
      await storage.transaction(['notes', 'block_revisions'], 'readwrite', async (tx) => {
        await tx.readwrite('notes').put(updated);
        if (revisions.length > 0) {
          await tx.readwrite('block_revisions').putMany(revisions);
        }
      });
      setNote(updated);
      onSaved?.(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, [note, ownership, draft, title, storage, onSaved]);

  const handleFork = useCallback(async () => {
    if (!note) return;
    setSaving(true);
    setError(null);
    try {
      const forked = await forkNoteToUserNotebook(storage, note.id, forkTargetNotebookId);
      onForked?.(forked);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, [note, storage, forkTargetNotebookId, onForked]);

  if (loading) {
    return (
      <div className="text-sm text-zinc-500" role="status">
        Loading note…
      </div>
    );
  }
  if (!note || !ownership) {
    return (
      <div className="text-sm text-zinc-500" role="status">
        Note not found or not accessible.
      </div>
    );
  }

  const ownerId = resolveRecordOwnerId(note);
  const visibility = resolveResourceVisibility(note);
  const isReadOnly = !ownership.editable;

  return (
    <div className="space-y-3" data-ownership-kind={ownership.kind}>
      {ownership.kind === 'shared' && isReadOnly && (
        <div
          role="note"
          className="flex items-center justify-between gap-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200"
        >
          <span>Shared by {resolvePrincipalLabel(ownerId)} (read-only)</span>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleFork()}
            className="rounded-md bg-sky-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-50"
          >
            Fork to My Notes
          </button>
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {isReadOnly ? (
            <h2 className="text-lg font-semibold truncate">{note.title}</h2>
          ) : (
            <input
              type="text"
              aria-label="Note title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-md border border-zinc-300 dark:border-zinc-700 bg-transparent px-2.5 py-1 text-base font-semibold"
            />
          )}
          <WorkspaceVisibilityBadge visibility={visibility} />
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {ownership.kind === 'user' && onOpenShare && (
            <button
              type="button"
              onClick={() => onOpenShare({ kind: 'note', id: note.id, title: note.title })}
              className="rounded-md border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium"
            >
              Share
            </button>
          )}
          {onStartWorkout && (
            <button
              type="button"
              onClick={() => onStartWorkout(note)}
              className="rounded-md border border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium"
            >
              Start Workout
            </button>
          )}
          {!isReadOnly && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="rounded-md bg-zinc-900 dark:bg-zinc-100 px-3 py-1.5 text-xs font-medium text-white dark:text-zinc-900 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="text-xs text-red-600" role="alert">
          {error}
        </div>
      )}

      {renderEditor ? (
        renderEditor({ value: draft, readOnly: isReadOnly, onChange: setDraft })
      ) : (
        <textarea
          aria-label="Note content"
          readOnly={isReadOnly}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={12}
          className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-transparent p-3 font-mono text-sm"
        />
      )}
    </div>
  );
}
