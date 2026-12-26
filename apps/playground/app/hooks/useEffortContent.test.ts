/**
 * Regression coverage for clone-on-save of a bundled effort (dogfood
 * finding 5): editing bundled Thruster (MET 8 → 9) and saving must clone —
 * a fresh user-owned identity, its own note at revision 1, the bundled
 * source and projection untouched — and a follow-up save must bump the
 * clone's revision, never spawn another clone.
 *
 * The deployed behavior computes the stale-source guard from the bundled
 * note while the commit writes the brand-new `effort/thruster-custom`
 * note, so the whole transaction aborts ("Note effort/thruster-custom
 * changed since it was loaded") and no custom copy exists.
 */

import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { useEffortContent, type UseEffortContentResult } from './useEffortContent';
import { useScopedPropertyLayers } from './usePropertyNote';
import { EffortRegistryProvider, useEffortRegistry } from '../contexts/EffortRegistryContext';
import { saveScopedPropertyOverride } from '@bitcobblers/wod-wiki-engine';
import { WodOverlayHost, resetToastDedupeForTests } from '@bitcobblers/wod-wiki-ui/primitives';
import { dismissToast } from '@/hooks/use-toast';
import { setStorageForTesting, resetStorageForTesting, storageService } from '@/services/storage';
import { InMemoryStorage } from '@/services/storage/InMemoryStorage';

const THRUSTER_DOC = [
  '---',
  'id: effort-bundled-thruster',
  'slug: thruster',
  'label: Thruster',
  'aliases: []',
  'baseAttributes:',
  '  met: 8',
  'registrySource: bundled',
  '---',
  '',
  '# Thruster',
].join('\n');

beforeEach(() => {
  setStorageForTesting(new InMemoryStorage());
});

afterEach(() => {
  dismissToast();
  resetToastDedupeForTests();
  cleanup();
  resetStorageForTesting();
});

/** Seed the bundled Thruster exactly as the seed sync leaves it: a
 *  read-only projection row plus its owning note at revision 1. */
async function seedBundledThruster(): Promise<void> {
  await storageService.saveEffort({
    id: 'effort-bundled-thruster',
    slug: 'thruster',
    label: 'Thruster',
    aliases: [],
    baseAttributes: { met: 8 },
    registrySource: 'bundled',
    ownerNoteId: 'effort/thruster',
    sourceId: 'efforts',
    sourcePath: 'effort/thruster',
  });
  await storageService.saveNoteSource({
    noteId: 'effort/thruster',
    rawContent: THRUSTER_DOC,
    expectedSourceRevision: 0,
    metadata: { title: 'Thruster', sourceId: 'efforts' },
    createdAt: Date.now(),
  });
}

function EffortProbe(props: { slug: string | undefined; expose: (result: UseEffortContentResult) => void }) {
  props.expose(useEffortContent(props.slug));
  return null;
}

describe('useEffortContent — read-only bundled efforts require explicit duplicate instead of silent clone', () => {
  it('does not silently clone on save(), and creates a user-owned clone via duplicateAsNew() while leaving bundled untouched', async () => {
    await seedBundledThruster();

    let latest: UseEffortContentResult | undefined;
    const probe = (slug: string) =>
      createElement(
        EffortRegistryProvider,
        null,
        createElement(EffortProbe, { slug, expose: (result: UseEffortContentResult) => { latest = result; } }),
      );
    const view = render(probe('thruster'));
    await waitFor(() => expect(latest!.effort?.slug).toBe('thruster'), { timeout: 5000 });
    await waitFor(() => expect(latest!.document).toContain('met: 8'), { timeout: 5000 });
    expect(latest!.isEditable).toBe(false);

    // Direct save on a read-only bundled definition never silently clones to `thruster-custom`.
    const edited = latest!.document.replace('met: 8', 'met: 9');
    await act(async () => { await latest!.save(edited); });
    expect(await storageService.getNote('effort/thruster-custom')).toBeUndefined();
    const untouchedBundled = await storageService.getNote('effort/thruster');
    expect(untouchedBundled!.rawContent).toContain('met: 8');

    // Explicit duplication creates a user-owned clone at a fresh revision.
    await act(async () => {
      await latest!.duplicateAsNew('thruster-custom', 'Thruster (Custom)');
    });
    const cloneNote = await storageService.getNote('effort/thruster-custom');
    expect(cloneNote).toBeDefined();
    expect(cloneNote!.sourceRevision).toBe(1);
    expect(cloneNote!.rawContent).toContain('slug: thruster-custom');
    expect(cloneNote!.rawContent).toContain('registrySource: user');
    expect(cloneNote!.rawContent).not.toContain('effort-bundled-thruster');

    // The clone projection is user-owned, derived from Thruster, and owns
    // the clone note.
    const clone = await storageService.getEffort('thruster-custom');
    expect(clone).toBeDefined();
    expect(clone!.registrySource).toBe('user');
    expect(clone!.id).not.toBe('effort-bundled-thruster');
    expect(clone!.derivation?.parentSlug).toBe('thruster');
    expect(clone!.ownerNoteId).toBe('effort/thruster-custom');

    // Bundled source and projection are read-only seed state: unchanged.
    const bundledNote = await storageService.getNote('effort/thruster');
    expect(bundledNote!.rawContent).toContain('met: 8');
    expect(bundledNote!.rawContent).toContain('registrySource: bundled');
    expect(bundledNote!.sourceRevision).toBe(1);
    const bundled = await storageService.getEffort('thruster');
    expect(bundled!.registrySource).toBe('bundled');
    expect(bundled!.baseAttributes.met).toBe(8);

    // A follow-up edit on the clone route updates it in place at its own revision —
    // it must not clone again.
    await act(async () => {
      view.rerender(probe('thruster-custom'));
    });
    await waitFor(() => expect(latest!.effort?.slug).toBe('thruster-custom'), { timeout: 5000 });
    await act(async () => { await latest!.save(cloneNote!.rawContent.replace('met: 8', 'met: 10')); });
    const updated = await storageService.getNote('effort/thruster-custom');
    expect(updated!.sourceRevision).toBe(2);
    expect(updated!.rawContent).toContain('met: 10');
    expect(await storageService.getNote('effort/thruster-custom-custom')).toBeUndefined();
    expect(await storageService.getEffort('thruster-custom-custom')).toBeUndefined();
  });
});

