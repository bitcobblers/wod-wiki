import { afterEach, describe, expect, it } from 'bun:test';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Note } from '@bitcobblers/wod-wiki-core';
import { listScopedPropertyOverrides } from '@bitcobblers/wod-wiki-engine';
import { SqlStorage, libsqlDatabase } from '@bitcobblers/wod-wiki-storage/sql';
import { createClient } from '@libsql/client';
import { PropertyOverrideSheet } from './PropertyOverrideSheet';

describe('PropertyOverrideSheet', () => {
  afterEach(() => {
    cleanup();
  });

  it('scopes an Effort override to either personal notebook/custom runtime or a shared user Notebook on the canonical slug', async () => {
    const storage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
    const sampleDoc = [
      '---',
      'slug: snatch',
      'label: Power Snatch Override',
      'aliases:',
      '  - snatches',
      'baseAttributes:',
      '  met: 8.8',
      '---',
      '# Power Snatch Override',
      '',
    ].join('\n');

    await storage.readwrite('notes').put({
      id: 'notebook/barbell-club',
      notebookId: 'notebook/barbell-club',
      title: 'Barbell Club',
      rawContent: '# Barbell Club\n',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
      seedOrigin: 'user',
    } satisfies Note);

    let chosenTarget: string | null = null;
    render(
      <PropertyOverrideSheet
        open={true}
        onOpenChange={() => {}}
        kind="effort"
        slug="snatch"
        label="Snatch"
        rawContent={sampleDoc}
        storageOverride={storage}
        onSaved={(target) => {
          chosenTarget = target;
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('override-target-notebook/barbell-club')).toBeDefined();
    });

    fireEvent.click(screen.getByTestId('override-target-notebook/barbell-club'));

    await waitFor(() => {
      expect(chosenTarget).toBe('notebook/barbell-club');
    });

    const overrides = await listScopedPropertyOverrides(storage, {
      notebookId: 'notebook/barbell-club',
      kind: 'effort',
      slug: 'snatch',
    });
    expect(overrides).toHaveLength(1);
    expect(overrides[0]!.slug).toBe('snatch');

    await storage.close();
  });

  it('toggles an active notebook/custom or shared Notebook override OFF and offers an explicit Remove button (WW-175)', async () => {
    const storage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
    const sampleDoc = [
      '---',
      'slug: rowing',
      'label: Rowing Override',
      'aliases:',
      '  - row',
      'baseAttributes:',
      '  met: 9.2',
      '---',
      '# Rowing Override',
      '',
    ].join('\n');

    await storage.readwrite('notes').put({
      id: 'notebook/barbell-club',
      notebookId: 'notebook/barbell-club',
      title: 'Barbell Club',
      rawContent: '# Barbell Club\n',
      sourceRevision: 1,
      blocks: {},
      createdAt: 1000,
      seedOrigin: 'user',
    } satisfies Note);

    const removedTargets: string[] = [];
    const { rerender } = render(
      <PropertyOverrideSheet
        open={true}
        onOpenChange={() => {}}
        kind="effort"
        slug="rowing"
        label="Rowing"
        rawContent={sampleDoc}
        storageOverride={storage}
        onRemoved={(target) => {
          removedTargets.push(target);
        }}
      />,
    );

    // 1. Activate personal notebook/custom override
    const customRow = await screen.findByTestId('override-target-notebook/custom');
    fireEvent.click(customRow);

    await waitFor(async () => {
      const overrides = await listScopedPropertyOverrides(storage, {
        notebookId: 'notebook/custom',
        kind: 'effort',
        slug: 'rowing',
      });
      expect(overrides).toHaveLength(1);
    });

    // Reopen sheet so it reloads active status
    rerender(
      <PropertyOverrideSheet
        open={false}
        onOpenChange={() => {}}
        kind="effort"
        slug="rowing"
        label="Rowing"
        rawContent={sampleDoc}
        storageOverride={storage}
        onRemoved={(target) => {
          removedTargets.push(target);
        }}
      />,
    );
    rerender(
      <PropertyOverrideSheet
        open={true}
        onOpenChange={() => {}}
        kind="effort"
        slug="rowing"
        label="Rowing"
        rawContent={sampleDoc}
        storageOverride={storage}
        onRemoved={(target) => {
          removedTargets.push(target);
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('override-target-notebook/custom').textContent).toContain('Update override');
      expect(screen.getByTestId('override-remove-notebook/custom')).toBeDefined();
    });

    // Clicking an already-active override updates it rather than deleting it!
    await act(async () => {
      fireEvent.click(screen.getByTestId('override-target-notebook/custom'));
    });
    await waitFor(() => {
      expect((screen.getByTestId('override-remove-notebook/custom') as HTMLButtonElement).disabled).toBe(false);
    });
    expect(removedTargets).toEqual([]);
    expect(
      await listScopedPropertyOverrides(storage, {
        notebookId: 'notebook/custom',
        kind: 'effort',
        slug: 'rowing',
      }),
    ).toHaveLength(1);

    // Clicking the explicit Remove button removes it cleanly
    await act(async () => {
      fireEvent.click(screen.getByTestId('override-remove-notebook/custom'));
    });

    await waitFor(() => {
      expect(removedTargets).toEqual(['notebook/custom']);
    });
    expect(
      await listScopedPropertyOverrides(storage, {
        notebookId: 'notebook/custom',
        kind: 'effort',
        slug: 'rowing',
      }),
    ).toHaveLength(0);

    // 2. Activate a shared Notebook override, then remove via explicit Remove button
    fireEvent.click(await screen.findByTestId('override-target-notebook/barbell-club'));
    await waitFor(async () => {
      expect(
        await listScopedPropertyOverrides(storage, {
          notebookId: 'notebook/barbell-club',
          kind: 'effort',
          slug: 'rowing',
        }),
      ).toHaveLength(1);
    });

    rerender(
      <PropertyOverrideSheet
        open={false}
        onOpenChange={() => {}}
        kind="effort"
        slug="rowing"
        label="Rowing"
        rawContent={sampleDoc}
        storageOverride={storage}
        onRemoved={(target) => {
          removedTargets.push(target);
        }}
      />,
    );
    rerender(
      <PropertyOverrideSheet
        open={true}
        onOpenChange={() => {}}
        kind="effort"
        slug="rowing"
        label="Rowing"
        rawContent={sampleDoc}
        storageOverride={storage}
        onRemoved={(target) => {
          removedTargets.push(target);
        }}
      />,
    );

    const removeSharedBtn = await screen.findByTestId('override-remove-notebook/barbell-club');
    fireEvent.click(removeSharedBtn);

    await waitFor(() => {
      expect(removedTargets).toEqual(['notebook/custom', 'notebook/barbell-club']);
    });
    expect(
      await listScopedPropertyOverrides(storage, {
        notebookId: 'notebook/barbell-club',
        kind: 'effort',
        slug: 'rowing',
      }),
    ).toHaveLength(0);

    await storage.close();
  });

  it('WW-189: labels scope Save override pills and surfaces inline validation instead of silently no-oping on empty form submit', async () => {
    const storage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
    const sampleDoc = ['---', 'slug: rower', 'label: Rower', '---', '# Rower', ''].join('\n');

    render(
      <PropertyOverrideSheet
        open={true}
        onOpenChange={() => {}}
        kind="equipment"
        slug="rower"
        label="Rower"
        rawContent={sampleDoc}
        storageOverride={storage}
      />,
    );

    const customBtn = await screen.findByTestId('override-target-notebook/custom');
    expect(customBtn.textContent).toContain('Save override');

    const submitBtn = screen.getByTestId('override-new-notebook-submit');
    expect(submitBtn.textContent).toContain('Create & Save');
    expect((submitBtn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.submit(submitBtn.closest('form')!);
    const alert = await screen.findByTestId('override-form-error');
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toContain('select a scope above');

    fireEvent.change(screen.getByTestId('override-new-notebook-input'), {
      target: { value: 'Travel Gym' },
    });
    expect(screen.queryByTestId('override-form-error')).toBeNull();

    await storage.close();
  });

  it('WW-235: removing personal override on a WebMCP-style custom effort removes the override without deleting the effort definition', async () => {
    const storage = new SqlStorage(libsqlDatabase(createClient({ url: ':memory:' })));
    const { saveScopedPropertyOverride } = await import('@bitcobblers/wod-wiki-engine');
    const customDoc = [
      '---',
      'slug: qa-probe-ww175b',
      'label: QA Probe WW175b',
      'baseAttributes:',
      '  met: 8.5',
      '---',
      '# QA Probe WW175b',
      '',
    ].join('\n');

    await saveScopedPropertyOverride(storage, {
      targetNotebookId: 'notebook/custom',
      kind: 'effort',
      slug: 'qa-probe-ww175b',
      rawContent: customDoc,
    });

    const removedTargets: string[] = [];
    render(
      <PropertyOverrideSheet
        open={true}
        onOpenChange={() => {}}
        kind="effort"
        slug="qa-probe-ww175b"
        label="QA Probe WW175b"
        rawContent={customDoc}
        storageOverride={storage}
        onRemoved={(target) => {
          removedTargets.push(target);
        }}
      />,
    );

    const removeBtn = await screen.findByTestId('override-remove-notebook/custom');
    fireEvent.click(removeBtn);

    await waitFor(() => {
      expect(removedTargets).toEqual(['notebook/custom']);
    });

    expect(
      await listScopedPropertyOverrides(storage, {
        notebookId: 'notebook/custom',
        kind: 'effort',
        slug: 'qa-probe-ww175b',
      }),
    ).toHaveLength(0);
    expect(await storage.readonly('efforts').get('qa-probe-ww175b')).toBeDefined();
    expect(await storage.readonly('notes').get('effort/qa-probe-ww175b')).toBeDefined();

    await storage.close();
  });
});
