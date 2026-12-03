import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { TEST_IDS } from '@/lib/testIds';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { encodeZip } from '../services/encodeZip';
import { JournalZipLoadPage } from './JournalZipLoadPage';

describe('JournalZipLoadPage — intake validation & lifecycle (WW-161)', () => {
  let host: PlaygroundRenderResult | null = null;

  afterEach(async () => {
    cleanup();
    if (host) {
      await host.cleanup();
      host = null;
    }
  });

  it('WW-161: rejects invalid ?zip= bundle, renders error alert with Back to Journal, settles ready, and creates 0 notes', async () => {
    host = await renderWithPlaygroundHost(<JournalZipLoadPage />, {
      route: '/load/journal?zip=Invalid',
      routePath: '/load/journal/:date?',
      searchParams: { zip: 'Invalid' },
    });

    const errorAlert = await screen.findByTestId(TEST_IDS.JOURNAL_ZIP_ERROR);
    expect(errorAlert.getAttribute('role')).toBe('alert');
    expect(errorAlert.textContent).toContain('Failed to decode the journal entry');

    const main = host.rendered.container.querySelector('main');
    expect(main).not.toBeNull();
    expect(main!.getAttribute('data-agent-status')).toBe('ready');
    expect(host.readAgentViewState().status).toBe('ready');
    expect(host.getLocation().pathname).toBe('/load/journal');
    expect((await host.storageService.getAllNotes()).length).toBe(0);

    const backBtn = screen.getByRole('button', { name: 'Back to Journal' });
    fireEvent.click(backBtn);
    await waitFor(() => {
      expect(host!.getLocation().pathname).toBe('/journal');
    });
  });

  it('decodes a valid gzip ?zip= bundle and creates a single journal note without duplication', async () => {
    const encoded = await encodeZip('# Valid Zip\n\n```time\n10:00 AMRAP\n```\n');
    host = await renderWithPlaygroundHost(<JournalZipLoadPage />, {
      route: `/load/journal/2099-08-19?zip=${encoded}`,
      routePath: '/load/journal/:date?',
      searchParams: { zip: encoded },
    });

    await waitFor(() => {
      expect(host!.getLocation().pathname).toMatch(/^\/note\//);
    });

    const notes = await host.storageService.getAllNotes();
    expect(notes).toHaveLength(1);
    expect(notes[0]!.rawContent).toContain('# Valid Zip');
  });
});
