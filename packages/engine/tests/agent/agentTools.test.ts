import { describe, expect, it } from 'vitest';
import { createClient } from '@libsql/client';
import { SqlStorage, libsqlDatabase } from '@bitcobblers/wod-wiki-storage/sql';
import { buildTestNote } from '@bitcobblers/wod-wiki-core/testing';
import { bundledEfforts } from '@bitcobblers/wod-wiki-lang';
import {
  MemoryFeedTree,
  buildQueryServiceStoresFromStorage,
  deleteScopedPropertyOverride,
  saveScopedPropertyOverride,
} from '../../src';
import {
  AgentConfirmationRequiredError,
  DOMAIN_AGENT_TOOLS,
  DOMAIN_AGENT_TOOLS_BY_NAME,
  exportAgentCapabilitiesManifest,
  readAgentResource,
  renderAgentPrompt,
  wodCatalogDeleteTool,
  wodCatalogLookupTool,
  wodCatalogUpsertTool,
  wodExportBundleTool,
  wodFeedManageTool,
  wodJournalAddTool,
  wodJournalDayTool,
  wodNoteCloneTool,
  wodNoteDeleteTool,
  wodNoteGetTool,
  wodNoteListTool,
  wodNoteUpsertTool,
  wodNotebookDeleteTool,
  wodNotebookListTool,
  wodNotebookSaveTool,
  wodParseScriptTool,
  wodQueryWqlTool,
  wodResetStorageTool,
  wodScheduleAddTool,
  wodScheduleBatchTool,
  wodScheduleListTool,
  wodScheduleRemoveTool,
  wodScheduleUpdateTool,
  wodSessionAttributeTool,
  wodSessionDeleteTool,
  wodSessionGetTool,
  wodSessionListTool,
  wodSessionRunHeadlessTool,
  wodValidateWqlTool,
  type AgentDomainContext,
} from '../../src/agent';

async function createTestAgentContext(
  overrides: Partial<AgentDomainContext> = {},
): Promise<{ ctx: AgentDomainContext; close: () => Promise<void> }> {
  const client = createClient({ url: ':memory:' });
  const storage = new SqlStorage(libsqlDatabase(client));
  const feedTree = new MemoryFeedTree();
  return {
    ctx: {
      storage,
      baseUrl: 'https://wod.wiki',
      feedTree,
      onMutated: async () => {
        await storage.refreshDomain?.();
      },
      ...overrides,
    },
    close: async () => {
      await storage.close();
      client.close();
    },
  };
}

