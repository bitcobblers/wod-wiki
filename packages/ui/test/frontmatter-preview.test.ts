import { afterEach, describe, expect, it, vi } from 'vitest';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  sectionField,
  frontmatterPreview,
  frontmatterSuggestions,
  frontmatterVisibility,
  frontmatterDebugMode,
  frontmatterReferenceIndex,
  referenceIndexReload,
  resolveFrontmatterBodyAnchor,
  setFrontmatterSource,
} from '../src/extensions';

const SAMPLE_NOTE = `---
tags:
  - domain-model
store: field_catalog
keyPath: id
db: wodwiki-db (v20)
---

# FieldCatalogEntry
Some note body here.
`;

function openDetails(container: HTMLElement): void {
  container.querySelector<HTMLButtonElement>('button[aria-label="Show property details"]')?.click();
}

describe('frontmatterPreview extension', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it('loads a compact summary and expands every property in detailed view', () => {
    const doc = `---
tags: [strength, intervals]
aliases: [Conditioning]
title: Engine Builder
metrics.effort: air-bike
---
# Body
`;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({ doc, extensions: [sectionField, frontmatterPreview] }),
    });

    try {
      const summary = container.querySelector('[data-frontmatter-summary]');
      expect(summary?.textContent).toContain('#strength');
      expect(summary?.textContent).toContain('#intervals');
      expect(summary?.textContent).toContain('Conditioning');
      expect(summary?.textContent).toContain('2 more properties');
      expect(summary?.textContent).toContain('1 custom metric');
      expect(container.querySelectorAll('[data-frontmatter-field]').length).toBe(0);
      expect(view.contentDOM.textContent).not.toContain('Engine Builder');

      const details = container.querySelector<HTMLButtonElement>('button[aria-label="Show property details"]');
      if (!details) throw new Error('Missing property details control');
      details.click();

      expect(container.querySelector('[data-frontmatter-summary]')).toBeNull();
      expect(container.querySelector<HTMLInputElement>('[data-frontmatter-row="title"] [data-frontmatter-field="value"]')?.value).toBe('Engine Builder');
      expect(container.querySelector<HTMLInputElement>('[data-frontmatter-row="metrics.effort"] [data-frontmatter-field="value"]')?.value).toBe('air-bike');
      expect(container.querySelector('button[aria-label="Show property summary"]')).not.toBeNull();
    } finally {
      view.destroy();
      container.remove();
    }
  });
  it('hides frontmatter without changing source and restores editable properties on opt-in', async () => {
    const visibility = new Compartment();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc: SAMPLE_NOTE,
        extensions: [sectionField, frontmatterPreview, visibility.of(frontmatterVisibility.of(false))],
      }),
    });
    try {
      expect(container.querySelector('.cm-frontmatter-preview')).toBeNull();
      expect(view.contentDOM.textContent).not.toContain('field_catalog');
      expect(view.contentDOM.textContent).toContain('FieldCatalogEntry');
      expect(view.state.doc.toString()).toBe(SAMPLE_NOTE);

      view.dispatch({ selection: { anchor: SAMPLE_NOTE.indexOf('store:') } });
      expect(view.contentDOM.textContent).not.toContain('field_catalog');
      view.dispatch({
        selection: { anchor: SAMPLE_NOTE.indexOf('# FieldCatalogEntry') },
        effects: visibility.reconfigure(frontmatterVisibility.of(true)),
      });
      openDetails(container);
      const input = Array.from(container.querySelectorAll('input')).find((item) => item.value === 'field_catalog');
      expect(input).toBeDefined();
      if (!input) throw new Error('Missing property value input');
      input.value = 'updated_catalog';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
      expect(view.state.doc.toString()).toContain('store: updated_catalog');

      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: '# Body only' },
        effects: visibility.reconfigure(frontmatterVisibility.of(false)),
      });
      expect(container.querySelector('[aria-label="Add property"]')).toBeNull();
      expect(container.querySelector('[aria-label="Add tag"]')).toBeNull();
      expect(view.contentDOM.textContent).toContain('Body only');
    } finally {
      view.destroy();
      container.remove();
    }
  });
  it('renders properties box with tag pills, list icons, and add property button', () => {
    const state = EditorState.create({
      doc: SAMPLE_NOTE,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    openDetails(container);
    const previewEl = container.querySelector('.cm-frontmatter-preview');
    expect(previewEl).not.toBeNull();

    // "Properties" header
    expect(previewEl?.textContent).toContain('Properties');

    // Tags pill
    expect(previewEl?.textContent).toContain('domain-model');

    // Scalar values
    const inputs = previewEl?.querySelectorAll('input');
    const inputValues = Array.from(inputs ?? []).map((i) => (i as HTMLInputElement).value);

    // Key inputs
    expect(inputValues).toContain('tags');
    expect(inputValues).toContain('store');
    expect(inputValues).toContain('keyPath');
    expect(inputValues).toContain('db');

    // Value inputs
    expect(inputValues).toContain('field_catalog');
    expect(inputValues).toContain('id');
    expect(inputValues).toContain('wodwiki-db (v20)');

    // Add property button
    expect(previewEl?.textContent).toContain('Add property');

    view.destroy();
    container.remove();
  });

  it('allows removing a tag via its pill remove button', () => {
    const state = EditorState.create({
      doc: SAMPLE_NOTE,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    openDetails(container);
    const removeTagBtn = container.querySelector('button[aria-label="Remove tag domain-model"]') as HTMLButtonElement;
    expect(removeTagBtn).not.toBeNull();

    removeTagBtn.click();

    expect(view.state.doc.toString()).not.toContain('domain-model');
    expect(view.state.doc.toString()).toContain('store: field_catalog');

    view.destroy();
    container.remove();
  });

  it('allows adding a new tag via tag input', () => {
    const state = EditorState.create({
      doc: SAMPLE_NOTE,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    openDetails(container);
    const tagInput = container.querySelector('input[placeholder*="Add tag"]') as HTMLInputElement;
    expect(tagInput).not.toBeNull();

    tagInput.value = 'architecture';
    tagInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(view.state.doc.toString()).toContain('architecture');
    expect(view.state.doc.toString()).toContain('domain-model');

    view.destroy();
    container.remove();
  });

  it('allows editing a property value input', async () => {
    const state = EditorState.create({
      doc: SAMPLE_NOTE,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    openDetails(container);
    const storeInput = Array.from(container.querySelectorAll('input')).find(
      (i) => (i as HTMLInputElement).value === 'field_catalog',
    ) as HTMLInputElement;
    expect(storeInput).not.toBeNull();

    storeInput.value = 'custom_catalog';
    storeInput.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();

    expect(view.state.doc.toString()).toContain('store: custom_catalog');

    view.destroy();
    container.remove();
  });

  it('allows adding a new property via Add property button', () => {
    const state = EditorState.create({
      doc: SAMPLE_NOTE,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    const addBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add property'),
    );
    expect(addBtn).toBeDefined();

    addBtn?.click();

    // Clicking Add property opens an unpersisted draft row without mutating the doc.
    expect(view.state.doc.toString()).toBe(SAMPLE_NOTE);
    const keyInput = container.querySelector<HTMLInputElement>(
      '[data-frontmatter-property-draft="true"] input[data-frontmatter-field="key"]',
    );
    expect(keyInput).not.toBeNull();
    keyInput!.value = 'coach';
    keyInput!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(view.state.doc.toString()).toContain('coach:');
    expect(view.state.doc.toString()).not.toContain('property:');

    view.destroy();
    container.remove();
  });
  it('allows adding a new property when collapsed after hiding details', () => {
    const state = EditorState.create({
      doc: SAMPLE_NOTE,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    openDetails(container);
    expect(container.querySelector('button[aria-label="Show property summary"]')).not.toBeNull();

    // Collapse by clicking Hide details
    container.querySelector<HTMLButtonElement>('button[aria-label="Show property summary"]')?.click();
    expect(container.querySelector('[data-frontmatter-summary]')).not.toBeNull();

    const addBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add property'),
    );
    addBtn?.click();

    expect(view.state.doc.toString()).toBe(SAMPLE_NOTE);
    expect(container.querySelector('[data-frontmatter-summary]')).toBeNull();
    const draftRow = container.querySelector('[data-frontmatter-property-draft="true"]');
    expect(draftRow).not.toBeNull();

    const keyInput = draftRow!.querySelector<HTMLInputElement>('input[data-frontmatter-field="key"]')!;
    keyInput.value = 'focus';
    keyInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    expect(view.state.doc.toString()).toContain('focus:');
    expect(container.querySelector('[data-frontmatter-row="focus"]')).not.toBeNull();

    view.destroy();
    container.remove();
  });
  it('allows adding a summary when collapsed', () => {
    const state = EditorState.create({
      doc: SAMPLE_NOTE,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    expect(container.querySelector('[data-frontmatter-summary]')).not.toBeNull();

    const addSummaryBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Add summary"]');
    expect(addSummaryBtn).not.toBeNull();
    addSummaryBtn?.click();

    const summaryKeyInput = container.querySelector<HTMLInputElement>('input[aria-label="Summary key"]');
    const summaryEqInput = container.querySelector<HTMLInputElement>('input[aria-label="Summary equation"]');
    expect(summaryKeyInput).not.toBeNull();
    expect(summaryEqInput).not.toBeNull();

    summaryKeyInput!.value = 'totalWork';
    summaryEqInput!.value = 'sum(work)';
    summaryEqInput!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(view.state.doc.toString()).toContain('summaries.totalWork: sum(work)');
    expect(container.querySelector('[data-frontmatter-row="summaries.totalWork"]')).not.toBeNull();

    view.destroy();
    container.remove();
  });
  it('allows creating a summary with blank equation initially', () => {
    const state = EditorState.create({
      doc: SAMPLE_NOTE,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    const addSummaryBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Add summary"]');
    addSummaryBtn?.click();

    const summaryKeyInput = container.querySelector<HTMLInputElement>('input[aria-label="Summary key"]');
    summaryKeyInput!.value = 'workRate';
    summaryKeyInput!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    const summaryEqInput = container.querySelector<HTMLInputElement>('input[aria-label="Summary equation"]');
    summaryEqInput!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    expect(view.state.doc.toString()).toContain('summaries.workRate: ""');

    view.destroy();
    container.remove();
  });

  it('nests summary into existing empty summaries block cleanly', () => {
    const doc = `---\ntitle: Session\nsummaries:\n---\n# Body\n`;
    const state = EditorState.create({
      doc,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    const addSummaryBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Add summary"]');
    addSummaryBtn?.click();

    const summaryKeyInput = container.querySelector<HTMLInputElement>('input[aria-label="Summary key"]');
    const summaryEqInput = container.querySelector<HTMLInputElement>('input[aria-label="Summary equation"]');
    summaryKeyInput!.value = 'tonnage';
    summaryEqInput!.value = 'sum(reps * load)';
    summaryEqInput!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    const updated = view.state.doc.toString();
    expect(updated).toContain('summaries:\n  tonnage: "sum(reps * load)"');
    expect(updated).not.toContain('summaries.tonnage');

    view.destroy();
    container.remove();
  });

  it('allows removing a property via row remove button', () => {
    const state = EditorState.create({
      doc: SAMPLE_NOTE,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    openDetails(container);
    const delKeyPathBtn = container.querySelector('button[aria-label="Remove property keyPath"]') as HTMLButtonElement;
    expect(delKeyPathBtn).not.toBeNull();

    delKeyPathBtn.click();

    expect(view.state.doc.toString()).not.toContain('keyPath:');
    expect(view.state.doc.toString()).toContain('store: field_catalog');

    view.destroy();
    container.remove();
  });

  it('renders read-only mode without editable inputs or action buttons', () => {
    const state = EditorState.create({
      doc: SAMPLE_NOTE,
      extensions: [sectionField, frontmatterPreview, EditorState.readOnly.of(true)],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    openDetails(container);
    const previewEl = container.querySelector('.cm-frontmatter-preview');
    expect(previewEl?.querySelectorAll('input').length).toBe(0);
    expect(previewEl?.querySelectorAll('button:not([aria-label="Show property summary"])').length).toBe(0);
    expect(previewEl?.textContent).toContain('domain-model');
    expect(previewEl?.textContent).toContain('field_catalog');

    view.destroy();
    container.remove();
  });

  it('renders +tag along with +property when no tags property is in frontmatter', () => {
    const NOTE_NO_TAGS = `---
title: My Workout
author: Coach
---
# Workout body
`;
    const state = EditorState.create({
      doc: NOTE_NO_TAGS,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    const addPropBtn = container.querySelector('button[aria-label="Add property"]');
    const addTagBtn = container.querySelector('button[aria-label="Add tag"]');

    expect(addPropBtn).not.toBeNull();
    expect(addTagBtn).not.toBeNull();

    view.destroy();
    container.remove();
  });

  it.each(['tags', 'tag', 'Category'])('Add tag focuses the existing %s input without changing metadata', (key) => {
    const state = EditorState.create({
      doc: `---\n${key}: [parkour]\n---\nBody`,
      extensions: [sectionField, frontmatterPreview],
    });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });
    const before = view.state.doc.toString();
    const addTagBtn = container.querySelector('button[aria-label="Add tag"]');
    if (!(addTagBtn instanceof HTMLButtonElement)) throw new Error('Missing Add tag action');
    addTagBtn.click();
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`Value for ${key}`);
    expect(view.state.doc.toString()).toBe(before);
    view.destroy();
    container.remove();
  });

  it('Add tag with missing tag property drafts a category input without touching the doc until a value commits', async () => {
    const NOTE_NO_TAGS = `---
title: My Workout
---
# Body
`;
    const state = EditorState.create({
      doc: NOTE_NO_TAGS,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    const addTagBtn = container.querySelector('button[aria-label="Add tag"]') as HTMLButtonElement;
    expect(addTagBtn).not.toBeNull();
    addTagBtn.click();

    // Clicking must not persist an empty category property.
    expect(view.state.doc.toString()).toBe(NOTE_NO_TAGS);

    const draftInput = container.querySelector('input[aria-label="Value for category"]') as HTMLInputElement;
    expect(draftInput).not.toBeNull();
    expect(document.activeElement).toBe(draftInput);

    // Blur without a value discards the draft.
    draftInput.blur();
    await Promise.resolve();
    expect(container.querySelector('[data-frontmatter-tag-draft]')).toBeNull();
    expect(view.state.doc.toString()).toBe(NOTE_NO_TAGS);

    // Escape discards too, even when the suggestion listbox handled the same event.
    addTagBtn.click();
    const draftInputEsc = container.querySelector('input[aria-label="Value for category"]') as HTMLInputElement;
    expect(draftInputEsc).not.toBeNull();
    draftInputEsc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(container.querySelector('[data-frontmatter-tag-draft]')).toBeNull();
    expect(view.state.doc.toString()).toBe(NOTE_NO_TAGS);

    // Committing a value writes it once, as a category (the app's
    // tagged-resource classification).
    addTagBtn.click();
    const draftInput2 = container.querySelector('input[aria-label="Value for category"]') as HTMLInputElement;
    draftInput2.value = 'parkour';
    draftInput2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    const after = view.state.doc.toString();
    expect(after).toMatch(/category:\n\s+- parkour/);
    expect(after).not.toContain('tags:');
    expect(after).not.toContain('category: []');
    expect(after).not.toContain('category: ""');

    view.destroy();
    container.remove();
  });

  it('shows catalog suggestions on focus and commits the chosen type via keyboard', async () => {
    vi.useFakeTimers();
    const state = EditorState.create({
      doc: `---\ntitle: Session\n---\n# Body\n`,
      extensions: [
        sectionField,
        frontmatterPreview,
        frontmatterSuggestions.of(async () => ({ types: ['equipment', 'movement'], tags: [] })),
      ],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    const addBtn = container.querySelector('button[aria-label="Add property"]') as HTMLButtonElement;
    addBtn.click();
    await vi.advanceTimersByTimeAsync(10);

    const keyInput = document.activeElement as HTMLInputElement;
    expect(keyInput.getAttribute('aria-label')).toBe('New property key');

    const list = document.getElementById(keyInput.getAttribute('aria-controls')!) as HTMLElement;
    expect(list.hidden).toBe(false);
    expect(list.children.length).toBeGreaterThan(0);
    expect(list.textContent).toContain('equipment');

    keyInput.value = 'eq';
    keyInput.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(10);
    expect(list.textContent).toContain('equipment');
    expect(list.textContent).not.toContain('movement');

    keyInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    keyInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    const doc = view.state.doc.toString();
    expect(doc).toContain('equipment');
    expect(doc).not.toContain('property:');

    view.destroy();
    container.remove();
  });

  it('Ctrl+Space reopens tag value suggestions scoped to the property type', async () => {
    vi.useFakeTimers();
    const state = EditorState.create({
      doc: `---\nworkout: hiit\n---\n# Body\n`,
      extensions: [
        sectionField,
        frontmatterPreview,
        frontmatterSuggestions.of(async () => ({
          types: ['workout'],
          tags: [
            { label: 'hiit', type: 'workout' },
            { label: 'tempo', type: 'workout' },
            { label: 'general' },
          ],
        })),
      ],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    openDetails(container);
    const valueInput = Array.from(container.querySelectorAll('input')).find(
      (i) => i.getAttribute('aria-label') === 'Value for workout',
    ) as HTMLInputElement;
    expect(valueInput).not.toBeNull();

    valueInput.focus();
    await vi.advanceTimersByTimeAsync(10);
    const list = document.getElementById(valueInput.getAttribute('aria-controls')!) as HTMLElement;
    expect(list.hidden).toBe(false);
    expect(list.textContent).toContain('tempo');
    expect(list.textContent).not.toContain('general');
    expect(list.textContent).not.toContain('hiit');

    valueInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(list.hidden).toBe(true);

    valueInput.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, bubbles: true }));
    await vi.advanceTimersByTimeAsync(10);
    expect(list.hidden).toBe(false);
    expect(list.textContent).toContain('tempo');

    view.destroy();
    container.remove();
  });

  it('replacing the doc while a property input is focused yields the exact replacement with no duplicate frontmatter', async () => {
    const state = EditorState.create({
      doc: `---\ntitle: Session\n---\n# Body\n`,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    openDetails(container);
    const valueInput = Array.from(container.querySelectorAll('input')).find(
      (i) => i.getAttribute('aria-label') === 'Value for title',
    ) as HTMLInputElement;
    expect(valueInput).not.toBeNull();
    valueInput.focus();
    valueInput.value = 'Stale draft';

    // Widget teardown while focused must not re-commit the stale input value
    // via a blur-triggered dispatch (reentrant EditorView.update crash/corruption).
    const replacement = `---\ntitle: Rewritten\n---\n# Fresh body\n`;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: replacement } });
    await Promise.resolve();

    const doc = view.state.doc.toString();
    expect(doc).toBe(replacement);
    expect((doc.match(/^---$/gm) ?? []).length).toBe(2);
    expect(doc).not.toContain('Stale draft');

    view.destroy();
    container.remove();
  });

  it('does not duplicate existing tags case-insensitively', () => {
    const state = EditorState.create({
      doc: `---\ntags:\n  - parkour\n---\n# Body\n`,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    openDetails(container);
    const tagInput = container.querySelector('input[aria-label="Value for tags"]') as HTMLInputElement;
    expect(tagInput).not.toBeNull();
    tagInput.value = 'PARKOUR';
    tagInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    const doc = view.state.doc.toString();
    expect((doc.match(/parkour/gi) ?? []).length).toBe(1);

    view.destroy();
    container.remove();
  });

  it('reveals raw YAML and focuses the opening delimiter via Edit YAML', () => {
    const state = EditorState.create({
      doc: SAMPLE_NOTE,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    expect(container.querySelector('.cm-frontmatter-preview')).not.toBeNull();

    const editBtn = container.querySelector('button[aria-label="Edit YAML"]') as HTMLButtonElement;
    expect(editBtn).not.toBeNull();
    editBtn.click();

    expect(view.state.selection.main.anchor).toBe(0);
    expect(container.querySelector('.cm-frontmatter-preview')).toBeNull();
    expect(container.textContent).toContain('tags:');

    view.dispatch({ selection: { anchor: view.state.doc.length } });
    expect(container.querySelector('.cm-frontmatter-preview')).not.toBeNull();

    view.destroy();
    container.remove();
  });

  it('WW-236: raw YAML mode exposes Done button plus Escape and Mod-Enter exit shortcuts even with no body lines', () => {
    const YAML_ONLY_DOC = [
      '---',
      'slug: qa-ww214-parity',
      'label: QA WW214 Parity',
      'baseAttributes:',
      '  met: 8.5',
      '---',
    ].join('\n');

    const state = EditorState.create({
      doc: YAML_ONLY_DOC,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    // 1. Open Edit YAML -> Done button appears and structured preview hides
    const editBtn = container.querySelector('button[aria-label="Edit YAML"]') as HTMLButtonElement;
    expect(editBtn).not.toBeNull();
    editBtn.click();

    expect(container.querySelector('.cm-frontmatter-preview')).toBeNull();
    const doneBtn = container.querySelector('button[data-testid="editor-property-close-yaml"]') as HTMLButtonElement;
    expect(doneBtn).not.toBeNull();
    expect(doneBtn.textContent).toBe('Done');

    // 2. Click Done -> returns cleanly to structured Properties UI without moving cursor into a non-existent body
    doneBtn.click();
    expect(container.querySelector('.cm-frontmatter-preview')).not.toBeNull();
    expect(container.querySelector('button[data-testid="editor-property-close-yaml"]')).toBeNull();

    // 3. Re-enter Edit YAML and press Escape -> returns to structured Properties UI
    (container.querySelector('button[aria-label="Edit YAML"]') as HTMLButtonElement).click();
    expect(container.querySelector('button[data-testid="editor-property-close-yaml"]')).not.toBeNull();
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(container.querySelector('.cm-frontmatter-preview')).not.toBeNull();

    // 4. Re-enter Edit YAML and press Ctrl+Enter -> returns to structured Properties UI
    (container.querySelector('button[aria-label="Edit YAML"]') as HTMLButtonElement).click();
    expect(container.querySelector('button[data-testid="editor-property-close-yaml"]')).not.toBeNull();
    view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }),
    );
    expect(container.querySelector('.cm-frontmatter-preview')).not.toBeNull();

    view.destroy();
    container.remove();
  });

  it('renders +tag along with +properties at the top when editing a note with no frontmatter', () => {
    const NOTE_WITHOUT_FM = `# Just A Heading
No frontmatter here.
`;
    const state = EditorState.create({
      doc: NOTE_WITHOUT_FM,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    const addPropBtn = container.querySelector('button[aria-label="Add property"]');
    const addTagBtn = container.querySelector('button[aria-label="Add tag"]');

    expect(addPropBtn).not.toBeNull();
    expect(addTagBtn).not.toBeNull();

    (addTagBtn as HTMLButtonElement).click();

    // Draft only: the note still has no frontmatter until a tag value commits.
    expect(view.state.doc.toString()).toBe(NOTE_WITHOUT_FM);

    const draftInput = container.querySelector('input[aria-label="Value for category"]') as HTMLInputElement;
    expect(draftInput).not.toBeNull();
    draftInput.value = 'strength';
    draftInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    const after = view.state.doc.toString();
    expect(after).toMatch(/^---\r?\ncategory:/);
    expect(after).toContain('strength');
    expect(after).toContain(NOTE_WITHOUT_FM.trim());

    view.destroy();
    container.remove();
  });

  it('renders a new-tab navigate button for URL-valued properties (edit and read-only)', () => {
    const doc = '---\ntitle: Demo\nsource: https://example.com/src\n---\n# Body\n';

    const editState = EditorState.create({
      doc,
      extensions: [sectionField, frontmatterPreview],
    });
    const editContainer = document.createElement('div');
    document.body.appendChild(editContainer);
    const editView = new EditorView({ state: editState, parent: editContainer });

    openDetails(editContainer);
    const editLink = editContainer.querySelector('a[aria-label="Open source in new tab"]') as HTMLAnchorElement;
    expect(editLink).not.toBeNull();
    expect(editLink.href).toBe('https://example.com/src');
    expect(editLink.target).toBe('_blank');
    expect(editLink.rel).toContain('noopener');
    // Non-URL values get no button.
    expect(editContainer.querySelector('a[aria-label="Open title in new tab"]')).toBeNull();
    editView.destroy();
    editContainer.remove();

    const roState = EditorState.create({
      doc,
      extensions: [sectionField, frontmatterPreview, EditorState.readOnly.of(true)],
    });
    const roContainer = document.createElement('div');
    document.body.appendChild(roContainer);
    const roView = new EditorView({ state: roState, parent: roContainer });

    openDetails(roContainer);
    const roLink = roContainer.querySelector('a[aria-label="Open source in new tab"]') as HTMLAnchorElement;
    expect(roLink).not.toBeNull();
    expect(roLink.href).toBe('https://example.com/src');
    roView.destroy();
    roContainer.remove();
  });

  it('labels every property field visibly and programmatically', () => {
    const doc = '---\ncategory:\nstore: field_catalog\n---\n# Body\n';
    const state = EditorState.create({
      doc,
      extensions: [sectionField, frontmatterPreview],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    openDetails(container);
    const preview = container.querySelector('.cm-frontmatter-preview');
    expect(preview).not.toBeNull();

    // Visible, persistent column labels — the placeholder is never the only cue.
    expect(preview?.querySelector('[data-frontmatter-column="key"]')?.textContent).toBe('Key');
    expect(preview?.querySelector('[data-frontmatter-column="value"]')?.textContent).toBe('Value');

    const keyField = preview?.querySelector<HTMLInputElement>(
      '[data-frontmatter-row="store"] [data-frontmatter-field="key"]',
    );
    expect(keyField?.getAttribute('aria-label')).toBe('Property key: store');

    const valueField = preview?.querySelector<HTMLInputElement>(
      '[data-frontmatter-row="store"] [data-frontmatter-field="value"]',
    );
    expect(valueField?.getAttribute('aria-label')).toBe('Value for store');

    // A tag property is still a VALUE field, not a separate "add tag" control.
    const tagField = preview?.querySelector<HTMLInputElement>(
      '[data-frontmatter-row="category"] [data-frontmatter-field="value"]',
    );
    expect(tagField?.getAttribute('aria-label')).toBe('Value for category');

    // Every field carries readable helper text for assistive technology.
    for (const field of [keyField, valueField, tagField]) {
      const describedBy = field?.getAttribute('aria-describedby');
      expect(describedBy).toBeTruthy();
      const helper = document.getElementById(describedBy ?? '');
      expect(helper?.textContent?.trim().length ?? 0).toBeGreaterThan(0);
    }

    view.destroy();
    container.remove();
  });

  it('does not render metadata buttons for notes without frontmatter in read-only mode', () => {
    const NOTE_WITHOUT_FM = `# Readonly Heading
No frontmatter.
`;
    const state = EditorState.create({
      doc: NOTE_WITHOUT_FM,
      extensions: [sectionField, frontmatterPreview, EditorState.readOnly.of(true)],
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({ state, parent: container });

    const previewEl = container.querySelector('.cm-frontmatter-preview');
    expect(previewEl).toBeNull();

    view.destroy();
    container.remove();
  });
  it('groups Tag Categories in summary mode and authors custom metrics and summaries', () => {
    const doc = `---
tags: [strength]
domain: [crossfit]
equipment: [kettlebell]
aliases: [KB Complex]
title: Bell Work
metrics.met: 6
summaries.totalWork: sum(work)
---
# Body
`;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({ doc, extensions: [sectionField, frontmatterPreview] }),
    });

    try {
      const summary = container.querySelector('[data-frontmatter-summary]');
      expect(summary?.textContent).toContain('#strength');
      expect(summary?.textContent).toContain('#crossfit');
      expect(summary?.textContent).toContain('Equipment');
      expect(summary?.textContent).toContain('kettlebell');
      expect(summary?.textContent).toContain('KB Complex');
      expect(summary?.textContent).toContain('3 more properties');
      expect(summary?.textContent).toContain('1 custom metric');
      expect(summary?.textContent).toContain('1 summary');

      // Add metric -> Custom / Equation from summary mode auto-expands to detailed mode
      const addMetricBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Add metric"]');
      if (!addMetricBtn) throw new Error('Missing Add metric button');
      addMetricBtn.click();
      expect(container.querySelector('[data-frontmatter-summary]')).toBeNull();

      const kindSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Metric kind"]');
      if (!kindSelect) throw new Error('Missing Metric kind select');
      kindSelect.value = 'custom';
      kindSelect.dispatchEvent(new Event('change', { bubbles: true }));

      const metricKeyInput = container.querySelector<HTMLInputElement>('input[aria-label="Metric key"]');
      const metricValInput = container.querySelector<HTMLInputElement>('input[aria-label="Metric value"]');
      if (!metricKeyInput || !metricValInput) throw new Error('Missing custom metric draft inputs');
      metricKeyInput.value = 'work';
      metricValInput.value = 'reps * resistance';
      metricValInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(view.state.doc.toString()).toContain('metrics.work: "reps * resistance"');

      // Add summary authors summaries.<key>
      const addSummaryBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Add summary"]');
      if (!addSummaryBtn) throw new Error('Missing Add summary button');
      addSummaryBtn.click();

      const summaryKeyInput = container.querySelector<HTMLInputElement>('input[aria-label="Summary key"]');
      const summaryEqInput = container.querySelector<HTMLInputElement>('input[aria-label="Summary equation"]');
      if (!summaryKeyInput || !summaryEqInput) throw new Error('Missing summary draft inputs');
      summaryKeyInput.value = 'workRate';
      summaryEqInput.value = 'sum(work) / convert(sum(elapsed), min)';
      summaryEqInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

      expect(view.state.doc.toString()).toContain('summaries.workRate: "sum(work) / convert(sum(elapsed), min)"');
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('provides Obsidian-compatible keyboard navigation, tabbing, shortcuts, and cursor bridge', () => {
    const doc = [
      '---',
      'title: Session',
      'difficulty: hard',
      '---',
      '# Main Content',
      'Workout description here.',
    ].join('\n');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({ doc, extensions: [sectionField, frontmatterPreview] }),
    });

    try {
      expect(container.querySelector('[data-frontmatter-summary]')).not.toBeNull();
      openDetails(container);

      const titleKey = container.querySelector<HTMLInputElement>(
        '[data-frontmatter-row="title"] input[data-frontmatter-field="key"]',
      );
      const titleVal = container.querySelector<HTMLInputElement>(
        '[data-frontmatter-row="title"] input[data-frontmatter-field="value"]',
      );
      const diffKey = container.querySelector<HTMLInputElement>(
        '[data-frontmatter-row="difficulty"] input[data-frontmatter-field="key"]',
      );
      const diffVal = container.querySelector<HTMLInputElement>(
        '[data-frontmatter-row="difficulty"] input[data-frontmatter-field="value"]',
      );
      const addBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Add property"]');

      expect(titleKey).not.toBeNull();
      expect(titleVal).not.toBeNull();
      expect(diffKey).not.toBeNull();
      expect(diffVal).not.toBeNull();
      expect(addBtn).not.toBeNull();

      // 1. Tab: key -> value in same row
      titleKey!.focus();
      titleKey!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(titleVal);

      // 2. Tab: value -> next row's key
      titleVal!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(diffKey);

      // 3. Shift+Tab: key -> previous row's value
      diffKey!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(titleVal);

      // 4. Shift+Tab: value -> same row's key
      titleVal!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(titleKey);

      // 5. Enter: key -> value in same row
      titleKey!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(titleVal);

      // 6. Enter: value -> next row's key
      titleVal!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(diffKey);

      // 7. ArrowDown on key: moves to next row's key
      titleKey!.focus();
      titleKey!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(diffKey);

      // 8. ArrowUp on key: moves to previous row's key
      diffKey!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(titleKey);

      // 9. ArrowDown on value: moves to next row's value
      titleVal!.focus();
      titleVal!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(diffVal);

      // 10. ArrowUp on value: moves to previous row's value
      diffVal!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(titleVal);

      // 11. ArrowDown on last row value: exits into CM6 editor body
      diffVal!.focus();
      diffVal!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      expect(view.hasFocus).toBe(true);

      // 12. ArrowUp in editor body right after frontmatter moves focus back to last input
      view.dispatch({ selection: { anchor: view.state.doc.line(5).from } });
      const upEvt = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true });
      view.contentDOM.dispatchEvent(upEvt);
      expect(document.activeElement).toBe(diffVal);
      // 13. Widget never hides when cursor lands at 0 or when editing properties
      view.dispatch({ selection: { anchor: 0 } });
      expect(container.querySelector('.cm-frontmatter-preview')).not.toBeNull();

      // 14. Renaming a key and pressing Tab keeps the properties widget open and focuses the value
      const addProp = container.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')!;
      addProp.click();
      const propKey = container.querySelector<HTMLInputElement>(
        '[data-frontmatter-row="property"] input[data-frontmatter-field="key"]',
      )!;
      expect(propKey).not.toBeNull();
      propKey.value = 'rpe';
      propKey.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      expect(container.querySelector('.cm-frontmatter-preview')).not.toBeNull();
      expect(container.querySelector('[data-frontmatter-row="rpe"]')).not.toBeNull();
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('renders effort attributes as standard properties with no custom Definition section', () => {
    const doc = [
      '---',
      'type: effort',
      'slug: snatch',
      'label: Snatch',
      'tags: [strength, barbell]',
      'discipline: strength',
      'equipment: [barbell]',
      'metrics.met: 6',
      'intensityTier: high',
      '---',
      '# Snatch',
    ].join('\n');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({ doc, extensions: [sectionField, frontmatterPreview] }),
    });

    try {
      const summary = container.querySelector('[data-frontmatter-summary]')!;
      const pills = Array.from(summary.querySelectorAll('span.inline-flex')).map((el) => el.textContent);
      expect(pills.filter((t) => t === '#strength')).toHaveLength(1);
      expect(pills.filter((t) => t === '#barbell')).toHaveLength(1);

      openDetails(container);
      expect(container.querySelector('[data-frontmatter-definition]')).toBeNull();
      expect(container.querySelector<HTMLInputElement>('[data-frontmatter-row="metrics.met"] input[data-frontmatter-field="value"]')?.value).toBe('6');
      expect(container.querySelector<HTMLInputElement>('[data-frontmatter-row="discipline"] input[data-frontmatter-field="value"]')?.value).toBe('strength');
      expect(container.querySelector<HTMLInputElement>('[data-frontmatter-row="intensityTier"] input[data-frontmatter-field="value"]')?.value).toBe('high');
      // Internal keys (type, id, registrySource) are hidden by default
      expect(container.querySelector('[data-frontmatter-row="type"]')).toBeNull();
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('hides internal keys (type, id, registrySource, registry-source) unless debug mode or Edit YAML is active', () => {
    const doc = [
      '---',
      'type: effort',
      'id: effort-bundled-snatch',
      'registrySource: bundled',
      'registry-source: legacy',
      'slug: snatch',
      'label: Snatch',
      '---',
      '# Snatch',
    ].join('\n');
    const debugComp = new Compartment();
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc,
        extensions: [sectionField, frontmatterPreview, debugComp.of(frontmatterDebugMode.of(false))],
      }),
    });

    try {
      // Summary count only counts non-internal hidden properties (slug + label = 2)
      expect(container.querySelector('[data-frontmatter-summary]')?.textContent).toContain('2 more properties');

      openDetails(container);
      expect(container.querySelector('[data-frontmatter-row="type"]')).toBeNull();
      expect(container.querySelector('[data-frontmatter-row="id"]')).toBeNull();
      expect(container.querySelector('[data-frontmatter-row="registrySource"]')).toBeNull();
      expect(container.querySelector('[data-frontmatter-row="registry-source"]')).toBeNull();
      expect(container.querySelector('[data-frontmatter-row="slug"]')).not.toBeNull();
      expect(container.querySelector('[data-frontmatter-row="label"]')).not.toBeNull();

      // Enabling debug mode reveals internal keys in the Properties table
      view.dispatch({ effects: debugComp.reconfigure(frontmatterDebugMode.of(true)) });
      expect(container.querySelector('[data-frontmatter-row="type"]')).not.toBeNull();
      expect(container.querySelector('[data-frontmatter-row="id"]')).not.toBeNull();
      expect(container.querySelector('[data-frontmatter-row="registrySource"]')).not.toBeNull();
      expect(container.querySelector('[data-frontmatter-row="registry-source"]')).not.toBeNull();
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-104: separates Tags, Equipment, and Effort summary rows and passes typed tag category to openHref', () => {
    const doc = [
      '---',
      'tags: [benchmark]',
      'discipline: strength',
      'equipment: [barbell]',
      'effort: [back-squat]',
      'aliases: [BS]',
      '---',
      '# Squat',
    ].join('\n');
    const calls: Array<{ kind: string; slug: string; tagType?: string }> = [];
    const mockProvider = {
      resolve: () => ({ matched: 'none' as const, effortRef: null, equipment: [], diagnostics: [] }),
      resolveEffort: (token: string) =>
        token === 'back-squat' || token === 'BS' ? { slug: 'back-squat', label: 'Back Squat' } : null,
      resolveEquipment: (token: string) =>
        token === 'barbell' ? { slug: 'barbell', label: 'Barbell' } : null,
      resolveTag: (token: string, tagType?: string) =>
        token === 'benchmark' || token === 'strength' ? { slug: token, type: tagType } : null,
      openHref: (kind: 'effort' | 'equipment' | 'tag', slug: string, tagType?: string) => {
        calls.push({ kind, slug, tagType });
        return kind === 'tag' ? `/t/${tagType ?? 'general'}/${slug}` : `/${kind}/${slug}`;
      },
      createHref: (kind: 'effort' | 'equipment' | 'tag') => `/${kind}/new`,
    };
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc,
        extensions: [sectionField, frontmatterPreview, frontmatterReferenceIndex.of(() => mockProvider)],
      }),
    });

    try {
      const summary = container.querySelector('[data-frontmatter-summary]')!;
      expect(summary.textContent).toContain('Tags');
      expect(summary.textContent).toContain('Equipment');
      expect(summary.textContent).toContain('Effort');
      expect(summary.textContent).toContain('Aliases');

      const anchors = Array.from(summary.querySelectorAll('a')).map((a) => ({
        text: a.textContent,
        href: a.getAttribute('href'),
      }));
      expect(anchors).toContainEqual({ text: '#benchmark', href: '/t/tags/benchmark' });
      expect(anchors).toContainEqual({ text: '#strength', href: '/t/discipline/strength' });
      expect(anchors).toContainEqual({ text: 'Barbell', href: '/equipment/barbell' });
      expect(anchors).toContainEqual({ text: 'Back Squat', href: '/effort/back-squat' });
      expect(calls.some((c) => c.kind === 'tag' && c.tagType === 'discipline')).toBe(true);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-124: only links tag chips that resolve in the tag catalogue and leaves unknown frontmatter tags as plain pills', () => {
    const doc = [
      '---',
      'discipline: rowing',
      'intensityTier: high',
      'quality: heavy',
      'equipment: [rower]',
      '---',
      '# Row',
    ].join('\n');
    const calls: Array<{ kind: string; slug: string; tagType?: string }> = [];
    const mockProvider = {
      resolve: () => ({ matched: 'none' as const, effortRef: null, equipment: [], diagnostics: [] }),
      resolveEffort: () => null,
      resolveEquipment: (token: string) =>
        token === 'rower' ? { slug: 'rower', label: 'Rower' } : null,
      resolveTag: (token: string) =>
        token === 'heavy' ? { slug: 'heavy', type: 'quality' } : null,
      openHref: (kind: 'effort' | 'equipment' | 'tag', slug: string, tagType?: string) => {
        calls.push({ kind, slug, tagType });
        return kind === 'tag' ? `/t/${tagType ?? 'general'}/${slug}` : `/${kind}/${slug}`;
      },
      createHref: (kind: 'effort' | 'equipment' | 'tag') => `/${kind}/new`,
    };
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc,
        extensions: [sectionField, frontmatterPreview, frontmatterReferenceIndex.of(() => mockProvider)],
      }),
    });

    try {
      const summary = container.querySelector('[data-frontmatter-summary]')!;
      expect(summary.textContent).toContain('#rowing');
      expect(summary.textContent).toContain('#high');
      expect(summary.textContent).toContain('#heavy');

      const anchors = Array.from(summary.querySelectorAll('a')).map((a) => ({
        text: a.textContent,
        href: a.getAttribute('href'),
      }));
      expect(anchors).toEqual([
        { text: '#heavy', href: '/t/quality/heavy' },
        { text: 'Rower', href: '/equipment/rower' },
      ]);
      expect(calls.filter((c) => c.kind === 'tag')).toEqual([
        { kind: 'tag', slug: 'heavy', tagType: 'quality' },
      ]);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-124: resolves discipline (#rowing) and intensityTier (#high) chips to /t/discipline/rowing and /t/intensitytier/high when in the tag catalogue', () => {
    const doc = [
      '---',
      'discipline: rowing',
      'intensityTier: high',
      'quality: totally-uncatalogued-tag',
      '---',
      '# Row',
    ].join('\n');
    const mockProvider = {
      resolve: () => ({ matched: 'none' as const, effortRef: null, equipment: [], diagnostics: [] }),
      resolveEffort: () => null,
      resolveEquipment: () => null,
      resolveTag: (token: string, tagType?: string) => {
        if (token === 'rowing') return { slug: 'rowing', type: tagType ?? 'discipline' };
        if (token === 'high') return { slug: 'high', type: tagType ?? 'intensitytier' };
        return null;
      },
      openHref: (kind: 'effort' | 'equipment' | 'tag', slug: string, tagType?: string) =>
        kind === 'tag' ? `/t/${tagType ?? 'general'}/${slug}` : `/${kind}/${slug}`,
      createHref: (kind: 'effort' | 'equipment' | 'tag') => `/${kind}/new`,
    };
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc,
        extensions: [sectionField, frontmatterPreview, frontmatterReferenceIndex.of(() => mockProvider)],
      }),
    });

    try {
      const summary = container.querySelector('[data-frontmatter-summary]')!;
      expect(summary.textContent).toContain('#rowing');
      expect(summary.textContent).toContain('#high');
      expect(summary.textContent).toContain('#totally-uncatalogued-tag');
      const anchors = Array.from(summary.querySelectorAll('a')).map((a) => ({
        text: a.textContent,
        href: a.getAttribute('href'),
      }));
      expect(anchors).toEqual([
        { text: '#rowing', href: '/t/discipline/rowing' },
        { text: '#high', href: '/t/intensitytier/high' },
      ]);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-124: leaves tag chips unlinked when referenceProvider omits resolveTag', () => {
    const doc = [
      '---',
      'discipline: rowing',
      'intensityTier: high',
      '---',
      '# Row',
    ].join('\n');
    const mockProvider = {
      resolve: () => ({ matched: 'none' as const, effortRef: null, equipment: [], diagnostics: [] }),
      resolveEffort: () => null,
      resolveEquipment: () => null,
      openHref: (kind: 'effort' | 'equipment' | 'tag', slug: string, tagType?: string) =>
        kind === 'tag' ? `/t/${tagType ?? 'general'}/${slug}` : `/${kind}/${slug}`,
      createHref: (kind: 'effort' | 'equipment' | 'tag') => `/${kind}/new`,
    };
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc,
        extensions: [sectionField, frontmatterPreview, frontmatterReferenceIndex.of(() => mockProvider)],
      }),
    });

    try {
      const summary = container.querySelector('[data-frontmatter-summary]')!;
      expect(summary.textContent).toContain('#rowing');
      expect(summary.textContent).toContain('#high');
      expect(summary.querySelectorAll('a').length).toBe(0);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-124: re-renders summary tag chips as links when referenceIndexReload fires after async tag hydration', () => {
    const doc = [
      '---',
      'discipline: rowing',
      '---',
      '# Row',
    ].join('\n');
    let hydrated = false;
    const mockProvider = {
      resolve: () => ({ matched: 'none' as const, effortRef: null, equipment: [], diagnostics: [] }),
      resolveEffort: () => null,
      resolveEquipment: () => null,
      resolveTag: (val: string, tagType?: string) =>
        hydrated && val.toLowerCase() === 'rowing' ? { slug: 'rowing', type: tagType ?? 'discipline' } : null,
      openHref: (kind: 'effort' | 'equipment' | 'tag', slug: string, tagType?: string) =>
        kind === 'tag' ? `/t/${tagType ?? 'general'}/${slug}` : `/${kind}/${slug}`,
      createHref: (kind: 'effort' | 'equipment' | 'tag') => `/${kind}/new`,
    };
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc,
        extensions: [sectionField, frontmatterPreview, frontmatterReferenceIndex.of(() => mockProvider)],
      }),
    });

    try {
      expect(container.querySelector('[data-frontmatter-summary] a')).toBeNull();

      hydrated = true;
      view.dispatch({ effects: referenceIndexReload.of(null) });

      const link = container.querySelector<HTMLAnchorElement>('[data-frontmatter-summary] a');
      expect(link).not.toBeNull();
      expect(link?.textContent).toBe('#rowing');
      expect(link?.getAttribute('href')).toBe('/t/discipline/rowing');
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-138: preserves typed property value across key rename in both entry orders and does not append junk property rows on Enter', async () => {
    const doc = '---\nslug: kb-swing\n---\n# Body\n';
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({ doc, extensions: [sectionField, frontmatterPreview] }),
    });

    try {
      // Order 1: Add property -> type key + value without intermediate commit -> press Enter on value
      container.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')?.click();
      const row1 = container.querySelector('[data-frontmatter-row="property"]')!;
      const key1 = row1.querySelector<HTMLInputElement>('input[data-frontmatter-field="key"]')!;
      const val1 = row1.querySelector<HTMLInputElement>('input[data-frontmatter-field="value"]')!;
      key1.value = 'qa_review';
      val1.value = 'QA 2099 scope-test';
      val1.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await Promise.resolve();

      const afterFirst = view.state.doc.toString();
      expect(afterFirst).toContain('qa_review: QA 2099 scope-test');
      expect(afterFirst).not.toMatch(/^\s*property(_\d+)?:/m);

      // Order 2: Add property -> type value first -> type key -> press Enter on key
      container.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')?.click();
      const row2 = container.querySelector('[data-frontmatter-row="property"]')!;
      const key2 = row2.querySelector<HTMLInputElement>('input[data-frontmatter-field="key"]')!;
      const val2 = row2.querySelector<HTMLInputElement>('input[data-frontmatter-field="value"]')!;
      val2.value = 'Movement standard notes';
      key2.value = 'qa_order2';
      key2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await Promise.resolve();

      const afterSecond = view.state.doc.toString();
      expect(afterSecond).toContain('qa_order2: Movement standard notes');
      expect(afterSecond).not.toMatch(/^\s*property(_\d+)?:/m);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-186: appends an editable body line and focuses when clicking a frontmatter-only document', () => {
    const doc = '---\nslug: kb-only\nlabel: KB Only\n---';
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({ doc, extensions: [sectionField, frontmatterPreview] }),
    });

    try {
      const contentEl = container.querySelector('.cm-content') as HTMLElement;
      expect(contentEl).toBeTruthy();
      contentEl.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      expect(view.state.doc.toString()).toBe('---\nslug: kb-only\nlabel: KB Only\n---\n\n');
      expect(view.state.selection.main.head).toBe(view.state.doc.length);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-216: Add property opens an unpersisted draft row on existing frontmatter and discards cleanly on Escape or empty blur', async () => {
    const doc = '---\ntitle: Bench Day\n---\n# Bench Day\n';
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc,
        extensions: [
          sectionField,
          frontmatterPreview,
          frontmatterSuggestions.of(async () => ({ types: ['equipment', 'focus'], tags: [] })),
        ],
      }),
    });

    try {
      const addBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')!;
      addBtn.click();
      expect(view.state.doc.toString()).toBe(doc);

      const draftKey1 = container.querySelector<HTMLInputElement>(
        '[data-frontmatter-property-draft="true"] input[data-frontmatter-field="key"]',
      )!;
      expect(draftKey1).not.toBeNull();
      // Escape discards even if suggestion listbox handles the event too.
      draftKey1.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(container.querySelector('[data-frontmatter-property-draft]')).toBeNull();
      expect(view.state.doc.toString()).toBe(doc);

      // Re-open and blur empty -> discards with zero doc changes.
      container.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')!.click();
      const draftKey2 = container.querySelector<HTMLInputElement>(
        '[data-frontmatter-property-draft="true"] input[data-frontmatter-field="key"]',
      )!;
      draftKey2.blur();
      await Promise.resolve();
      expect(container.querySelector('[data-frontmatter-property-draft]')).toBeNull();
      expect(view.state.doc.toString()).toBe(doc);

      // Re-open, type key + value and press Enter -> persists cleanly without writing property: ""
      container.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')!.click();
      const draftRow3 = container.querySelector('[data-frontmatter-property-draft="true"]')!;
      const draftKey3 = draftRow3.querySelector<HTMLInputElement>('input[data-frontmatter-field="key"]')!;
      const draftVal3 = draftRow3.querySelector<HTMLInputElement>('input[data-frontmatter-field="value"]')!;
      draftKey3.value = 'rpe_target';
      draftVal3.value = '8';
      draftVal3.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      expect(view.state.doc.toString()).toContain('rpe_target: 8');
      expect(view.state.doc.toString()).not.toContain('property:');
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-216: Add property on a note without frontmatter creates no --- block until committed, and discards cleanly on Escape or empty blur', async () => {
    const doc = '# Unframed Note\n\n10 Push-ups\n';
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({ doc, extensions: [sectionField, frontmatterPreview] }),
    });

    try {
      const addBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')!;
      addBtn.click();
      expect(view.state.doc.toString()).toBe(doc);
      expect(container.querySelector('[data-frontmatter-property-draft="true"]')).not.toBeNull();
      expect(container.querySelector('[data-frontmatter-header="true"]')).not.toBeNull();

      const keyInput1 = container.querySelector<HTMLInputElement>(
        '[data-frontmatter-property-draft="true"] input[data-frontmatter-field="key"]',
      )!;
      keyInput1.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(container.querySelector('[data-frontmatter-property-draft]')).toBeNull();
      expect(container.querySelector('[data-frontmatter-header="true"]')).toBeNull();
      expect(view.state.doc.toString()).toBe(doc);

      // Empty blur discards cleanly as well.
      container.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')!.click();
      const keyInput2 = container.querySelector<HTMLInputElement>(
        '[data-frontmatter-property-draft="true"] input[data-frontmatter-field="key"]',
      )!;
      keyInput2.blur();
      await Promise.resolve();
      expect(container.querySelector('[data-frontmatter-property-draft]')).toBeNull();
      expect(view.state.doc.toString()).toBe(doc);

      // Committing a custom key + value creates frontmatter cleanly.
      container.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')!.click();
      const row3 = container.querySelector('[data-frontmatter-property-draft="true"]')!;
      row3.querySelector<HTMLInputElement>('input[data-frontmatter-field="key"]')!.value = 'coach';
      const valInput3 = row3.querySelector<HTMLInputElement>('input[data-frontmatter-field="value"]')!;
      valInput3.value = 'Alex';
      valInput3.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

      expect(view.state.doc.toString()).toBe('---\ncoach: Alex\n---\n# Unframed Note\n\n10 Push-ups\n');
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-216: Mod-; opens unpersisted property draft on both existing and empty frontmatter without mutating the doc', () => {
    for (const doc of ['---\ntitle: Existing\n---\n# Body\n', '# No Frontmatter\n']) {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const view = new EditorView({
        parent: container,
        state: EditorState.create({ doc, extensions: [sectionField, frontmatterPreview] }),
      });

      try {
        view.contentDOM.dispatchEvent(
          new KeyboardEvent('keydown', { key: ';', ctrlKey: true, bubbles: true, cancelable: true }),
        );
        expect(view.state.doc.toString()).toBe(doc);
        const draftKey = container.querySelector<HTMLInputElement>(
          '[data-frontmatter-property-draft="true"] input[data-frontmatter-field="key"]',
        );
        expect(draftKey).not.toBeNull();

        draftKey!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        expect(container.querySelector('[data-frontmatter-property-draft]')).toBeNull();
        expect(view.state.doc.toString()).toBe(doc);
      } finally {
        view.destroy();
        container.remove();
      }
    }
  });

  it('WW-216: full document replacement with identical text clears an open unpersisted property draft row', () => {
    for (const doc of ['---\ntitle: Existing\n---\n# Body\n', '# No Frontmatter\n']) {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const view = new EditorView({
        parent: container,
        state: EditorState.create({ doc, extensions: [sectionField, frontmatterPreview] }),
      });

      try {
        container.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')!.click();
        const keyInput = container.querySelector<HTMLInputElement>(
          '[data-frontmatter-property-draft="true"] input[data-frontmatter-field="key"]',
        )!;
        expect(keyInput).not.toBeNull();
        keyInput.value = 'stale_draft';

        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: doc },
        });

        expect(view.state.doc.toString()).toBe(doc);
        expect(container.querySelector('[data-frontmatter-property-draft]')).toBeNull();
      } finally {
        view.destroy();
        container.remove();
      }
    }
  });

  it('WW-276: resolveFrontmatterBodyAnchor resolves editable body anchor across all frontmatter trailing shapes', () => {
    const cases: Array<{ name: string; doc: string; expectedNeedsAppend: boolean; expectedPos: (state: EditorState) => number }> = [
      {
        name: 'frontmatter without trailing newline',
        doc: '---\nslug: qa-empty\n---',
        expectedNeedsAppend: true,
        expectedPos: (s) => s.doc.length + 2,
      },
      {
        name: 'frontmatter with single trailing newline',
        doc: '---\nslug: qa-empty\n---\n',
        expectedNeedsAppend: false,
        expectedPos: (s) => s.doc.line(4).from,
      },
      {
        name: 'frontmatter with blank separator and empty body line (WW-186 shape)',
        doc: '---\nslug: qa-empty\n---\n\n',
        expectedNeedsAppend: false,
        expectedPos: (s) => s.doc.line(5).from,
      },
      {
        name: 'frontmatter with blank separator and body text',
        doc: '---\nslug: qa-body\n---\n\nBody text',
        expectedNeedsAppend: false,
        expectedPos: (s) => s.doc.line(5).from,
      },
      {
        name: 'frontmatter immediately followed by body text',
        doc: '---\nslug: qa-body\n---\nBody text',
        expectedNeedsAppend: false,
        expectedPos: (s) => s.doc.line(4).from,
      },
    ];

    for (const c of cases) {
      const state = EditorState.create({ doc: c.doc, extensions: [sectionField, frontmatterPreview] });
      const anchor = resolveFrontmatterBodyAnchor(state);
      expect(anchor, c.name).toEqual({
        pos: c.expectedPos(state),
        needsAppend: c.expectedNeedsAppend,
      });
    }
  });

  it('WW-276: clicking or focusing below Properties on an empty-body effort rescues caret out of frontmatter onto editable line', () => {
    const doc = '---\nslug: qa-empty-body\nlabel: QA Empty Body\n---\n\n';
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({ doc, extensions: [sectionField, frontmatterPreview] }),
    });

    try {
      const fm = view.state.field(sectionField).sections.find((s) => s.type === 'frontmatter')!;
      expect(fm).toBeTruthy();
      expect(view.state.selection.main.head).toBe(0);

      // 1. Focusing editor body while selection is trapped at 0 moves caret past fm.to onto line 6 (doc.length)
      view.contentDOM.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
      expect(view.state.selection.main.head).toBe(view.state.doc.length);
      expect(view.state.selection.main.head).toBeGreaterThan(fm.to);

      // 2. Reset selection to 0 and click on the empty .cm-line below the Properties widget
      view.dispatch({ selection: { anchor: 0 } });
      const lines = container.querySelectorAll('.cm-line');
      expect(lines.length).toBeGreaterThanOrEqual(1);
      const lastLine = lines[lines.length - 1] as HTMLElement;
      lastLine.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      expect(view.state.selection.main.head).toBe(view.state.doc.length);
      expect(view.state.selection.main.head).toBeGreaterThan(fm.to);

      // 3. Typing at the rescued caret inserts body markdown below frontmatter + blank separator
      const insertAt = view.state.selection.main.head;
      view.dispatch({
        changes: { from: insertAt, insert: 'Body prose' },
        selection: { anchor: insertAt + 'Body prose'.length },
      });
      expect(view.state.doc.toString()).toBe('---\nslug: qa-empty-body\nlabel: QA Empty Body\n---\n\nBody prose');
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-276: exiting frontmatter via ArrowDown or non-interactive widget click lands strictly after fm.to (never inside replaced range)', () => {
    const doc = '---\nslug: qa-exit\nlabel: QA Exit\n---\n\n';
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({ doc, extensions: [sectionField, frontmatterPreview] }),
    });

    try {
      openDetails(container);
      const fm = view.state.field(sectionField).sections.find((s) => s.type === 'frontmatter')!;
      const inputs = container.querySelectorAll<HTMLInputElement>(
        '.cm-frontmatter-preview input[data-frontmatter-field="value"]',
      );
      const lastInput = inputs[inputs.length - 1]!;
      lastInput.focus();
      lastInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      expect(view.state.selection.main.head).toBe(view.state.doc.length);
      expect(view.state.selection.main.head).toBeGreaterThan(fm.to);

      // Non-interactive click on widget heading also lands strictly after fm.to
      view.dispatch({ selection: { anchor: 0 } });
      const widgetRoot = container.querySelector<HTMLElement>('.cm-frontmatter-preview')!;
      widgetRoot.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      expect(view.state.selection.main.head).toBe(view.state.doc.length);
      expect(view.state.selection.main.head).toBeGreaterThan(fm.to);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-301 & WW-276: renders frontmatter chrome in CM6 top panel outside .cm-content and shows CSS-only empty-body cue', () => {
    const doc = '---\nslug: qa-panel\nlabel: QA Panel\n---\n\n';
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({ doc, extensions: [sectionField, frontmatterPreview] }),
    });

    try {
      const preview = view.dom.querySelector<HTMLElement>('.cm-frontmatter-preview');
      expect(preview).not.toBeNull();
      expect(view.contentDOM.contains(preview)).toBe(false);
      expect(preview!.closest('.cm-panels-top')).not.toBeNull();

      // Accessible textbox content must never contain property chrome text
      const contentText = view.contentDOM.textContent ?? '';
      expect(contentText).not.toContain('Properties');
      expect(contentText).not.toContain('Add property');
      expect(contentText).not.toContain('Add metric');
      expect(contentText).not.toContain('Add summary');
      expect(contentText).not.toContain('Add tag');
      expect(contentText).not.toContain('qa-panel');

      // Single empty body line carries CSS-only placeholder decoration
      const lines = Array.from(view.contentDOM.querySelectorAll('.cm-line'));
      expect(lines).toHaveLength(1);
      expect(lines[0]!.classList.contains('cm-frontmatter-empty-body')).toBe(true);
      expect(lines[0]!.getAttribute('data-placeholder')).toBeTruthy();
      expect(lines[0]!.textContent).toBe('');

      // Editing body preserves focus on an active panel input and clears empty-body cue
      openDetails(container);
      const inputs = view.dom.querySelectorAll<HTMLInputElement>(
        '.cm-frontmatter-preview input[data-frontmatter-field="value"]',
      );
      const activeInput = inputs[0]!;
      activeInput.focus();
      expect(document.activeElement).toBe(activeInput);

      view.dispatch({
        changes: { from: view.state.doc.length, insert: 'Body prose' },
      });
      expect(document.activeElement).toBe(activeInput);
      expect(view.contentDOM.querySelector('.cm-frontmatter-empty-body')).toBeNull();
      expect(view.state.doc.toString()).toBe('---\nslug: qa-panel\nlabel: QA Panel\n---\n\nBody prose');
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-301: renders EmptyFrontmatterWidget and RawYamlHeaderWidget outside .cm-content', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({ doc: 'Plain workout note', extensions: [sectionField, frontmatterPreview] }),
    });

    try {
      const emptyPreview = view.dom.querySelector<HTMLElement>('.cm-frontmatter-preview');
      expect(emptyPreview).not.toBeNull();
      expect(view.contentDOM.contains(emptyPreview)).toBe(false);
      expect(view.contentDOM.textContent).toBe('Plain workout note');

      // Switch to a doc with frontmatter and enter raw YAML source mode
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: '---\ntitle: Raw Test\n---\n\nBody' },
      });
      view.dispatch({ effects: setFrontmatterSource.of(true), selection: { anchor: 0 } });
      const rawHeader = view.dom.querySelector<HTMLElement>('[data-testid="editor-property-yaml-header"]');
      expect(rawHeader).not.toBeNull();
      expect(view.contentDOM.contains(rawHeader)).toBe(false);
      expect(view.contentDOM.textContent).not.toContain('YAML Source');
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('PRP-04.01: overrides CM6 sticky z-index 300 on .cm-panels.cm-panels-top so sheets stack above it', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc: '---\nslug: panel-z\n---\n\nBody',
        extensions: [sectionField, frontmatterPreview],
      }),
    });

    try {
      const topPanels = view.dom.querySelector<HTMLElement>('.cm-panels.cm-panels-top');
      expect(topPanels).not.toBeNull();
      expect(topPanels!.querySelector('.cm-frontmatter-panel')).not.toBeNull();

      const allStyleText = Array.from(document.querySelectorAll('style'))
        .map((el) => el.textContent ?? '')
        .join('\n');
      expect(allStyleText).toMatch(/\.cm-editor\s*>\s*\.cm-panels\.cm-panels-top\s*\{[^}]*position:\s*static/);
      expect(allStyleText).toMatch(/\.cm-editor\s*>\s*\.cm-panels\.cm-panels-top\s*\{[^}]*z-index:\s*auto/);
    } finally {
      view.destroy();
      container.remove();
    }
  });
});

