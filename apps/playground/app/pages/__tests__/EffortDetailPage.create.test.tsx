import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { normalizeMarkdownOrBareScript } from '@bitcobblers/wod-wiki-engine/agent';
import { WodOverlayHost, resetToastDedupeForTests } from '@bitcobblers/wod-wiki-ui/primitives';
import { TEST_IDS } from '@/lib/testIds';
import * as toastModule from '@/hooks/use-toast';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { ensureEditableBodyLine } from '../../hooks/usePropertyNote';
import { EffortDetailPage } from '../EffortDetailPage';

describe('EffortDetailPage — create mode persistence & body prose preservation (WW-090, WW-020, WW-270, WW-276)', () => {
  let host: PlaygroundRenderResult | null = null;

  afterEach(async () => {
    vi.restoreAllMocks();
    toastModule.dismissToast();
    resetToastDedupeForTests();
    cleanup();
    if (host) {
      await host.cleanup();
      host = null;
    }
  });

  it('WW-090: preserves authored body prose end-to-end when creating a custom effort and stamps seedOrigin=user', async () => {
    const slug = 'sled-drive-qa';
    const prose = '10 Sled Drive (empty sled) QA effort';

    host = await renderWithPlaygroundHost(<EffortDetailPage />, {
      route: `/effort/${slug}?mode=create`,
      routePath: '/effort/:slug',
    });

    const createBtn = await screen.findByTestId('effort-create-btn');
    const cmContent = host.rendered.container.querySelector('.cm-content') as HTMLElement | null;
    expect(cmContent).not.toBeNull();

    const view = EditorView.findFromDOM(cmContent!);
    expect(view).not.toBeNull();
    view!.dispatch({
      changes: { from: view!.state.doc.length, insert: `\n${prose}\n` },
    });

    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(host!.getLocation().pathname).toBe(`/effort/${slug}`);
    });

    const saved = await host.storageService.getNote(`effort/${slug}`);
    expect(saved).toBeDefined();
    expect(saved!.seedOrigin).toBe('user');
    expect(saved!.rawContent).toContain(prose);

    const persistedEffort = await host.storageService.getEffort(slug);
    expect(persistedEffort).toBeDefined();
    expect(persistedEffort?.registrySource).toBe('user');

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_NOTEBOOK_EDITOR).textContent).toContain(prose);
    });
  });

  it('opens create mode directly when navigating to /effort/new without ?mode=create', async () => {
    host = await renderWithPlaygroundHost(<EffortDetailPage />, {
      route: '/effort/new',
      routePath: '/effort/:slug',
    });

    expect(await screen.findByTestId('effort-create-btn')).toBeDefined();
    expect(screen.getByTestId('effort-create-editor')).toBeDefined();
    expect(screen.queryByTestId(TEST_IDS.EFFORT_NOT_FOUND)).toBeNull();
  });

  it('WW-270: accepts valid --- YAML frontmatter on /effort/new with BOM, leading blank lines, spaced delimiters, and CRLF via draft normalization', async () => {
    const toastSpy = vi.spyOn(toastModule, 'toast');
    const slug = 'frontmatter-apply-qa';
    const prose = 'Heavy sandbag carry across turf.';
    const incomingDraft = [
      '\uFEFF',
      '  ---  ',
      `id: effort-user-${slug}`,
      `slug: ${slug}`,
      'label: Frontmatter Apply QA',
      'discipline: strength',
      'metrics.met: 8.5',
      'registrySource: user',
      '---   ',
      '',
      prose,
    ].join('\r\n');

    // Mirrors ui_editor_draft(operation: 'replace') -> normalizeMarkdownOrBareScript
    const normalizedDraft = normalizeMarkdownOrBareScript(incomingDraft);
    expect(normalizedDraft).not.toContain('```time');

    host = await renderWithPlaygroundHost(<EffortDetailPage />, {
      route: '/effort/new',
      routePath: '/effort/:slug',
    });

    const createBtn = await screen.findByTestId('effort-create-btn');
    const cmContent = host.rendered.container.querySelector('.cm-content') as HTMLElement | null;
    expect(cmContent).not.toBeNull();

    const view = EditorView.findFromDOM(cmContent!);
    expect(view).not.toBeNull();
    view!.dispatch({
      changes: { from: 0, to: view!.state.doc.length, insert: normalizedDraft },
    });

    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(host!.getLocation().pathname).toBe(`/effort/${slug}`);
    });

    expect(toastSpy).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Invalid YAML' }),
    );

    const saved = await host.storageService.getNote(`effort/${slug}`);
    expect(saved).toBeDefined();
    expect(saved!.seedOrigin).toBe('user');
    expect(saved!.rawContent).toContain(prose);

    const persistedEffort = await host.storageService.getEffort(slug);
    expect(persistedEffort).toBeDefined();
    expect(persistedEffort?.label).toBe('Frontmatter Apply QA');
    expect(persistedEffort?.registrySource).toBe('user');
  });

  it('WW-270: keeps clear "Missing YAML frontmatter delimiters (---)" error and stays on /effort/new for unclosed or missing delimiters', async () => {
    const toastSpy = vi.spyOn(toastModule, 'toast');

    host = await renderWithPlaygroundHost(<EffortDetailPage />, {
      route: '/effort/new',
      routePath: '/effort/:slug',
    });

    const createBtn = await screen.findByTestId('effort-create-btn');
    const cmContent = host.rendered.container.querySelector('.cm-content') as HTMLElement | null;
    const view = EditorView.findFromDOM(cmContent!);
    expect(view).not.toBeNull();

    // Case 1: unclosed opening delimiter
    view!.dispatch({
      changes: {
        from: 0,
        to: view!.state.doc.length,
        insert: '---\nslug: unclosed-effort\nlabel: Unclosed Effort\n',
      },
    });
    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(toastSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Invalid YAML',
          description: expect.stringContaining('Missing YAML frontmatter delimiters (---)'),
          variant: 'destructive',
        }),
      );
    });
    expect(host.getLocation().pathname).toBe('/effort/new');
    expect(await host.storageService.getNote('effort/unclosed-effort')).toBeUndefined();

    // Case 2: completely missing delimiters
    toastSpy.mockClear();
    view!.dispatch({
      changes: {
        from: 0,
        to: view!.state.doc.length,
        insert: 'slug: bare-effort\nlabel: Bare Effort\n',
      },
    });
    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(toastSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Invalid YAML',
          description: expect.stringContaining('Missing YAML frontmatter delimiters (---)'),
          variant: 'destructive',
        }),
      );
    });
    expect(host.getLocation().pathname).toBe('/effort/new');
    expect(await host.storageService.getNote('effort/bare-effort')).toBeUndefined();
  });

  it('WW-270: ensureEditableBodyLine handles BOM, leading blank lines, spaced ---, CRLF, and empty frontmatter', () => {
    const padded = '\uFEFF\r\n  ---  \r\nslug: padded\r\n---  ';
    const ensured = ensureEditableBodyLine(padded);
    expect(ensured.endsWith('\n\n')).toBe(true);
    expect(ensureEditableBodyLine(ensured)).toBe(ensured);

    const emptyBlock = '---\n---';
    expect(ensureEditableBodyLine(emptyBlock)).toBe('---\n---\n\n');

    const withBody = '---\nslug: ok\n---\n\nBody text.';
    expect(ensureEditableBodyLine(withBody)).toBe(withBody);
  });

  it('WW-270: clears the Save failed alert after recovering from a missing-id draft and navigating to /effort/qa-persist-draft', async () => {
    const slug = 'qa-persist-draft';
    const rejectedDraft = [
      '---',
      `slug: ${slug}`,
      'label: QA Persist Draft',
      'aliases: []',
      'baseAttributes:',
      '  met: 6',
      'registrySource: user',
      '---',
      '',
      'Persisted draft body.',
    ].join('\n');
    const validDraft = [
      '---',
      `id: effort-user-${slug}`,
      `slug: ${slug}`,
      'label: QA Persist Draft',
      'aliases: []',
      'baseAttributes:',
      '  met: 6',
      'registrySource: user',
      '---',
      '',
      'Persisted draft body.',
    ].join('\n');

    host = await renderWithPlaygroundHost(
      <>
        <WodOverlayHost />
        <EffortDetailPage />
      </>,
      {
        route: '/effort/new',
        routePath: '/effort/:slug',
      },
    );

    const createBtn = await screen.findByTestId('effort-create-btn');
    const cmContent = host.rendered.container.querySelector('.cm-content') as HTMLElement;
    const view = EditorView.findFromDOM(cmContent)!;

    // 1. Submit rejected draft missing `id` -> alert region renders Save failed
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: rejectedDraft },
    });
    fireEvent.click(createBtn);

    await waitFor(() => {
      const alert = screen.queryByRole('alert');
      expect(alert?.textContent).toContain('Save failed');
      expect(alert?.textContent).toContain('Missing required field: id');
    });
    expect(host.getLocation().pathname).toBe('/effort/new');

    // 2. Restore `id` and submit -> navigates to /effort/qa-persist-draft and clears Save failed alert
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: validDraft },
    });
    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(host!.getLocation().pathname).toBe(`/effort/${slug}`);
    });
    await waitFor(() => {
      expect(screen.queryByText(/Save failed/i)).toBeNull();
      expect(document.querySelector('[data-ui-sdk-announcer="assertive"]')?.textContent?.trim() ?? '').toBe('');
      expect(document.querySelector('[data-slot="toast-list"]')?.children.length ?? 0).toBe(0);
    });
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.EFFORT_DETAIL_NOTEBOOK_EDITOR).textContent).toContain('Persisted draft body.');
    });
  });

  it('WW-270: clicking Cancel on /effort/new dismisses an active Save failed alert', async () => {
    host = await renderWithPlaygroundHost(
      <>
        <WodOverlayHost />
        <EffortDetailPage />
      </>,
      {
        route: '/effort/new',
        routePath: '/effort/:slug',
      },
    );

    const createBtn = await screen.findByTestId('effort-create-btn');
    const cmContent = host.rendered.container.querySelector('.cm-content') as HTMLElement;
    const view = EditorView.findFromDOM(cmContent)!;

    view.dispatch({
      changes: {
        from: 0,
        to: view.state.doc.length,
        insert: '---\nslug: qa-cancel-alert\nlabel: QA Cancel Alert\nbaseAttributes:\n  met: 6\n---\n',
      },
    });
    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(screen.queryByRole('alert')?.textContent).toContain('Save failed');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByText(/Save failed/i)).toBeNull();
      expect(document.querySelector('[data-ui-sdk-announcer="assertive"]')?.textContent?.trim() ?? '').toBe('');
      expect(document.querySelector('[data-slot="toast-list"]')?.children.length ?? 0).toBe(0);
    });
  });

  it('WW-276: frontmatter-only effort renders an editable, focusable body line below CM6 Properties and persists typed body prose', async () => {
    const slug = 'qa-empty-body';
    const frontmatterOnly = [
      '---',
      `id: effort-user-${slug}`,
      `slug: ${slug}`,
      'label: QA Empty Body',
      'aliases: []',
      'baseAttributes:',
      '  met: 6',
      'registrySource: user',
      '---',
    ].join('\n');

    host = await renderWithPlaygroundHost(
      <>
        <WodOverlayHost />
        <EffortDetailPage />
      </>,
      {
        route: '/effort/new',
        routePath: '/effort/:slug',
      },
    );

    const createBtn = await screen.findByTestId('effort-create-btn');
    const createContent = host.rendered.container.querySelector('.cm-content') as HTMLElement;
    const createView = EditorView.findFromDOM(createContent)!;

    createView.dispatch({
      changes: { from: 0, to: createView.state.doc.length, insert: frontmatterOnly },
    });
    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(host!.getLocation().pathname).toBe(`/effort/${slug}`);
    });

    const editorContainer = await screen.findByTestId(TEST_IDS.EFFORT_DETAIL_NOTEBOOK_EDITOR);
    await waitFor(() => {
      const contentEl = editorContainer.querySelector('.cm-content') as HTMLElement | null;
      expect(contentEl).not.toBeNull();
      expect(contentEl?.getAttribute('contenteditable')).toBe('true');
      expect(editorContainer.querySelector('.cm-frontmatter-preview')).not.toBeNull();
    });

    const contentEl = editorContainer.querySelector('.cm-content') as HTMLElement;
    const previewEl = editorContainer.querySelector('.cm-frontmatter-preview') as HTMLElement;
    expect(contentEl.contains(previewEl)).toBe(false);
    expect(contentEl.querySelectorAll('.cm-line')).toHaveLength(1);
    expect(contentEl.querySelector('.cm-frontmatter-empty-body')?.getAttribute('data-placeholder')).toBeTruthy();

    const detailView = EditorView.findFromDOM(contentEl)!;
    expect(detailView.state.readOnly).toBe(false);
    expect(detailView.state.doc.toString().endsWith('\n\n')).toBe(true);

    // Focusing the editor body rescues caret out of frontmatter onto the trailing editable line
    contentEl.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
    expect(detailView.state.selection.main.head).toBe(detailView.state.doc.length);

    // Typing at the rescued caret appends body prose cleanly without corrupting YAML
    const insertAt = detailView.state.selection.main.head;
    detailView.dispatch({
      changes: { from: insertAt, insert: 'Typed empty-body cues' },
      selection: { anchor: insertAt + 'Typed empty-body cues'.length },
    });
    expect(detailView.state.doc.toString()).toContain('---\n\nTyped empty-body cues');
    expect(contentEl.querySelector('.cm-frontmatter-empty-body')).toBeNull();
  });
});

