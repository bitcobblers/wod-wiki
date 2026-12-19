import { describe, expect, it } from 'bun:test';
import { isIgnoredSpa404ConsoleMessage, SPA_404_CONSOLE_TEXT } from './console-filters';

const SPA_404_TEXT = 'Failed to load resource: the server responded with a status of 404 ()';
const SPA_404_TEXT_NOT_FOUND =
  'Failed to load resource: the server responded with a status of 404 (Not Found)';

describe('isIgnoredSpa404ConsoleMessage (console-filters)', () => {
  it('is inert unless E2E_ALLOW_SPA_404 is exactly "1"', () => {
    const env = { E2E_ALLOW_SPA_404: '0' };
    expect(isIgnoredSpa404ConsoleMessage(SPA_404_TEXT, 'https://app.test/journal', env)).toBe(false);
    expect(isIgnoredSpa404ConsoleMessage(SPA_404_TEXT, 'https://app.test/journal', {})).toBe(false);
    expect(
      isIgnoredSpa404ConsoleMessage(SPA_404_TEXT, 'https://app.test/journal', {
        E2E_ALLOW_SPA_404: '1',
      }),
    ).toBe(true);
  });

  it('ignores SPA route-navigation 404s on non-asset paths when enabled', () => {
    const env = { E2E_ALLOW_SPA_404: '1' };
    expect(isIgnoredSpa404ConsoleMessage(SPA_404_TEXT, 'https://app.test/journal', env)).toBe(true);
    expect(isIgnoredSpa404ConsoleMessage(SPA_404_TEXT, 'https://app.test/notebook/x/y', env)).toBe(
      true,
    );
  });

  it('still records 404s for static assets when enabled', () => {
    const env = { E2E_ALLOW_SPA_404: '1' };
    expect(isIgnoredSpa404ConsoleMessage(SPA_404_TEXT, 'https://app.test/assets/app.js', env)).toBe(
      false,
    );
    expect(isIgnoredSpa404ConsoleMessage(SPA_404_TEXT, 'https://app.test/logo.svg', env)).toBe(
      false,
    );
    expect(
      isIgnoredSpa404ConsoleMessage(SPA_404_TEXT, 'https://app.test/fonts/inter.woff2', env),
    ).toBe(false);
  });

  it('only matches the exact bare-404 Chromium console text', () => {
    const env = { E2E_ALLOW_SPA_404: '1' };
    expect(
      isIgnoredSpa404ConsoleMessage(SPA_404_TEXT_NOT_FOUND, 'https://app.test/journal', env),
    ).toBe(false);
    expect(isIgnoredSpa404ConsoleMessage('some other error', 'https://app.test/journal', env)).toBe(
      false,
    );
  });

  it('treats unparseable location URLs as real errors when enabled', () => {
    const env = { E2E_ALLOW_SPA_404: '1' };
    expect(isIgnoredSpa404ConsoleMessage(SPA_404_TEXT, 'not a url', env)).toBe(false);
  });

  it('defaults to the real process.env when no env argument is passed', () => {
    const previous = process.env.E2E_ALLOW_SPA_404;
    process.env.E2E_ALLOW_SPA_404 = '1';
    try {
      expect(isIgnoredSpa404ConsoleMessage(SPA_404_TEXT, 'https://app.test/journal')).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.E2E_ALLOW_SPA_404;
      else process.env.E2E_ALLOW_SPA_404 = previous;
    }
  });

  it('exports the canonical SPA 404 console text constant', () => {
    expect(SPA_404_CONSOLE_TEXT).toBe(SPA_404_TEXT);
  });
});
