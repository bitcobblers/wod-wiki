import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { normalizeMarkdownOrBareScript } from '@bitcobblers/wod-wiki-engine/agent';
import { TEST_IDS } from '@/lib/testIds';
import * as toastModule from '@/hooks/use-toast';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { ensureEditableBodyLine } from '../../hooks/usePropertyNote';
import { EffortDetailPage } from '../EffortDetailPage';

describe('EffortDetailPage — create mode persistence & body prose preservation (WW-090, WW-020, WW-270)', () => {
  let host: PlaygroundRenderResult | null = null;

  afterEach(async () => {
    vi.restoreAllMocks();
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
});