describe('@bitcobblers/wod-wiki-engine/agent — 30 portable domain tools', () => {
  it('registers all 30 tools with valid Draft 2020-12 JSON Schemas', () => {
    expect(DOMAIN_AGENT_TOOLS).toHaveLength(30);
    expect(DOMAIN_AGENT_TOOLS_BY_NAME.size).toBe(30);

    const manifest = exportAgentCapabilitiesManifest();
    expect(manifest.domainTools).toHaveLength(30);
    for (const entry of manifest.domainTools) {
      expect(entry.name).toMatch(/^wod_/);
      expect(entry.inputSchema['type']).toBe('object');
      expect(entry.cliEquivalent.length).toBeGreaterThan(3);
    }
    expect(manifest.resources.length).toBeGreaterThanOrEqual(6);
    expect(manifest.prompts).toHaveLength(3);
  });

  it('parses Whiteboard Script in dry-run mode and optionally saves', async () => {
    const { ctx, close } = await createTestAgentContext();
    try {
      const dryRun = await wodParseScriptTool.execute(
        {
          source: '(21-15-9)\n  Thrusters @95lb\n  Pull-ups\n  Max Plank ?s',
          save: false,
        },
        ctx,
      );
      expect(dryRun.valid).toBe(true);
      expect(dryRun.blockCount).toBe(1);
      expect(dryRun.savedNote).toBeUndefined();
      expect((await ctx.storage.readonly('notes').getAll()).length).toBe(0);

      const saved = await wodParseScriptTool.execute(
        {
          source: '(21-15-9)\n  Thrusters @95lb\n  Pull-ups',
          title: 'Fran Check',
          save: true,
        },
        ctx,
      );
      expect(saved.savedNote?.title).toBe('Fran Check');
      expect(saved.savedNote?.created).toBe(true);
    } finally {
      await close();
    }
  });

  it('enforces optimistic concurrency on wod_note_upsert and round-trips notes & WQL', async () => {
    const { ctx, close } = await createTestAgentContext();
    try {
      const created = await wodNoteUpsertTool.execute(
        {
          title: 'Cindy',
          content: '---\ndomain: metcon\n---\n\n# Cindy\n\n```wod\n20:00 AMRAP\n  5 Pull-ups\n  10 Push-ups\n  15 Air Squats\n```\n',
        },
        ctx,
      );
      expect(created.created).toBe(true);
      expect(created.sourceRevision).toBe(1);

      await expect(
        wodNoteUpsertTool.execute(
          {
            noteId: created.noteId,
            content: '# Cindy Updated\n\n```wod\n10:00 AMRAP\n  5 Pull-ups\n```\n',
            expectedSourceRevision: 99,
          },
          ctx,
        ),
      ).rejects.toThrow(/CONFLICT/);

      const updated = await wodNoteUpsertTool.execute(
        {
          noteId: created.noteId,
          content: '# Cindy Express\n\n```wod\n10:00 AMRAP\n  5 Pull-ups\n  10 Push-ups\n```\n',
          expectedSourceRevision: 1,
        },
        ctx,
      );
      expect(updated.sourceRevision).toBe(2);

      const listed = await wodNoteListTool.execute({ search: 'Cindy' }, ctx);
      expect(listed.notes.some((i) => i.id === created.noteId)).toBe(true);

      const fetched = await wodNoteGetTool.execute({ noteId: created.noteId }, ctx);
      expect(fetched.title).toBe('Cindy Express');

      const validated = await wodValidateWqlTool.execute({ query: ':note{text:"Cindy"}' }, ctx);
      expect(validated.valid).toBe(true);

      const wqlRes = await wodQueryWqlTool.execute({ query: ':note{text:"Cindy"}' }, ctx);
      expect(wqlRes.kind).toBe('find-result');
      expect((wqlRes as { totalCount: number }).totalCount).toBe(1);
    } finally {
      await close();
    }
  });

  it('auto-clones read-only Seed Notes when running headless sessions and supports collectibles', async () => {
    const { ctx, close } = await createTestAgentContext();
    try {
      const seedBuilt = buildTestNote({
        id: 'benchmarks/fran',
        title: 'Seed Fran',
        seedOrigin: 'seed',
        feedOrigin: 'feed',
        feedSourceId: 'wodwiki',
        seedChunkId: 'notebook.benchmarks',
        sourcePath: 'markdown/notebooks/benchmarks/fran.md',
        rawContent: '# Seed Fran\n\n```time\n3 Rounds\n  5 Thrusters @?lb\n  5 Pull-ups\n```\n',
      });
      await ctx.storage.transaction(['notes', 'block_revisions', 'block_index'], 'readwrite', async (tx) => {
        await tx.readwrite('notes').put(seedBuilt.note);
        await tx.readwrite('block_revisions').putMany(seedBuilt.revisions);
        await tx.readwrite('block_index').putMany(seedBuilt.blockIndex);
      });

      // Direct edit of read-only seed note must fail
      await expect(
        wodNoteUpsertTool.execute(
          {
            noteId: 'benchmarks/fran',
            content: '# Tampered\n',
          },
          ctx,
        ),
      ).rejects.toThrow(/read-only/i);

      // Explicit clone works
      const cloned = await wodNoteCloneTool.execute({ sourceNoteId: 'benchmarks/fran' }, ctx);
      expect(cloned.noteId).not.toBe('benchmarks/fran');

      // Running headless session directly on read-only seed note pins one archival copy under canonical ID
      const runRes = await wodSessionRunHeadlessTool.execute(
        {
          noteId: 'benchmarks/fran',
          journalDate: '2026-11-11',
          collectibles: { lb: 95 },
        },
        ctx,
      );
      expect(runRes.clonedFromReadOnly).toBe(false);
      expect(runRes.pinnedExternalWorkout).toBe(true);
      expect(runRes.noteId).toBe('benchmarks/fran');
      expect(runRes.sessionId).toBeTruthy();

      const pinnedNote = await ctx.storage.readonly('notes').get('benchmarks/fran');
      expect(pinnedNote?.retention).toBe('session-pinned');

      const sessions = await wodSessionListTool.execute({ limit: 10 }, ctx);
      expect(sessions.totalCount).toBe(1);

      const sessionDetail = await wodSessionGetTool.execute({ sessionId: runRes.sessionId }, ctx);
      expect(sessionDetail.session.id).toBe(runRes.sessionId);
      expect(sessionDetail.eventCount).toBeGreaterThan(0);

      // Journal day shows the session and the pinned workout note performed on that date
      const day = await wodJournalDayTool.execute({ date: '2026-11-11' }, ctx);
      expect(day.date).toBe('2026-11-11');
      expect(day.sessions.some((s) => s.id === runRes.sessionId)).toBe(true);
      expect(day.notes.some((n) => n.id === runRes.noteId)).toBe(true);
    } finally {
      await close();
    }
  });

  it('manages journal entries, notebooks, catalog properties, feeds, exports, and resources', async () => {
    const { ctx, close } = await createTestAgentContext();
    try {
      const added = await wodJournalAddTool.execute(
        {
          date: '2026-11-12',
          title: 'Morning Run',
          content: '20:00\n  400m Run',
          sport: 'cardio',
        },
        ctx,
      );
      expect(added.date).toBe('2026-11-12');

      const nbCreated = await wodNotebookSaveTool.execute(
        {
          action: 'create',
          name: 'Garage Prep',
          description: 'Strength cycle',
          public: true,
        },
        ctx,
      );
      expect(nbCreated.notebookId).toBe('notebook/garage-prep');

      await wodNotebookSaveTool.execute(
        {
          action: 'promote',
          notebookId: nbCreated.notebookId,
          noteId: added.noteId,
        },
        ctx,
      );

      const notebooks = await wodNotebookListTool.execute({ origin: 'user' }, ctx);
      expect(notebooks.notebooks.some((n) => n.id === 'notebook/garage-prep')).toBe(true);

      const catSaved = await wodCatalogUpsertTool.execute(
        {
          kind: 'effort',
          slug: 'sandbag-clean',
          label: 'Sandbag Clean',
          met: 7.5,
        },
        ctx,
      );
      expect(catSaved.slug).toBe('sandbag-clean');

      const catLookup = await wodCatalogLookupTool.execute(
        {
          kind: 'effort',
          query: 'sandbag',
        },
        ctx,
      );
      expect(catLookup.items.some((e) => 'slug' in e && e.slug === 'sandbag-clean')).toBe(true);

      const feedStatus = await wodFeedManageTool.execute({ action: 'status' }, ctx);
      expect(feedStatus.action).toBe('status');

      const exported = await wodExportBundleTool.execute({ noteIds: [added.noteId] }, ctx);
      expect(exported.fileCount).toBeGreaterThanOrEqual(1);

      const noteResource = await readAgentResource(`wod://note/${added.noteId}`, ctx);
      expect(JSON.parse(noteResource.text).noteId ?? JSON.parse(noteResource.text).id).toBe(added.noteId);

      const schemaResource = await readAgentResource('wod://schema/wql', ctx);
      expect(JSON.parse(schemaResource.text).aggregators).toContain('sum');

      const prompt = renderAgentPrompt('encode-workout', { workoutText: '3 rounds of 10 burpees' });
      expect(prompt.messages[0]?.content.text).toContain('wod_parse_script');
    } finally {
      await close();
    }
  });

  it('gates all Tier 2 destructive tools behind AgentConfirmationRequiredError', async () => {
    const { ctx, close } = await createTestAgentContext();
    try {
      const note = await wodNoteUpsertTool.execute(
        {
          title: 'Delete Target',
          content: '# Delete Target\n\n```wod\n5:00\n```\n',
        },
        ctx,
      );
      const run = await wodSessionRunHeadlessTool.execute({ noteId: note.noteId }, ctx);
      const nb = await wodNotebookSaveTool.execute({ action: 'create', name: 'Temp NB' }, ctx);

      await expect(wodNoteDeleteTool.execute({ noteId: note.noteId }, ctx)).rejects.toBeInstanceOf(
        AgentConfirmationRequiredError,
      );
      await expect(wodSessionDeleteTool.execute({ sessionId: run.sessionId }, ctx)).rejects.toBeInstanceOf(
        AgentConfirmationRequiredError,
      );
      await expect(wodNotebookDeleteTool.execute({ notebookId: nb.notebookId }, ctx)).rejects.toBeInstanceOf(
        AgentConfirmationRequiredError,
      );
      await expect(wodResetStorageTool.execute({}, ctx)).rejects.toBeInstanceOf(
        AgentConfirmationRequiredError,
      );

      // Passing explicit confirmation token succeeds
      const delSession = await wodSessionDeleteTool.execute(
        { sessionId: run.sessionId, confirmId: run.sessionId },
        ctx,
      );
      expect(delSession.deleted).toBe(true);

      const delNb = await wodNotebookDeleteTool.execute(
        { notebookId: nb.notebookId, confirmId: nb.notebookId },
        ctx,
      );
      expect(delNb.deleted).toBe(true);

      const delNote = await wodNoteDeleteTool.execute(
        { noteId: note.noteId, confirmId: note.noteId },
        ctx,
      );
      expect(delNote.deleted).toBe(true);

      const wiped = await wodResetStorageTool.execute({ confirmToken: 'WIPE_STORAGE' }, ctx);
      expect(wiped.wiped).toBe(true);
    } finally {
      await close();
    }
  });

  it('supports M:N ScheduleItem CRUD, Session attribution, and orphaned Note filtering', async () => {
    const { ctx, close } = await createTestAgentContext();
    try {
      const nb = await wodNotebookSaveTool.execute({ action: 'create', name: 'Conditioning' }, ctx);
      const filed = await wodNoteUpsertTool.execute(
        {
          title: 'DT',
          notebookId: nb.notebookId,
          content: '# DT\n\n```time\n5 Rounds\n  12 Deadlifts @155lb\n```\n',
        },
        ctx,
      );
      const orphan = await wodNoteUpsertTool.execute(
        {
          title: 'Quick Sprint',
          content: '# Quick Sprint\n\n```time\n5x200m Run\n```\n',
        },
        ctx,
      );

      // Orphaned notes only returns unfiled Notes outside any Notebook
      const orphans = await wodNoteListTool.execute({ orphanedOnly: true }, ctx);
      expect(orphans.notes.map((n) => n.id)).toContain(orphan.noteId);
      expect(orphans.notes.map((n) => n.id)).not.toContain(filed.noteId);

      // Link-first batch & single scheduling without cloning the filed Note
      const batch = await wodScheduleBatchTool.execute(
        {
          items: [
            { noteId: filed.noteId, date: '2026-11-23', slot: 'AM', position: 0 },
            { noteId: filed.noteId, date: '2026-11-27', slot: 'PM', position: 0 },
          ],
        },
        ctx,
      );
      expect(batch.scheduledCount).toBe(2);

      const single = await wodScheduleAddTool.execute(
        { noteId: orphan.noteId, date: '2026-11-24', slot: 'Warmup' },
        ctx,
      );
      expect(single.item.noteId).toBe(orphan.noteId);

      const range = await wodScheduleListTool.execute(
        { from: '2026-11-23', to: '2026-11-27' },
        ctx,
      );
      expect(range.totalCount).toBe(3);

      // Execute a headless session linked to the first scheduled slot, then re-attribute it
      const run = await wodSessionRunHeadlessTool.execute(
        {
          noteId: filed.noteId,
          journalDate: '2026-11-23',
          scheduleItemId: batch.items[0]!.id,
        },
        ctx,
      );
      expect(run.sessionId).toBeTruthy();

      const reattributed = await wodSessionAttributeTool.execute(
        {
          sessionId: run.sessionId,
          sessionDate: '2026-11-27',
          scheduleItemId: batch.items[1]!.id,
        },
        ctx,
      );
      expect(reattributed.session.scheduleItemId).toBe(batch.items[1]!.id);
      expect(reattributed.session.sessionDate).toBe('2026-11-27');

      const upd = await wodScheduleUpdateTool.execute(
        { scheduleItemId: single.item.id, status: 'skipped', notes: 'Rest day' },
        ctx,
      );
      expect(upd.item.status).toBe('skipped');

      const detail = await wodNoteGetTool.execute({ noteId: filed.noteId }, ctx);
      expect(detail.scheduleCount).toBe(2);

      const rm = await wodScheduleRemoveTool.execute({ scheduleItemId: single.item.id }, ctx);
      expect(rm.removed).toBe(true);
    } finally {
      await close();
    }
  });

  it('WW-195: wod_catalog_upsert merges top-level met, label, aliases, and discipline into markdown', async () => {
    const { ctx, close } = await createTestAgentContext();
    try {
      // 1. Body-only markdown with top-level met/label/aliases/discipline
      await wodCatalogUpsertTool.execute(
        {
          kind: 'effort',
          slug: 'sled-push',
          label: 'Sled Push',
          met: 10.5,
          discipline: 'strength',
          aliases: ['prowler push'],
          markdown: '# Sled Push\n\nDrive through the balls of the feet.\n',
        },
        ctx,
      );
      const bodyOnlyLookup = await wodCatalogLookupTool.execute({ kind: 'effort', slug: 'sled-push' }, ctx);
      expect(bodyOnlyLookup.items[0]).toMatchObject({
        slug: 'sled-push',
        label: 'Sled Push',
        met: 10.5,
        aliases: ['prowler push'],
      });
      expect(bodyOnlyLookup.items[0]?.markdown).toContain('Drive through the balls of the feet.');

      // 2. Partial frontmatter missing met/label + overriding existing metrics.met
      await wodCatalogUpsertTool.execute(
        {
          kind: 'effort',
          slug: 'sled-pull',
          label: 'Sled Pull',
          met: 9.2,
          markdown: '---\nslug: sled-pull\nmetrics.met: 4.0\n---\nBackward drag cues.\n',
        },
        ctx,
      );
      const partialLookup = await wodCatalogLookupTool.execute({ kind: 'effort', slug: 'sled-pull' }, ctx);
      expect(partialLookup.items[0]).toMatchObject({
        slug: 'sled-pull',
        label: 'Sled Pull',
        met: 9.2,
      });

      // 3. Misplaced top-level `met:` in markdown normalized to baseAttributes.met when no arg met passed
      await wodCatalogUpsertTool.execute(
        {
          kind: 'effort',
          slug: 'rope-climb',
          label: 'Rope Climb',
          markdown: '---\nslug: rope-climb\nlabel: Rope Climb\nmet: 8.5\n---\nLegless or J-hook.\n',
        },
        ctx,
      );
      const normalizedLookup = await wodCatalogLookupTool.execute({ kind: 'effort', slug: 'rope-climb' }, ctx);
      expect(normalizedLookup.items[0]).toMatchObject({
        slug: 'rope-climb',
        label: 'Rope Climb',
        met: 8.5,
      });

      // 4. Equipment body-only markdown auto-injects type: equipment, slug, label, aliases
      await wodCatalogUpsertTool.execute(
        {
          kind: 'equipment',
          slug: 'prowler',
          label: 'Prowler Sled',
          aliases: ['push sled'],
          markdown: 'Heavy turf push sled.\n',
        },
        ctx,
      );
      const eqLookup = await wodCatalogLookupTool.execute({ kind: 'equipment', slug: 'prowler' }, ctx);
      expect(eqLookup.items[0]).toMatchObject({
        slug: 'prowler',
        label: 'Prowler Sled',
        aliases: ['push sled'],
      });
      expect(eqLookup.items[0]?.markdown).toContain('Heavy turf push sled.');
    } finally {
      await close();
    }
  });

  it('WW-214: catalog lookup and query service effortStore report exact deduplicated counts across clones and overrides', async () => {
    const { ctx, close } = await createTestAgentContext();
    try {
      const baseCount = bundledEfforts.length;
      const target = bundledEfforts[0]!;

      // Same-slug override on bundled effort -> +0 count change
      await saveScopedPropertyOverride(ctx.storage, {
        targetNotebookId: 'notebook/custom',
        kind: 'effort',
        slug: target.slug,
        title: `${target.label} (Custom Override)`,
        rawContent: `---\nslug: ${target.slug}\nlabel: ${JSON.stringify(target.label)}\nbaseAttributes:\n  met: 11\n---\n`,
      });

      // Brand-new '-custom' clone -> +1 count change
      await saveScopedPropertyOverride(ctx.storage, {
        targetNotebookId: 'notebook/custom',
        kind: 'effort',
        slug: `${target.slug}-custom`,
        title: `${target.label} (Custom)`,
        rawContent: `---\nslug: ${target.slug}-custom\nlabel: ${JSON.stringify(`${target.label} (Custom)`)}\nbaseAttributes:\n  met: 12\n---\n`,
      });

      const lookup = await wodCatalogLookupTool.execute({ kind: 'effort', limit: 250 }, ctx);
      const stores = buildQueryServiceStoresFromStorage(ctx.storage, { coalesce: false });
      const storeEfforts = await stores.effortStore!.getAllEfforts();

      expect(lookup.totalCount).toBe(baseCount + 1);
      expect(storeEfforts).toHaveLength(baseCount + 1);
      expect(new Set(storeEfforts.map((e) => e.slug)).size).toBe(baseCount + 1);

      // WW-214: net-new notebook/custom effort is mirrored to the efforts store while
      // same-slug bundled overrides never overwrite bundled entries in efforts store.
      const persistedEfforts = await ctx.storage.readonly('efforts').getAll();
      expect(persistedEfforts.map((e) => e.slug)).toEqual([`${target.slug}-custom`]);
      expect(persistedEfforts[0]?.registrySource).toBe('user');
    } finally {
      await close();
    }
  });

  it('WW-214: wod_catalog_upsert into notebook/custom writes to efforts store and matches lookup/query counts', async () => {
    const { ctx, close } = await createTestAgentContext();
    try {
      await wodCatalogUpsertTool.execute(
        {
          kind: 'effort',
          slug: 'landmine-press',
          label: 'Landmine Press',
          met: 6.5,
          discipline: 'strength',
          targetNotebookId: 'notebook/custom',
        },
        ctx,
      );

      const stored = await ctx.storage.readonly('efforts').get('landmine-press');
      expect(stored).toBeDefined();
      expect(stored?.registrySource).toBe('user');
      expect(stored?.baseAttributes.met).toBe(6.5);

      const lookup = await wodCatalogLookupTool.execute({ kind: 'effort', slug: 'landmine-press' }, ctx);
      expect(lookup.totalCount).toBe(1);
      expect(lookup.items[0]?.scope).toBe('notebook/custom');

      const stores = buildQueryServiceStoresFromStorage(ctx.storage, { coalesce: false });
      const queryEfforts = await stores.effortStore!.getAllEfforts();
      expect(queryEfforts.filter((e) => e.slug === 'landmine-press')).toHaveLength(1);
      expect(queryEfforts).toHaveLength(bundledEfforts.length + 1);

      // WW-235: wod_catalog_upsert stores ownerNoteId on override/custom until the personal override
      // is removed, at which point deleteScopedPropertyOverride promotes canonical effort/<slug>.
      expect(stored?.ownerNoteId).toBe('override/custom/effort/landmine-press');
      await deleteScopedPropertyOverride(ctx.storage, {
        targetNotebookId: 'notebook/custom',
        kind: 'effort',
        slug: 'landmine-press',
      });
      const preservedEffort = await ctx.storage.readonly('efforts').get('landmine-press');
      expect(preservedEffort?.ownerNoteId).toBe('effort/landmine-press');
      const baseNote = await ctx.storage.readonly('notes').get('effort/landmine-press');
      expect(baseNote).toBeDefined();
    } finally {
      await close();
    }
  });

  it('WW-230: wod_catalog_delete enforces Tier 2 confirmation, removes scoped overrides, supports guarded custom base deletion, and rejects built-in base deletion', async () => {
    const mutatedTables: string[][] = [];
    const { ctx, close } = await createTestAgentContext({
      onMutated: async (tables) => {
        mutatedTables.push(tables);
      },
    });
    try {
      // Create a global override for a built-in effort ("back-squat")
      const builtInSlug = bundledEfforts[0]!.slug;
      await wodCatalogUpsertTool.execute(
        {
          kind: 'effort',
          slug: builtInSlug,
          label: 'Overridden Built-in',
          met: 9.5,
          targetNotebookId: 'notebook/custom',
        },
        ctx,
      );

      // Missing confirmId must throw AgentConfirmationRequiredError
      await expect(
        wodCatalogDeleteTool.execute({ kind: 'effort', slug: builtInSlug }, ctx),
      ).rejects.toThrow(AgentConfirmationRequiredError);

      // Attempting deleteBaseRecord on a built-in effort must fail with validation error
      await expect(
        wodCatalogDeleteTool.execute(
          {
            kind: 'effort',
            slug: builtInSlug,
            deleteBaseRecord: true,
            confirmId: builtInSlug,
          },
          ctx,
        ),
      ).rejects.toThrow(/built-in/i);

      mutatedTables.length = 0;

      // With confirmId, removes scoped override and emits onMutated
      const removedBuiltInOverride = await wodCatalogDeleteTool.execute(
        {
          kind: 'effort',
          slug: builtInSlug,
          confirmId: builtInSlug,
        },
        ctx,
      );
      expect(removedBuiltInOverride).toMatchObject({
        deleted: true,
        deletedBaseRecord: false,
        kind: 'effort',
        slug: builtInSlug,
        notebookId: 'notebook/custom',
      });
      expect(mutatedTables.length).toBe(1);
      expect(mutatedTables[0]).toContain('property_overrides');
      expect(mutatedTables[0]).toContain('efforts');

      // Custom user-created effort: default removes override and preserves canonical base record
      await wodCatalogUpsertTool.execute(
        {
          kind: 'effort',
          slug: 'zercher-carry',
          label: 'Zercher Carry',
          met: 7.0,
          targetNotebookId: 'notebook/custom',
        },
        ctx,
      );
      const removedCustomOverride = await wodCatalogDeleteTool.execute(
        {
          kind: 'effort',
          slug: 'zercher-carry',
          confirmId: 'effort:zercher-carry',
        },
        ctx,
      );
      expect(removedCustomOverride.deleted).toBe(true);
      expect(removedCustomOverride.deletedBaseRecord).toBe(false);
      expect(await ctx.storage.readonly('efforts').get('zercher-carry')).toBeDefined();

      // With deleteBaseRecord: true, deletes the user-created custom effort and its base note
      const deletedBase = await wodCatalogDeleteTool.execute(
        {
          kind: 'effort',
          slug: 'zercher-carry',
          deleteBaseRecord: true,
          confirmId: 'zercher-carry',
        },
        ctx,
      );
      expect(deletedBase.deletedBaseRecord).toBe(true);
      expect(await ctx.storage.readonly('efforts').get('zercher-carry')).toBeUndefined();
      expect(await ctx.storage.readonly('notes').get('effort/zercher-carry')).toBeUndefined();
    } finally {
      await close();
    }
  });
});

