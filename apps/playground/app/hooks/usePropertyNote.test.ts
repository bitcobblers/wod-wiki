import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { createElement, useState } from 'react';
import { parseQuery } from '@bitcobblers/wod-wiki-wql';
import { documentToEffort, effortToDocument, type IEffort } from '@bitcobblers/wod-wiki-lang';
import type { Tag, TagTypeRecord } from '@bitcobblers/wod-wiki-core';
import { getTagIndex } from '@/services/tags/tagCatalogue';
import { setStorageForTesting, resetStorageForTesting, storageService } from '@/services/storage';
import { InMemoryStorage } from '@/services/storage/InMemoryStorage';
import {
  buildTagCategoryNoteDocument,
  buildTagNoteDocument,
  usePropertyNote,
  useRegistryPropertyNote,
  type UsePropertyNoteResult,
  type UseRegistryPropertyNoteResult,
} from './usePropertyNote';

afterEach(() => {
  cleanup();
  resetStorageForTesting();
});

/** The first ```query fence of a synthesized Property Note — the widget a
 *  reader lands on when the note is opened. */
function firstQueryFence(document: string): string {
  const match = /```query\r?\n([\s\S]*?)```/.exec(document);
  if (!match) throw new Error('synthesized Property Note carries no ```query widget');
  return match[1].trim();
}

describe('buildTagNoteDocument', () => {
  it('preserves metrics and summaries contributed by a Tag Property Note', () => {
    const doc = buildTagNoteDocument({
      id: 'tag-tonnage',
      label: 'tonnage',
      createdAt: 0,
      contributions: [
        { kind: 'metric', type: 'resistance', value: 24, unit: 'kg' },
        { kind: 'metric', type: 'work', value: 'reps * resistance' },
        { kind: 'metric', type: 'summaries.totalWork', value: 'sum(work)' },
      ],
    });

    expect(doc).toContain('metrics.resistance: 24 kg');
    expect(doc).toContain('metrics.work: "reps * resistance"');
    expect(doc).toContain('summaries.totalWork: sum(work)');
  });

  it('synthesizes a default widget query the real WQL parser accepts', () => {
    // Dogfood finding 9: the synthesized tonnage Property Note embedded the
    // retired `find:note` head, so the fresh note opened on a query syntax
    // error. The contract is parser-level, not string-level: whatever head
    // the synthesizer emits must parse today.
    const doc = buildTagNoteDocument({
      id: 'tag-tonnage',
      label: 'tonnage',
      createdAt: 0,
      contributions: [
        { kind: 'metric', type: 'resistance', value: 24, unit: 'kg' },
        { kind: 'metric', type: 'work', value: 'reps * resistance' },
        { kind: 'metric', type: 'summaries.totalWork', value: 'sum(work)' },
      ],
    });

    const parsed = parseQuery(firstQueryFence(doc));
    expect(parsed.error ?? null).toBeNull();
  });

  it('synthesizes a default widget query for a Tag Category the parser accepts', () => {
    const doc = buildTagCategoryNoteDocument('domain', {
      id: 'type-domain',
      name: 'domain',
      label: 'Domain',
      createdAt: 0,
    });
    const parsed = parseQuery(firstQueryFence(doc));
    expect(parsed.error ?? null).toBeNull();
  });
});

