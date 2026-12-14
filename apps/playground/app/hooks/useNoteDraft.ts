import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { NoteBlock } from '@/types/storage';
import { reconcileNoteBlocks, KNOWN_SECTION_WIDGETS } from '@bitcobblers/wod-wiki-core';
import { revertBlock } from '@/components/organisms/editor/BlockHistory';
import { captureRun } from '@/services/runCapture';
import { notePersistence } from '@/services/persistence';
import { applyNoteRenameToContent, deriveNoteTitle, normalizeNoteTitle } from '@/lib/noteTitle';
import type { HistoryRecord } from '@/types/history';
import type { EditorIdentitySnapshot } from '@/components/organisms/editor/NoteEditor';
import { useEditorSave } from './useEditorSave';

import {
  clearStagedNoteSave,
  isNoteDeleting,
  pendingNoteSaves,
  readStagedNoteSaves,
  registerActiveDraft,
  replayStagedNoteSaves,
  stageNoteSave,
  waitForAllPendingNoteSaves,
  waitForPendingNoteSave,
  type StagedNoteSave,
} from '@/services/persistence/pendingNoteSaves';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export {
  replayStagedNoteSaves,
  waitForAllPendingNoteSaves,
  waitForPendingNoteSave,
  type StagedNoteSave,
};

/** Title derivation shared by live saves and staged replays: frontmatter `title:`
 *  and leading H1 take precedence over fallback metadata title. */
function derivedTitle(rawContent: string, metadata?: { title?: string }): { title?: string } | undefined {
  const title = deriveNoteTitle(rawContent, metadata?.title);
  return title ? { title } : undefined;
}
export interface UseNoteDraftOptions {
  noteId: string;
  initialContent: string;
  initialBlocks?: Record<string, NoteBlock>;
  initialRevision?: number;
  metadata?: { title?: string };
  noteType?: 'note' | 'playground' | 'journal';
  onExternalChange?: (content: string) => void;
  onSavedRecord?: (saved: EditorIdentitySnapshot) => void;
}

export function areBlocksEqual(a?: Record<string, NoteBlock>, b?: Record<string, NoteBlock>): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    const bBlock = b[key];
    const aBlock = a[key];
    if (!bBlock || aBlock.from !== bBlock.from || aBlock.to !== bBlock.to || aBlock.kind !== bBlock.kind || aBlock.dialect !== bBlock.dialect || aBlock.sport !== bBlock.sport) {
      return false;
    }
  }
  return true;
}

