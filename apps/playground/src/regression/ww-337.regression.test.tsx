import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { TEST_IDS } from '@/lib/testIds';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { FeedDetailPage, prepareFeedReadmeForDisplay } from '../../app/pages/FeedDetailPage';

describe('WW-337: FeedDetailPage deduplicates h2 "Notebooks" headings', () => {
  let host: PlaygroundRenderResult | null = null;

  afterEach(async () => {
    vi.restoreAllMocks();
    cleanup();
    if (host) {
      await host.cleanup();
      host = null;
    }
  });

  it('strips a redundant ## Notebooks section while preserving surrounding README sections', () => {
    const markdown = [
      '# Sport CrossFit',
      '',
      'Community benchmark workouts.',
      '',
      '## Notebooks',
      '',
      '- CrossFit Games 2007 (12 notes)',
      '',
      '## License',
      '',
      'CC-BY-4.0',
    ].join('\n');

    const cleaned = prepareFeedReadmeForDisplay(markdown, 'Sport CrossFit', {
      stripNotebooksSection: true,
    });
    expect(cleaned).toContain('Community benchmark workouts.');
    expect(cleaned).not.toContain('## Notebooks');
    expect(cleaned).toContain('## License');
    expect(cleaned).toContain('CC-BY-4.0');
  });

  it('renders only a single h2 "Notebooks" heading when the feed README also contains "## Notebooks"', async () => {
    const readmeMarkdown = [
      '# Sport CrossFit',
      '',
      'Community benchmark workouts.',
      '',
      '## Notebooks',
      '',
      '- CrossFit Games 2007 (12 notes)',
    ].join('\n');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('README.md')) {
          return new Response(readmeMarkdown, {
            status: 200,
            headers: { 'Content-Type': 'text/markdown' },
          });
        }
        return new Response('Not found', { status: 404 });
      }),
    );

    host = await renderWithPlaygroundHost(
      <FeedDetailPage
        feedSlug="sport-crossfit"
        deps={{
          probeFeedManifest: async () => ({
            normalizedUrl: 'https://example.test/sport-crossfit/',
            manifestUrl: 'https://example.test/sport-crossfit/manifest.json',
            manifest: {
              id: 'sport-crossfit',
              version: 1,
              schemaVersion: 1,
              generatedAt: '2026-12-27T00:00:00Z',
              title: 'Sport CrossFit',
              readmePath: 'README.md',
              chunks: [],
              notebooks: [
                {
                  notebookId: 'notebook.crossfit-games-2007',
                  label: 'CrossFit Games 2007',
                  count: 12,
                },
              ],
            },
          } as never),
        }}
      />,
      {
        route: '/feed/sport-crossfit',
        routePath: '/feed/:slug',
      },
    );

    await screen.findByTestId(TEST_IDS.FEED_DETAIL_README);

    const notebooksHeadings = host.rendered.container.querySelectorAll('h2');
    const matching = Array.from(notebooksHeadings).filter(
      (el) => el.textContent?.trim().toLowerCase() === 'notebooks',
    );
    expect(matching).toHaveLength(1);
  });
});