describe('normalizeMarkdownOrBareScript & extractHeadingTitleFromMarkdown (WW-270)', () => {
  it('passes valid and unclosed --- frontmatter drafts through without ```time wrapping while still wrapping bare workout scripts', async () => {
    const { normalizeMarkdownOrBareScript, extractHeadingTitleFromMarkdown } = await import('../../src/agent/helpers');

    const spacedCrlfDraft = [
      '\uFEFF',
      '  ---  ',
      'id: effort-user-sled-drive',
      'slug: sled-drive',
      'label: Sled Drive',
      'baseAttributes:',
      '  met: 7.5',
      '  ---  ',
      '',
      'Heavy sled push.',
    ].join('\r\n');

    const normalized = normalizeMarkdownOrBareScript(spacedCrlfDraft);
    expect(normalized).not.toContain('```time');
    expect(normalized).toContain('slug: sled-drive');

    const leadingNewlineDraft = '\n---\nid: effort-user-x\nslug: x\nlabel: X\n---\n';
    expect(normalizeMarkdownOrBareScript(leadingNewlineDraft)).not.toContain('```time');

    const crDraft = '---\rslug: cr\rlabel: CR\r---';
    expect(normalizeMarkdownOrBareScript(crDraft)).not.toContain('```time');

    const unclosedDraft = '\n  ---\nslug: missing-close\nlabel: Missing Close';
    const normalizedUnclosed = normalizeMarkdownOrBareScript(unclosedDraft);
    expect(normalizedUnclosed).not.toContain('```time');
    expect(normalizedUnclosed).toContain('slug: missing-close');

    // Bare workout script still gets fenced in ```time
    const bareScript = normalizeMarkdownOrBareScript('21-15-9\n  Thrusters @95lb\n  Pull-ups');
    expect(bareScript).toContain('```time\n');

    // Heading extraction strips BOM/spaced/CRLF frontmatter
    expect(
      extractHeadingTitleFromMarkdown('\uFEFF\n  ---  \r\nslug: sled\r\n  ---\r\n\r\n# Sled Drive\r\n'),
    ).toBe('Sled Drive');
  });
});