export function useNoteDraft({
  noteId,
  initialContent,
  initialBlocks = {},
  initialRevision = 0,
  metadata,
  noteType = 'note',
  onExternalChange,
  onSavedRecord,
}: UseNoteDraftOptions) {
  const [committed, setCommitted] = useState({ blocks: initialBlocks, sourceRevision: initialRevision });
  const [restoredContent, setRestoredContent] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const committedRevisionRef = useRef(committed.sourceRevision);
  const draftRef = useRef<EditorIdentitySnapshot>({
    rawContent: initialContent,
    blocks: committed.blocks,
    sourceRevision: committed.sourceRevision,
  });
  const savedSnapshotRef = useRef<EditorIdentitySnapshot | null>(
    initialRevision > 0 ? draftRef.current : null,
  );
  const metadataRef = useRef(metadata);
  metadataRef.current = metadata;
  const onExternalChangeRef = useRef(onExternalChange);
  onExternalChangeRef.current = onExternalChange;
  const onSavedRecordRef = useRef(onSavedRecord);
  onSavedRecordRef.current = onSavedRecord;
  const loadedNoteIdRef = useRef<string | null>(initialRevision > 0 ? noteId : null);

  // When a note finishes loading or switches to a different noteId, install its source and blocks once
  useEffect(() => {
    if (loadedNoteIdRef.current !== noteId && initialRevision > 0) {
      loadedNoteIdRef.current = noteId;
      committedRevisionRef.current = initialRevision;
      const loaded: EditorIdentitySnapshot = {
        rawContent: initialContent,
        blocks: initialBlocks,
        sourceRevision: initialRevision,
      };
      draftRef.current = loaded;
      savedSnapshotRef.current = loaded;
      setCommitted((prev) =>
        prev.sourceRevision === initialRevision && areBlocksEqual(prev.blocks, initialBlocks)
          ? prev
          : { blocks: initialBlocks, sourceRevision: initialRevision },
      );
    }
  }, [noteId, initialContent, initialBlocks, initialRevision]);

  const accept = useCallback((saved: EditorIdentitySnapshot) => {
    committedRevisionRef.current = saved.sourceRevision;
    savedSnapshotRef.current = saved;
    const draft = draftRef.current;
    const sameDraft = draft.rawContent === saved.rawContent && areBlocksEqual(draft.blocks, saved.blocks);
    setCommitted((prev) => {
      const nextBlocks = sameDraft ? saved.blocks : prev.blocks;
      if (prev.sourceRevision === saved.sourceRevision && areBlocksEqual(prev.blocks, nextBlocks)) {
        return prev;
      }
      return { blocks: nextBlocks, sourceRevision: saved.sourceRevision };
    });
    onSavedRecordRef.current?.(saved);
  }, []);

  const save = useCallback(async (snapshot: EditorIdentitySnapshot) => {
    if (isNoteDeleting(noteId)) {
      return draftRef.current;
    }
    const currentMetadata = metadataRef.current;
    const effectiveMetadata = { ...currentMetadata, ...derivedTitle(snapshot.rawContent, currentMetadata) };
    const savePromise = notePersistence.saveNote({
      noteId,
      rawContent: snapshot.rawContent,
      blocks: snapshot.blocks,
      expectedSourceRevision: committedRevisionRef.current,
      metadata: effectiveMetadata,
      noteType,
    });
    pendingNoteSaves.set(noteId, savePromise);
    const updated = await savePromise.finally(() => {
      if (pendingNoteSaves.get(noteId) === savePromise) {
        pendingNoteSaves.delete(noteId);
      }
    });
    // This exact snapshot is durable now — drop the staged pagehide copy of it.
    const staged = readStagedNoteSaves()[noteId];
    if (staged && staged.rawContent === snapshot.rawContent) clearStagedNoteSave(noteId);
    const snapshotSaved: EditorIdentitySnapshot = {
      rawContent: updated.rawContent,
      blocks: updated.blocks ?? {},
      sourceRevision: updated.sourceRevision ?? committedRevisionRef.current,
    };
    accept(snapshotSaved);
    setActionError(null);
    return snapshotSaved;
  }, [noteId, noteType, accept]);
  const saves = useEditorSave<EditorIdentitySnapshot>({
    onSave: async snapshot => { await save(snapshot); },
    getSnapshotKey: snapshot => JSON.stringify([snapshot.rawContent, Object.values(snapshot.blocks).map(b => [b.id, b.from, b.to, b.kind, b.dialect, b.sport])]),
    onError: err => setActionError(`Save failed. ${err instanceof Error ? err.message : String(err)} Your draft is kept. Retry saving.`),
  });

  const flushIfDirty = useCallback(async (): Promise<boolean> => {
    if (!saves.hasDirtyDraft()) return false;
    await saves.flush();
    return true;
  }, [saves.hasDirtyDraft, saves.flush]);

  useIsomorphicLayoutEffect(() => {
    if (!noteId) return;
    return registerActiveDraft(noteId, flushIfDirty);
  }, [noteId, flushIfDirty]);

  const stageDirtyDraft = useCallback((draft: EditorIdentitySnapshot) => {
    if (isNoteDeleting(noteId)) return;
    const title = derivedTitle(draft.rawContent, metadataRef.current);
    stageNoteSave({
      noteId,
      rawContent: draft.rawContent,
      blocks: draft.blocks,
      expectedSourceRevision: committedRevisionRef.current,
      ...(title ? { metadata: title } : {}),
      noteType,
      stagedAt: Date.now(),
    });
  }, [noteId, noteType]);

  // Hard unload race: the async IndexedDB save dies with the document, so the
  // dirty draft is parked in localStorage synchronously and replayed on the
  // next page load (waitForPendingNoteSave / IndexedDBContentProvider reads).
  useEffect(() => {
    const onUnload = () => {
      const draft = draftRef.current;
      const saved = savedSnapshotRef.current;
      if (!draft) return;
      if (saved && saved.rawContent === draft.rawContent && areBlocksEqual(saved.blocks, draft.blocks)) return;
      stageDirtyDraft(draft);
    };
    window.addEventListener('pagehide', onUnload);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('pagehide', onUnload);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [stageDirtyDraft]);

  const onIdentityChange = useCallback((snapshot: EditorIdentitySnapshot) => {
    const changed = draftRef.current.rawContent !== snapshot.rawContent || !areBlocksEqual(draftRef.current.blocks, snapshot.blocks);
    draftRef.current = snapshot;
    if (changed) {
      setRestoredContent(null);
      saves.onChange(snapshot);
      stageDirtyDraft(snapshot);
    }
  }, [saves.onChange, stageDirtyDraft]);

  const onSourceMutate = useCallback((nextContent: string) => {
    setRestoredContent(null);
    const rev = Math.max(1, committedRevisionRef.current);
    const blocks = draftRef.current.rawContent === nextContent
      ? draftRef.current.blocks
      : reconcileNoteBlocks(nextContent, { sourceRevision: rev, blocks: draftRef.current.blocks, registeredWidgets: KNOWN_SECTION_WIDGETS });
    onIdentityChange({ rawContent: nextContent, blocks, sourceRevision: committedRevisionRef.current });
    onExternalChangeRef.current?.(nextContent);
  }, [onIdentityChange]);

  /** Applies an external/action-driven content mutation (e.g. "Add timer")
   *  through the controlled editor value and flushes persistence immediately. */
  const applyExternalContent = useCallback(async (nextContent: string): Promise<void> => {
    const rev = Math.max(1, committedRevisionRef.current);
    const blocks = draftRef.current.rawContent === nextContent
      ? draftRef.current.blocks
      : reconcileNoteBlocks(nextContent, { sourceRevision: rev, blocks: draftRef.current.blocks, registeredWidgets: KNOWN_SECTION_WIDGETS });
    onIdentityChange({ rawContent: nextContent, blocks, sourceRevision: committedRevisionRef.current });
    setRestoredContent(nextContent);
    onExternalChangeRef.current?.(nextContent);
    await saves.flush();
  }, [onIdentityChange, saves.flush]);

  const restoreRevision = useCallback(async (revision: Parameters<typeof revertBlock>[1]) => {
    await saves.flush();
    const current = draftRef.current;
    if (!current) throw new Error('The note draft is unavailable.');
    const restored = revertBlock({ ...current, sourceRevision: committedRevisionRef.current }, revision);
    const saved = await save(restored);
    draftRef.current = saved;
    setRestoredContent(restored.rawContent);
    onExternalChangeRef.current?.(restored.rawContent);
  }, [saves.flush, save]);

  const captureForRun = useCallback(async (block: Parameters<typeof captureRun>[1], runtimeId: string) => {
    setActionError(null);
    try {
      await saves.flush();
      const draft = draftRef.current;
      const captured = await captureRun(
        { noteId, rawContent: draft.rawContent, blocks: draft.blocks, expectedSourceRevision: committedRevisionRef.current, metadata: metadataRef.current, noteType },
        block,
        runtimeId,
        undefined,
        undefined,
        { deferPersist: true },
      );
      accept({ rawContent: captured.note.rawContent, blocks: captured.note.blocks, sourceRevision: captured.note.sourceRevision });
      return captured;
    } catch (err) {
      const msg = `Workout not started. ${err instanceof Error ? err.message : String(err)} Your draft is kept.`;
      setActionError(msg);
      throw err;
    }
  }, [saves.flush, noteId, noteType, accept]);

  const flush = useCallback(async (): Promise<void> => {
    await saves.flush();
  }, [saves.flush]);

  const renameTitle = useCallback(async (nextTitle: string): Promise<HistoryRecord> => {
    const cleanTitle = normalizeNoteTitle(nextTitle);
    if (!cleanTitle) {
      throw new Error('Title cannot be empty.');
    }
    if (isNoteDeleting(noteId)) {
      throw new Error('Cannot rename a note that is being deleted.');
    }
    await saves.flush();
    const prevContent = draftRef.current.rawContent;
    const prevTitle = metadataRef.current?.title;
    const targetContent = applyNoteRenameToContent(prevContent, cleanTitle, prevTitle);
    const rev = Math.max(1, committedRevisionRef.current);
    const nextBlocks = targetContent === prevContent
      ? draftRef.current.blocks
      : reconcileNoteBlocks(targetContent, {
          sourceRevision: rev,
          blocks: draftRef.current.blocks,
          registeredWidgets: KNOWN_SECTION_WIDGETS,
        });
    const nextMetadata = { ...metadataRef.current, title: cleanTitle };
    metadataRef.current = nextMetadata;
    const savePromise = notePersistence.saveNote({
      noteId,
      rawContent: targetContent,
      blocks: nextBlocks,
      expectedSourceRevision: committedRevisionRef.current,
      metadata: nextMetadata,
      noteType,
    });
    pendingNoteSaves.set(noteId, savePromise);
    const updated = await savePromise.finally(() => {
      if (pendingNoteSaves.get(noteId) === savePromise) {
        pendingNoteSaves.delete(noteId);
      }
    });
    const staged = readStagedNoteSaves()[noteId];
    if (staged && staged.rawContent === targetContent) clearStagedNoteSave(noteId);
    const snapshotSaved: EditorIdentitySnapshot = {
      rawContent: updated.rawContent,
      blocks: updated.blocks ?? {},
      sourceRevision: updated.sourceRevision ?? committedRevisionRef.current,
    };
    draftRef.current = snapshotSaved;
    accept(snapshotSaved);
    if (targetContent !== prevContent) {
      setRestoredContent(updated.rawContent);
      onExternalChangeRef.current?.(updated.rawContent);
    }
    setActionError(null);
    return updated;
  }, [noteId, noteType, saves.flush, accept]);

  const cancel = useCallback((): void => {
    saves.cancel();
    draftRef.current = savedSnapshotRef.current ?? draftRef.current;
    clearStagedNoteSave(noteId);
  }, [saves.cancel, noteId]);

  const stageCurrentDraft = useCallback((): void => {
    const draft = draftRef.current;
    const saved = savedSnapshotRef.current;
    if (!draft) return;
    if (saved && saved.rawContent === draft.rawContent && areBlocksEqual(saved.blocks, draft.blocks)) return;
    stageDirtyDraft(draft);
  }, [stageDirtyDraft]);

  return {
    content: restoredContent ?? draftRef.current.rawContent,
    committedBlocks: committed.blocks,
    committedRevision: committed.sourceRevision,
    committedSourceRevision: useCallback(() => committedRevisionRef.current, []),
    draftSnapshot: draftRef.current,
    saveError: actionError ?? (saves.error ? `Save failed. ${saves.error instanceof Error ? saves.error.message : String(saves.error)} Your draft is kept. Retry saving.` : null),
    flush,
    cancel,
    stageCurrentDraft,
    onLineChange: saves.onLineChange,
    onBlur: saves.onBlur,
    onIdentityChange,
    onSourceMutate,
    applyExternalContent,
    restoreRevision,
    captureForRun,
    renameTitle,
    accept,
  };
}
