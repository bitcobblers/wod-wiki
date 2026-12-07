import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveScopedPropertyOverride } from '@bitcobblers/wod-wiki-engine';
import { DOMAIN_AGENT_TOOLS_BY_NAME } from '@bitcobblers/wod-wiki-engine/agent';
import type { IEffort, IEquipment } from '@bitcobblers/wod-wiki-lang';
import { setStorageForTesting, resetStorageForTesting, storageService } from '@/services/storage';
import { InMemoryStorage } from '@/services/storage/InMemoryStorage';
import { createAppEffortRegistry, hydrateAppEffortRegistry } from '@/services/effortRegistry';
import { RegistryEffortStore } from '@/services/queryService';
import { commitReferenceNote } from '@/repositories/referenceNotes';
import { mergeCustomOverridesIntoList } from './mergeCustomOverrides';

function bundledEffort(slug: string, label: string, met = 7.0): IEffort {
  return {
    id: `effort-bundled-${slug}`,
    slug,
    label,
    aliases: [],
    baseAttributes: { met },
    registrySource: 'bundled',
    sourceId: 'core',
  };
}

function bundledEquipment(slug: string, label: string): IEquipment {
  return {
    id: `equipment-bundled-${slug}`,
    slug,
    label,
    aliases: [],
    registrySource: 'bundled',
    sourceId: 'core',
  };
}

describe('WW-214: mergeCustomOverridesIntoList & unified StorageService catalog counts', () => {
  beforeEach(() => {
    setStorageForTesting(new InMemoryStorage());
  });

  afterEach(() => {
    resetStorageForTesting();
  });

  it('replaces shadowed bundled entries with notebook/custom overrides without duplicating slugs', async () => {
    const base: IEffort[] = [
      bundledEffort('thruster', 'Thruster', 8),
      bundledEffort('burpee', 'Burpee', 9),
    ];

    await saveScopedPropertyOverride(storageService.storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'thruster',
      title: 'Thruster',
      rawContent: '---\nslug: thruster\nlabel: Thruster (Custom Override)\nbaseAttributes:\n  met: 11\n---\n',
    });

    const merged = await mergeCustomOverridesIntoList(storageService.storage, 'effort', base);
    expect(merged).toHaveLength(2);
    expect(merged.map((e) => e.slug).sort()).toEqual(['burpee', 'thruster']);
    const thruster = merged.find((e) => e.slug === 'thruster')!;
    expect(thruster.registrySource).toBe('user');
    expect(thruster.ownerNoteId).toBe('override/custom/effort/thruster');
    expect(thruster.baseAttributes.met).toBe(11);
  });

  it('adds net-new notebook/custom slugs (+1) while keeping bundled entries untouched', async () => {
    const base: IEffort[] = [
      bundledEffort('thruster', 'Thruster', 8),
      bundledEffort('burpee', 'Burpee', 9),
    ];

    await saveScopedPropertyOverride(storageService.storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'thruster-custom',
      title: 'Thruster (Custom)',
      rawContent: '---\nslug: thruster-custom\nlabel: Thruster (Custom)\nbaseAttributes:\n  met: 10\n---\n',
    });

    const merged = await mergeCustomOverridesIntoList(storageService.storage, 'effort', base);
    expect(merged).toHaveLength(3);
    expect(merged.map((e) => e.slug).sort()).toEqual(['burpee', 'thruster', 'thruster-custom']);
  });

  it('aligns StorageService.getAllEfforts/Equipment, CompositeEffortRegistry, and RegistryEffortStore counts', async () => {
    await storageService.saveEffort(bundledEffort('thruster', 'Thruster', 8));
    await storageService.saveEffort(bundledEffort('burpee', 'Burpee', 9));
    await storageService.saveEquipment(bundledEquipment('dumbbell', 'Dumbbell'));
    await storageService.saveEquipment(bundledEquipment('kettlebell', 'Kettlebell'));

    await saveScopedPropertyOverride(storageService.storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'thruster',
      title: 'Thruster',
      rawContent: '---\nslug: thruster\nlabel: Thruster\nbaseAttributes:\n  met: 12\n---\n',
    });
    await saveScopedPropertyOverride(storageService.storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'equipment',
      slug: 'dumbbell',
      title: 'Dumbbell',
      rawContent: '---\ntype: equipment\nslug: dumbbell\nlabel: Dumbbell (Custom)\n---\n',
    });

    const storageEfforts = await storageService.getAllEfforts();
    const registry = createAppEffortRegistry();
    await hydrateAppEffortRegistry(registry);
    const queryStoreEfforts = await new RegistryEffortStore().getAllEfforts();

    expect(storageEfforts).toHaveLength(2);
    expect(registry.list()).toHaveLength(2);
    expect(queryStoreEfforts).toHaveLength(2);
    expect(storageEfforts.find((e) => e.slug === 'thruster')?.baseAttributes.met).toBe(12);

    const storageEquipment = await storageService.getAllEquipment();
    expect(storageEquipment).toHaveLength(2);
    expect(storageEquipment.find((eq) => eq.slug === 'dumbbell')?.label).toBe('Dumbbell (Custom)');
  });

  it('unifies UI New Effort (commitReferenceNote) and wod_catalog_upsert in stored efforts and /efforts query counts', async () => {
    await storageService.saveEffort(bundledEffort('thruster', 'Thruster', 8));

    await commitReferenceNote({
      kind: 'effort',
      slug: 'ui-custom-carry',
      title: 'UI Custom Carry',
      expectedSourceRevision: 0,
      rawContent: [
        '---',
        'id: effort-user-ui-custom-carry',
        'slug: ui-custom-carry',
        'label: UI Custom Carry',
        'baseAttributes:',
        '  met: 7.0',
        'registrySource: user',
        '---',
        '# UI Custom Carry',
      ].join('\n'),
    });

    const wodCatalogUpsertTool = DOMAIN_AGENT_TOOLS_BY_NAME.get('wod_catalog_upsert')!;
    await wodCatalogUpsertTool.execute(
      {
        kind: 'effort',
        slug: 'agent-custom-press',
        label: 'Agent Custom Press',
        met: 6.5,
        targetNotebookId: 'notebook/custom',
      },
      {
        storage: storageService.storage,
      },
    );

    const storedEfforts = await storageService.getStoredEfforts();
    const allEfforts = await storageService.getAllEfforts();
    const registry = createAppEffortRegistry();
    await hydrateAppEffortRegistry(registry);
    const queryStoreEfforts = await new RegistryEffortStore().getAllEfforts();

    expect(storedEfforts.map((e) => e.slug).sort()).toEqual([
      'agent-custom-press',
      'thruster',
      'ui-custom-carry',
    ]);
    expect(allEfforts).toHaveLength(3);
    expect(registry.list()).toHaveLength(3);
    expect(queryStoreEfforts).toHaveLength(3);
  });
});