describe('usePropertyNote — category note save/reload', () => {
  beforeEach(() => {
    setStorageForTesting(new InMemoryStorage());
  });

  function Probe(props: {
    category?: string;
    tagSlug?: string;
    tag?: Tag | null;
    tagType?: TagTypeRecord | null;
    expose: (result: UsePropertyNoteResult) => void;
  }) {
    props.expose(usePropertyNote(props.category, props.tagSlug, props.tag, props.tagType));
    return null;
  }

  it('persists an added frontmatter metric through save and reload', async () => {
    // Dogfood finding 4: on /t/domain the user adds `metrics.resistance:
    // 12kg` to the category note and hits Save Category Note; the metric
    // vanished while the (re-synthesized) prose persisted.
    await storageService.putTagType({ id: 'type-domain', name: 'domain', label: 'Domain', createdAt: 0 });
    await storageService.putTag({ id: 'tag-cf', label: 'crossfit', type: 'domain', createdAt: 0 });

    let latest: UsePropertyNoteResult | null = null;
    const expose = (result: UsePropertyNoteResult) => { latest = result; };

    render(createElement(Probe, { category: 'domain', expose }));
    await waitFor(() => expect(latest!.document).toContain('# Domain'), { timeout: 5000 });

    const edited = latest!.document.replace(
      '\n---\n\n# Domain',
      '\nmetrics.resistance: 12kg\n---\n\n# Domain',
    );
    expect(edited).toContain('metrics.resistance: 12kg');

    await act(async () => { await latest!.save(edited); });

    const stored = await storageService.getNote('t/domain');
    expect(stored).toBeDefined();
    expect(stored!.rawContent).toContain('metrics.resistance: 12kg');
    expect(stored!.rawContent).toContain('# Domain');

    // The save also refreshes the executable category projection.
    const tagType = await storageService.getTagType('domain');
    expect(tagType!.contributions).toContainEqual({ kind: 'metric', type: 'resistance', value: 12, unit: 'kg' });
    expect(getTagIndex().resolve('domain')?.contributions).toContainEqual({ kind: 'metric', type: 'resistance', value: 12, unit: 'kg' });
    expect(getTagIndex().resolve('crossfit')?.contributions).toContainEqual({ kind: 'tag', slug: 'domain' });

    // Reload the way navigating away and back does: a fresh hook mount must
    // read the committed source, not re-synthesize the document.
    cleanup();
    latest = null;
    render(createElement(Probe, { category: 'domain', expose }));
    await waitFor(() => expect(latest!.document).toContain('metrics.resistance: 12kg'), { timeout: 5000 });
    expect(latest!.document).toContain('# Domain');
    expect(latest!.sourceRevision).toBe(stored!.sourceRevision);
  });
});

describe('useRegistryPropertyNote — bundled auto-clone race safety', () => {
  beforeEach(() => {
    setStorageForTesting(new InMemoryStorage());
  });

  const bundledThruster: IEffort = {
    id: 'effort-bundled-thruster',
    slug: 'thruster',
    label: 'Thruster',
    aliases: ['thrusters'],
    equipment: ['barbell'],
    baseAttributes: { met: 8, discipline: 'strength' },
    registrySource: 'bundled',
  };

  it('keeps bundled items read-only on save without silent -custom auto-cloning and supports explicit duplicateAsNew', async () => {
    const catalog = new Map<string, IEffort>([['thruster', bundledThruster]]);
    let latest: UseRegistryPropertyNoteResult<IEffort> | null = null;

    function EffortProbe({ slug }: { slug: string }) {
      const [revision, setRevision] = useState(0);
      latest = useRegistryPropertyNote<IEffort>({
        kind: 'effort',
        slug,
        isReady: true,
        revision,
        resolveDirect: (s) => catalog.get(s),
        resolveByAlias: () => undefined,
        toDocument: effortToDocument,
        fromDocument: (raw, base) => {
          const { effort, errors } = documentToEffort(raw, base);
          return { item: effort, errors };
        },
        refresh: async () => {
          const savedCustom = await storageService.getEffort('thruster-custom');
          if (savedCustom) catalog.set('thruster-custom', savedCustom);
          setRevision((r) => r + 1);
        },
      });
      return null;
    }

    const { rerender } = render(createElement(EffortProbe, { slug: 'thruster' }));
    await waitFor(() => expect(latest?.item?.slug).toBe('thruster'));

    // Direct save on a bundled item must NOT silently auto-clone to `<slug>-custom`
    const firstEdit = latest!.document.replace('  met: 8', '  met: 9');
    await act(async () => {
      const res = await latest!.save(firstEdit);
      expect(res).toBeNull();
    });
    expect(latest!.item?.slug).toBe('thruster');
    expect(await storageService.getEffort('thruster-custom')).toBeUndefined();

    // Explicit `duplicateAsNew` creates a new editable user effort
    let duplicated: IEffort | null = null;
    await act(async () => {
      duplicated = await latest!.duplicateAsNew('thruster-custom', 'Thruster (Custom)');
    });
    expect(duplicated?.slug).toBe('thruster-custom');

    rerender(createElement(EffortProbe, { slug: 'thruster-custom' }));
    await waitFor(() => expect(latest!.item?.slug).toBe('thruster-custom'));
    expect(latest!.item?.registrySource).toBe('user');
    expect(latest!.document).toContain('slug: thruster-custom');

    const firstId = latest!.item!.id;
    const secondDraft = latest!.document.replace('  met: 8', '  met: 9.5');
    await act(async () => {
      await latest!.save(secondDraft);
    });

    expect(latest!.item?.id).toBe(firstId);
    const persisted = await storageService.getEffort('thruster-custom');
    expect(persisted?.id).toBe(firstId);
    const persistedNote = await storageService.getNote('effort/thruster-custom');
    expect(persistedNote?.rawContent).toContain('met: 9.5');
  });
});
