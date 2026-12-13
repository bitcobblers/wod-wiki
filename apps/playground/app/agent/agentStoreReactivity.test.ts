import { describe, expect, it, vi } from 'vitest';
import type { Note } from '@bitcobblers/wod-wiki-core';
import { handleAgentStoresMutated } from './agentStoreReactivity';

describe('handleAgentStoresMutated (WW-250)', () => {
  const sampleNotes: Note[] = [
    {
      id: 'notebook/agent-lab',
      title: 'Agent Lab',
      rawContent: '# Agent Lab\n',
      blocks: {},
      createdAt: 1,
      sourceRevision: 1,
      type: 'note',
      notebookId: 'notebook/agent-lab',
    },
  ];

  it('reconciles notebook titles and notifies notebook subscribers when notes store mutates', async () => {
    const getAllNotes = vi.fn(async () => sampleNotes);
    const reconcileNotebookTitles = vi.fn();
    const notifyNotebooks = vi.fn();

    await handleAgentStoresMutated(['notes'], {
      getAllNotes,
      reconcileNotebookTitles,
      notifyNotebooks,
    });

    expect(getAllNotes).toHaveBeenCalledTimes(1);
    expect(reconcileNotebookTitles).toHaveBeenCalledWith(sampleNotes);
    expect(notifyNotebooks).toHaveBeenCalledTimes(1);
  });

  it('reconciles notebook titles and notifies notebook subscribers when notebook_links store mutates', async () => {
    const getAllNotes = vi.fn(async () => sampleNotes);
    const reconcileNotebookTitles = vi.fn();
    const notifyNotebooks = vi.fn();

    await handleAgentStoresMutated(['notebook_links'], {
      getAllNotes,
      reconcileNotebookTitles,
      notifyNotebooks,
    });

    expect(getAllNotes).toHaveBeenCalledTimes(1);
    expect(reconcileNotebookTitles).toHaveBeenCalledWith(sampleNotes);
    expect(notifyNotebooks).toHaveBeenCalledTimes(1);
  });

  it('does not touch notebook subscribers for unrelated store mutations', async () => {
    const getAllNotes = vi.fn(async () => sampleNotes);
    const reconcileNotebookTitles = vi.fn();
    const notifyNotebooks = vi.fn();

    await handleAgentStoresMutated(['sessions', 'efforts'], {
      getAllNotes,
      reconcileNotebookTitles,
      notifyNotebooks,
    });

    expect(getAllNotes).not.toHaveBeenCalled();
    expect(reconcileNotebookTitles).not.toHaveBeenCalled();
    expect(notifyNotebooks).not.toHaveBeenCalled();
  });

  it('still notifies notebook subscribers even if getAllNotes fails', async () => {
    const getAllNotes = vi.fn(async () => {
      throw new Error('storage unavailable');
    });
    const reconcileNotebookTitles = vi.fn();
    const notifyNotebooks = vi.fn();

    await handleAgentStoresMutated(['notes'], {
      getAllNotes,
      reconcileNotebookTitles,
      notifyNotebooks,
    });

    expect(reconcileNotebookTitles).not.toHaveBeenCalled();
    expect(notifyNotebooks).toHaveBeenCalledTimes(1);
  });
});
