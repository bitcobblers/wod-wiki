/**
 * Shared console-noise filters used by spec-local `page.on('console', ...)`
 * listeners and the playgroundActor fixture so SPA-route navigation 404s are
 * ignored consistently wherever console errors are asserted empty.
 */

/** Chromium's console text for a resource that returned HTTP 404. */
export const SPA_404_CONSOLE_TEXT = 'Failed to load resource: the server responded with a status of 404 ()';

const STATIC_ASSET_PATHNAME =
  /\.(?:js|mjs|cjs|css|json|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|wasm|md|map)$/i;

/**
 * True when a console error message is a SPA route-navigation 404 on a
 * non-static-asset URL (e.g. `/journal` while the SPA rewrites routes), which
 * preview/static hosts emit during client-side navigation. Static-asset 404s
 * still count as real errors.
 */
export function isIgnoredSpa404ConsoleMessage(
  text: string,
  locationUrl?: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (env.E2E_ALLOW_SPA_404 !== '1') return false;
  if (text !== SPA_404_CONSOLE_TEXT) return false;
  if (locationUrl === undefined) return true;
  try {
    const pathname = new URL(locationUrl).pathname;
    return !STATIC_ASSET_PATHNAME.test(pathname);
  } catch {
    // If URL isn't parseable, treat as a real console error
    return false;
  }
}
