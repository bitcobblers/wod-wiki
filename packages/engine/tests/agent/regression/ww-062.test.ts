import { describe, expect, it } from 'vitest';
import { createClient } from '@libsql/client';
import { SqlStorage, libsqlDatabase } from '@bitcobblers/wod-wiki-storage/sql';
import { countNotesByNotebook, getNotebookCapabilities, isNotebookLanding } from '@bitcobblers/wod-wiki-core';
import {
  MemoryFeedTree,
  buildQueryServiceStoresFromStorage,
  deleteUserNotebook,
  extractNotebookLandingBody,
  setNotebookPublic,
  updateNotebookMetadata,
} from '../../../src';
import {
  wodNotebookDeleteTool,
  wodNotebookListTool,
  wodNotebookSaveTool,
  type AgentDomainContext,
} from '../../../src/agent';

describe('WW-062 / WW-037 / WW-101 / WW-176 — Notebook capabilities, listing counts, editable journal, and atomic deletion', () => {
  it('returns /notebook/:slug rather than /notebooks/:slug for every notebook', async () => {
    const storage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
    const ctx: AgentDomainContext = {
      storage,
      baseUrl: 'https://wod.wiki',
      feedTree: new MemoryFeedTree(),
    };

    await wodNotebookSaveTool.execute({ action: 'create', name: 'Regression Probe 2099' }, ctx);
    const list = await wodNotebookListTool.execute({}, ctx);
    const entry = list.notebooks.find((nb) => nb.slug === 'regression-probe-2099');

    expect(entry).toBeDefined();
    expect(entry!.url).not.toContain('/notebooks/');
    expect(entry!.url).toMatch(/\/notebook\/regression-probe-2099$/);
  });

  it('enforces shared notebook capability policy, deduplicates member counts, and deletes user notebooks atomically', async () => {
    expect(getNotebookCapabilities({ slug: 'journal', origin: 'default' })).toMatchObject({
      isBuiltIn: true,
      canEdit: true,
      canDelete: false,
      canTogglePublic: true,
    });
    expect(getNotebookCapabilities({ slug: 'playground', origin: 'default' })).toMatchObject({
      isBuiltIn: true,
      canEdit: false,
      canDelete: false,
      canTogglePublic: true,
    });
    expect(getNotebookCapabilities({ slug: 'custom', origin: 'default' })).toMatchObject({
      isBuiltIn: true,
      canEdit: false,
      canDelete: false,
      canTogglePublic: true,
    });
    expect(getNotebookCapabilities({ slug: 'guides', feedId: 'local' })).toMatchObject({
      isBuiltIn: true,
      isSystem: true,
      canEdit: false,
      canDelete: false,
      canTogglePublic: false,
    });
    expect(getNotebookCapabilities({ slug: 'open-prep', feedId: 'local' })).toMatchObject({
      isBuiltIn: false,
      isSystem: false,
      canEdit: true,
      canDelete: true,
      canTogglePublic: true,
    });

    const storage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
    const ctx: AgentDomainContext = { storage, feedTree: new MemoryFeedTree() };
    await wodNotebookSaveTool.execute({ action: 'create', name: 'Atomic Shelf' }, ctx);
    await storage.transaction(['notes', 'notebook_links'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put({
        id: 'member-1',
        title: 'Member Workout',
        rawContent: '# Member Workout\n',
        tags: [],
        createdAt: 1000,
        sourceRevision: 1,
        blocks: {},
        notebookId: 'notebook/atomic-shelf',
        notebookIds: ['notebook/journal', 'notebook/atomic-shelf'],
      });
      await tx.readwrite('notebook_links').put({
        id: 'notebook/atomic-shelf:note:member-1',
        notebookId: 'notebook/atomic-shelf',
        targetKind: 'note',
        targetId: 'member-1',
        noteId: 'member-1',
        createdAt: 1000,
      });
    });

    const allNotes = await storage.readonly('notes').getAll();
    const allLinks = await storage.readonly('notebook_links').getAll();
    expect(isNotebookLanding(allNotes.find((n) => n.id === 'notebook/atomic-shelf')!)).toBe(true);
    const counts = countNotesByNotebook(allNotes, allLinks);
    expect(counts.get('notebook/atomic-shelf')).toBe(1);

    await expect(deleteUserNotebook(storage, 'notebook/journal')).rejects.toThrow(/always present/);

    const del = await wodNotebookDeleteTool.execute(
      { notebookId: 'notebook/atomic-shelf', confirmId: 'atomic-shelf' },
      ctx,
    );
    expect(del).toMatchObject({ deleted: true, notebookId: 'notebook/atomic-shelf', slug: 'atomic-shelf' });
    expect(await storage.readonly('notes').get('notebook/atomic-shelf')).toBeUndefined();
    expect(await storage.readonly('notebook_links').getAllFromIndex('by-notebook', 'notebook/atomic-shelf')).toEqual([]);
    const memberAfter = await storage.readonly('notes').get('member-1');
    expect(memberAfter?.notebookId).toBeUndefined();
    expect(memberAfter?.notebookIds).toEqual(['notebook/journal']);
  });

  it('WW-176: allows editing built-in journal metadata & README while preserving public flag, origin=default, and delete rejection', async () => {
    const storage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
    const ctx: AgentDomainContext = {
      storage,
      baseUrl: 'https://wod.wiki',
      feedTree: new MemoryFeedTree(),
    };

    // Upserting journal from unpersisted state via updateNotebookMetadata
    const first = await updateNotebookMetadata(storage, 'notebook/journal', {
      name: 'Training Log',
      description: 'Daily sessions and PRs',
      icon: '🔥',
      readme: '## Goals\nStay consistent.',
    });
    expect(first).toMatchObject({
      notebookId: 'notebook/journal',
      slug: 'journal',
      name: 'Training Log',
      description: 'Daily sessions and PRs',
      icon: '🔥',
      origin: 'default',
    });

    const storedAfterFirst = await storage.readonly('notes').get('notebook/journal');
    expect(storedAfterFirst?.id).toBe('notebook/journal');
    expect(storedAfterFirst?.notebookId).toBe('notebook/journal');
    expect(storedAfterFirst?.seedOrigin).toBe('user');
    expect(storedAfterFirst?.title).toBe('Training Log');
    expect(extractNotebookLandingBody(storedAfterFirst!.rawContent)).toBe('## Goals\nStay consistent.');

    // Toggle public, then update metadata via wod_notebook_save — public flag, createdAt, and README must survive
    await setNotebookPublic(storage, 'notebook/journal', true);
    const createdAtBefore = (await storage.readonly('notes').get('notebook/journal'))!.createdAt;

    const saveRes = await wodNotebookSaveTool.execute(
      {
        action: 'update',
        notebookId: 'notebook/journal',
        name: 'Season Log',
        description: '',
        icon: '📓',
      },
      ctx,
    );
    expect(saveRes).toMatchObject({
      action: 'update',
      notebookId: 'notebook/journal',
      slug: 'journal',
      name: 'Season Log',
    });

    const storedAfterSave = await storage.readonly('notes').get('notebook/journal');
    expect(storedAfterSave?.public).toBe(true);
    expect(storedAfterSave?.createdAt).toBe(createdAtBefore);
    expect(extractNotebookLandingBody(storedAfterSave!.rawContent)).toBe('## Goals\nStay consistent.');

    // wod_notebook_list reflects edited journal name, cleared description, chosen icon, and origin: 'default'
    const listed = await wodNotebookListTool.execute({}, ctx);
    const journalEntry = listed.notebooks.find((nb) => nb.slug === 'journal');
    expect(journalEntry).toMatchObject({
      notebookId: 'notebook/journal',
      slug: 'journal',
      name: 'Season Log',
      description: '',
      icon: '📓',
      origin: 'default',
      public: true,
    });

    // QueryServiceStores catalog reflects edited journal title
    const stores = buildQueryServiceStoresFromStorage(storage);
    const catalogRows = await stores.feedCatalogStore!.getAllNotebooks();
    expect(catalogRows.find((r) => r.slug === 'journal')?.label).toBe('Season Log');

    // Bare lowercase 'journal' title heals back to 'Journal'
    const healed = await updateNotebookMetadata(storage, 'journal', { name: 'journal' });
    expect(healed.name).toBe('Journal');
    expect((await storage.readonly('notes').get('notebook/journal'))?.title).toBe('Journal');

    // Non-editable built-in notebooks still reject update
    for (const slug of ['playground', 'custom', 'defaults', 'guides']) {
      await expect(updateNotebookMetadata(storage, slug, { name: 'Hacked' })).rejects.toThrow();
      await expect(
        wodNotebookSaveTool.execute({ action: 'update', notebookId: `notebook/${slug}`, name: 'Hacked' }, ctx),
      ).rejects.toThrow();
    }

    // Built-in journal still strictly rejects delete via both engine and WebMCP tool
    await expect(deleteUserNotebook(storage, 'notebook/journal')).rejects.toThrow(/always present/);
    await expect(
      wodNotebookDeleteTool.execute({ notebookId: 'notebook/journal', confirmId: 'journal' }, ctx),
    ).rejects.toThrow(/always present|cannot be deleted/i);
  });
});
