import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { appBaseURL } from './url-helpers';

describe('appBaseURL (url-helpers)', () => {
  let savedEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    savedEnv = { ...process.env };
  });

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) delete process.env[key];
    }
    Object.assign(process.env, savedEnv);
  });

  it('honors an explicit E2E_APP_URL override before any other branch', () => {
    expect(
      appBaseURL({ E2E_APP_URL: 'https://staging.example.test', CI: 'true' }),
    ).toBe('https://staging.example.test');
  });

  it('falls back to the S3/CloudFront main preview origin in CI (WW-294)', () => {
    expect(appBaseURL({ CI: 'true' })).toBe('https://main.preview.wod.wiki');
    expect(appBaseURL({ CI: '1' })).toBe('https://main.preview.wod.wiki');
  });

  it('does not treat empty-string CI as truthy', () => {
    expect(appBaseURL({ CI: '' })).toBe('http://localhost:5173');
  });

  it('uses the HTTPS_HOST local dev origin when set outside CI', () => {
    expect(appBaseURL({ HTTPS_HOST: 'tailnet.ts.net' })).toBe('https://tailnet.ts.net:5173');
  });

  it('defaults to the local Vite dev server on :5173', () => {
    expect(appBaseURL({})).toBe('http://localhost:5173');
  });

  it('reads the real process.env when no env argument is passed', () => {
    const previousCi = process.env.CI;
    process.env.CI = 'true';
    try {
      expect(appBaseURL()).toBe('https://main.preview.wod.wiki');
    } finally {
      if (previousCi === undefined) delete process.env.CI;
      else process.env.CI = previousCi;
    }
  });
});