describe('useEffortContent — an effort written after hydration resolves without a reload (WW-035)', () => {
  const QA_DOC = [
    '---',
    'id: effort-user-qa-turkish-get-up',
    'slug: qa-turkish-get-up',
    'label: QA Turkish Get Up',
    'aliases: []',
    'baseAttributes:',
    '  met: 5',
    'registrySource: user',
    '---',
    '',
    '# QA Turkish Get Up',
  ].join('\n');

  it('one-shot refreshes the stale registry when the slug misses after hydration', async () => {
    let latest: UseEffortContentResult | undefined;
    const probe = (slug?: string) =>
      createElement(
        EffortRegistryProvider,
        null,
        createElement(EffortProbe, { slug, expose: (result: UseEffortContentResult) => { latest = result; } }),
      );

    // Hydrate the registry BEFORE the definition exists — the page opens on
    // a bare /effort route while the create dialog is still writing.
    const view = render(probe(undefined));
    await waitFor(() => expect(latest!.effort).toBeNull(), { timeout: 5000 });

    // The dialog write lands in storage only — commitReferenceNote does not
    // refresh this page's already-hydrated in-memory registry.
    await storageService.saveEffort({
      id: 'effort-user-qa-turkish-get-up',
      slug: 'qa-turkish-get-up',
      label: 'QA Turkish Get Up',
      aliases: [],
      baseAttributes: { met: 5 },
      registrySource: 'user',
      ownerNoteId: 'effort/qa-turkish-get-up',
    });
    await storageService.saveNoteSource({
      noteId: 'effort/qa-turkish-get-up',
      rawContent: QA_DOC,
      expectedSourceRevision: 0,
      metadata: { title: 'QA Turkish Get Up', sourceId: 'efforts' },
      createdAt: Date.now(),
    });

    // The athlete lands on /effort/qa-turkish-get-up — the slug arrives after
    // hydration, against the stale registry.
    await act(async () => {
      view.rerender(probe('qa-turkish-get-up'));
    });

    // No reload: the hook re-hydrates once from storage and resolves.
    await waitFor(() => expect(latest!.effort?.slug).toBe('qa-turkish-get-up'), { timeout: 5000 });
    expect(latest!.notFound).toBe(false);
    expect(latest!.isEditable).toBe(true);
    expect(latest!.document).toContain('met: 5');
  });

  it('updates registrySource from bundled to user immediately when a custom override is saved and refreshed', async () => {
    await seedBundledThruster();
    let latest: UseEffortContentResult | undefined;
    let refreshRegistry: (() => Promise<void>) | undefined;
    function Probe() {
      const reg = useEffortRegistry();
      refreshRegistry = reg.refresh;
      latest = useEffortContent('thruster');
      return null;
    }

    render(createElement(EffortRegistryProvider, null, createElement(Probe)));
    await waitFor(() => expect(latest?.effort?.registrySource).toBe('bundled'), { timeout: 5000 });

    await act(async () => {
      await saveScopedPropertyOverride(storageService.storage, {
        targetNotebookId: 'notebook/custom',
        kind: 'effort',
        slug: 'thruster',
        rawContent: THRUSTER_DOC.replace('met: 8', 'met: 9'),
        title: 'Thruster',
      });
      await refreshRegistry!();
    });

    await waitFor(() => expect(latest?.effort?.registrySource).toBe('user'), { timeout: 5000 });
    expect(latest?.isEditable).toBe(true);
    expect(latest?.document).toContain('met: 9');
  });

  it('WW-186: hydrates frontmatter-only catalog notes with a trailing editable body line and persists override-owned edits back to override storage', async () => {
    const frontmatterOnlyDoc = [
      '---',
      'id: effort-custom-qa-fm-only',
      'slug: qa-fm-only',
      'label: QA Frontmatter Only',
      'baseAttributes:',
      '  met: 6',
      '---',
    ].join('\n');

    await act(async () => {
      await saveScopedPropertyOverride(storageService.storage, {
        targetNotebookId: 'notebook/custom',
        kind: 'effort',
        slug: 'qa-fm-only',
        rawContent: frontmatterOnlyDoc,
        title: 'QA Frontmatter Only',
      });
    });

    let latest: UseEffortContentResult | undefined;
    render(
      createElement(
        EffortRegistryProvider,
        null,
        createElement(EffortProbe, { slug: 'qa-fm-only', expose: (result: UseEffortContentResult) => { latest = result; } }),
      ),
    );

    await waitFor(() => expect(latest?.effort?.slug).toBe('qa-fm-only'), { timeout: 5000 });
    expect(latest?.document.endsWith('\n\n')).toBe(true);

    const updatedDoc = `${latest!.document}Custom coaching cues ZZ9MARKER\n`;
    await act(async () => {
      await latest!.save(updatedDoc);
    });

    const persistedNote = await storageService.getNote('override/custom/effort/qa-fm-only');
    expect(persistedNote?.rawContent).toContain('Custom coaching cues ZZ9MARKER');
  });

  it('WW-270: dismisses an active Save failed toast when the effort slug changes or the hook unmounts', async () => {
    const userDoc = [
      '---',
      'id: effort-user-qa-toast',
      'slug: qa-toast',
      'label: QA Toast',
      'aliases: []',
      'baseAttributes:',
      '  met: 6',
      'registrySource: user',
      '---',
      '',
      'Initial body.',
    ].join('\n');

    await storageService.saveEffort({
      id: 'effort-user-qa-toast',
      slug: 'qa-toast',
      label: 'QA Toast',
      aliases: [],
      baseAttributes: { met: 6 },
      registrySource: 'user',
      ownerNoteId: 'effort/qa-toast',
      sourceId: 'user',
      sourcePath: 'effort/qa-toast',
    });
    await storageService.saveNoteSource({
      noteId: 'effort/qa-toast',
      rawContent: userDoc,
      expectedSourceRevision: 0,
      metadata: { title: 'QA Toast', sourceId: 'user' },
      createdAt: Date.now(),
    });

    let latest: UseEffortContentResult | undefined;
    const { rerender, queryByRole, queryByText } = render(
      createElement(
        EffortRegistryProvider,
        null,
        createElement(WodOverlayHost),
        createElement(EffortProbe, { slug: 'qa-toast', expose: (r: UseEffortContentResult) => { latest = r; } }),
      ),
    );

    await waitFor(() => expect(latest?.effort?.slug).toBe('qa-toast'), { timeout: 5000 });

    // Strip `id` so commitReferenceNote throws and triggers a destructive Save failed toast.
    const invalidDoc = userDoc.replace('id: effort-user-qa-toast\n', '');
    await act(async () => {
      await expect(latest!.save(invalidDoc)).rejects.toThrow(/Missing required field: id/i);
    });

    await waitFor(() => {
      expect(queryByRole('alert')?.textContent).toContain('Save failed');
    });

    // Navigating to a different slug (or clearing slug) must dismiss the prior Save failed toast.
    rerender(
      createElement(
        EffortRegistryProvider,
        null,
        createElement(WodOverlayHost),
        createElement(EffortProbe, { slug: 'other-effort', expose: (r: UseEffortContentResult) => { latest = r; } }),
      ),
    );

    await waitFor(() => {
      expect(queryByText(/Save failed/i)).toBeNull();
      expect(document.querySelector('[data-ui-sdk-announcer="assertive"]')?.textContent?.trim() ?? '').toBe('');
      expect(document.querySelector('[data-slot="toast-list"]')?.children.length ?? 0).toBe(0);
    });
  });

  it('WW-276: useScopedPropertyLayers with fallbackReadOnly=false never synthesizes a readOnly notebook/defaults layer for a user-owned effort', async () => {
    let latest: ReturnType<typeof useScopedPropertyLayers> | undefined;
    function LayersProbe() {
      latest = useScopedPropertyLayers({
        kind: 'effort',
        slug: 'qa-empty-body',
        fallbackRawContent: '---\nid: effort-user-qa-empty-body\nslug: qa-empty-body\nlabel: QA Empty Body\n---\n\n',
        fallbackReadOnly: false,
      });
      return null;
    }

    render(createElement(LayersProbe));

    await waitFor(() => expect(latest?.layers.length).toBeGreaterThan(0), { timeout: 5000 });
    expect(latest?.isReadOnly).toBe(false);
    expect(latest?.activeLayer?.readOnly).toBe(false);
  });
});

