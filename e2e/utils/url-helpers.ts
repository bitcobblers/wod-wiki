import { config as loadDotenv } from 'dotenv';
import { resolve } from 'path';

// Mirror the playwright configs: load machine-local overrides so HTTPS_CERT /
// HTTPS_HOST are visible when specs resolve their own base URLs.
loadDotenv({ path: resolve(import.meta.dirname, '../../.env.local'), override: true });

/**
 * Base URL for the app under test.
 *  1. E2E_APP_URL — explicit override (any environment)
 *  2. CI — S3 + CloudFront `main` preview origin (main.preview.wod.wiki,
 *     deployed by .github/workflows/main.yml). Production https://wod.wiki is
 *     GitHub Pages, which rate-limits parallel Playwright workers with HTTP 429.
 *  3. local — Vite dev server on :5173 (mirrors playwright.journal.config.ts)
 */
export function appBaseURL(env: NodeJS.ProcessEnv = process.env): string {
  if (env.E2E_APP_URL) return env.E2E_APP_URL;
  if (env.CI) return 'https://main.preview.wod.wiki';
  const httpsHost = env.HTTPS_HOST;
  return httpsHost ? `https://${httpsHost}:5173` : 'http://localhost:5173';
}
