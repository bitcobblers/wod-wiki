import type { Note } from '@bitcobblers/wod-wiki-core';
import { reconcileNotebookTitlesFromNotes } from '@/lib/notebookTitleStore';
import { notebookService } from '@/services/NotebookService';
import { storageService } from '@/services/storage';

const NOTEBOOK_REACTIVE_STORES = new Set(['notes', 'notebook_links']);

export interface AgentStoreReactivityDeps {
  getAllNotes: () => Promise<Note[]>;
  reconcileNotebookTitles: (notes: readonly Note[]) => void;
  notifyNotebooks: () => void;
}

const DEFAULT_DEPS: AgentStoreReactivityDeps = {
  getAllNotes: () => storageService.getNotesByIdPrefix('notebook/'),
  reconcileNotebookTitles: reconcileNotebookTitlesFromNotes,
  notifyNotebooks: () => notebookService.notify(),
};

/**
 * Reconcile reactive playground notebook/title stores after an agent-side
 * WebMCP mutation touches note or notebook-link storage (WW-250).
 */
export async function handleAgentStoresMutated(
  stores: readonly string[],
  deps: AgentStoreReactivityDeps = DEFAULT_DEPS,
): Promise<void> {
  if (!stores.some((store) => NOTEBOOK_REACTIVE_STORES.has(store))) return;
  try {
    const notes = await deps.getAllNotes();
    deps.reconcileNotebookTitles(notes);
  } catch {
    // Always notify notebook subscribers so open galleries refresh even if title hydration fails
  }
  deps.notifyNotebooks();
}
