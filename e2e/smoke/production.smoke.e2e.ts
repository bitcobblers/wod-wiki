import { test, expect, type Page } from '@playwright/test';
import { openL3Action } from '../helpers/l3Actions';
import { appBaseURL } from '../utils/url-helpers';
import { waitForFeedReady } from '../helpers/feedReadiness';
import { seedNote } from '../helpers/wodwikiDb';

/** Pageerror noise filter — production loads third-party/analytics/extension scripts. */
function isCriticalError(message: string): boolean {
  const lower = message.toLowerCase();
  return !lower.includes('extension') &&
    !lower.includes('chrome-extension') &&
    !lower.includes('adblock') &&
    !lower.includes('third-party');
}

/** Navigate to a route, capture pageerrors, and assert it renders without critical errors. */
async function probeRoute(page: Page, path: string): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const response = await page.goto(path, { waitUntil: 'domcontentloaded' });
  expect(
    !response || response.status() < 400,
    `probeRoute(${path}) received HTTP ${response?.status()} ${response?.statusText()} (${response?.url()})`,
  ).toBe(true);
  await waitForFeedReady(page);
  await expect(page.locator('main, [role="main"]').first()).toBeVisible();
  expect(errors.filter(isCriticalError)).toHaveLength(0);
}

test.describe(`App Smoketests — ${appBaseURL()}`, () => {
  test('[SMK-01.01] homepage loads and renders title', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Check that we have the main app container
    const app = page.locator('#root, body > div').first();
    await expect(app).toBeVisible();

    // Check for Wod.Wiki branding
    const title = await page.title();
    expect(title).toContain('Wod.Wiki');

    // Take a screenshot for visual verification
    await page.screenshot({ path: 'e2e/screenshots/smoke-homepage.png', fullPage: false });
  });

  test('[SMK-01.02] can navigate to journal page', async ({ page }) => {
    // Navigate to today's journal entry
    const today = new Date().toISOString().split('T')[0];
    await page.goto(`/day/${today}`, { waitUntil: 'domcontentloaded' });

    await waitForFeedReady(page);
    // Date-page contract (JournalDatePage exposes "Add note" in grouped L3
    // actions once the route settles).
    const addNoteBtn = page.getByRole('button', { name: 'Add note', exact: true });
    await openL3Action(page, addNoteBtn);
    await expect(addNoteBtn).toBeVisible({ timeout: 10_000 });

    await page.screenshot({ path: 'e2e/screenshots/smoke-journal.png', fullPage: false });
  });

  test('[SMK-01.03] no console errors on homepage', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto('/', { waitUntil: 'networkidle' });

    // Wait for boot feed sync and main surface render to surface any async boot errors
    await waitForFeedReady(page);
    await expect(page.locator('main, [role="main"]').first()).toBeVisible();

    // Filter out non-critical errors (third-party scripts, etc.)
    const criticalErrors = errors.filter(err => {
      const lower = err.toLowerCase();
      return !lower.includes('extension') &&
             !lower.includes('chrome-extension') &&
             !lower.includes('adblock') &&
             !lower.includes('third-party');
    });

    expect(criticalErrors).toHaveLength(0);
  });

  // ── Deepening (#694): primary routes + a real workout start ───────────────

  test('[SMK-01.04] /efforts loads without critical page errors', async ({ page }) => {
    await probeRoute(page, '/efforts');
    await page.screenshot({ path: 'e2e/screenshots/smoke-efforts.png', fullPage: false });
  });

  test('[SMK-01.05] /feeds loads without critical page errors', async ({ page }) => {
    await probeRoute(page, '/feeds');
    await page.screenshot({ path: 'e2e/screenshots/smoke-feeds.png', fullPage: false });
  });

  test('[SMK-01.06] /page/guide-start loads without critical page errors', async ({ page }) => {
    await probeRoute(page, '/page/guide-start');
    await page.screenshot({ path: 'e2e/screenshots/smoke-syntax-basics.png', fullPage: false });
  });

  test('[SMK-01.07] /dashboards loads without critical page errors', async ({ page }) => {
    await probeRoute(page, '/dashboards');
    await page.screenshot({ path: 'e2e/screenshots/smoke-dashboards.png', fullPage: false });
  });

  test('[SMK-01.08] /notebooks loads without critical page errors', async ({ page }) => {
    await probeRoute(page, '/notebooks');
    await page.screenshot({ path: 'e2e/screenshots/smoke-notebooks.png', fullPage: false });
  });

  test('[SMK-01.09] Fran collection workout starts and mounts the running controls', async ({ page }) => {
    test.setTimeout(90_000); // production network + cold parse
    await page.addInitScript(() => {
      // Suppress the First-Note Wizard so it can't intercept the Play click.
      window.localStorage.setItem('wodwiki.profileInitialized.v1', 'true');
    });
    page.on('dialog', (d) => { void d.accept(); });

    // The workout corpus (crossfit-girls/fran) lives in the wod-wiki-community
    // content repo and is not bundled with the app; seed the note this smoke
    // run exercises straight into IndexedDB.
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await waitForFeedReady(page);
    await seedNote(page, 'crossfit-girls/fran', '# Fran\n\n```time\n0:05 AMRAP\n  5 Thrusters\n  5 Pull Ups\n```\n', { title: 'Fran' });

    await page.goto('/notebook/crossfit-girls/fran', { waitUntil: 'domcontentloaded' });
    await waitForFeedReady(page);
    await expect(page.locator('main').first()).toContainText('Fran');

    // Start the workout via Playwright pointer click so hit-testing is verified.
    const play = page.getByRole('button', { name: 'Play', exact: true }).first();
    await expect(play).toBeVisible({ timeout: 15_000 });
    await play.click();

    await expect(page).toHaveURL(/\/run\/[^/]+/, { timeout: 15_000 });
    await expect(page.getByRole('button', { name: /Stop/i }).first()).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: 'e2e/screenshots/smoke-fran-timer.png', fullPage: false });
  });

  // ── Deep-link cold load (#909): /analytics/* deep links are meant to be
  // shareable (?q= carries the query). GitHub Pages can't rewrite unknown
  // paths to a 200, so the 404.html → sessionStorage → restore fallback is
  // what makes a cold open render. Assert the render (not the HTTP status —
  // that's a Pages limitation, documented in #909).

  test('[SMK-01.10] /dashboards deep link cold-loads and renders (#909)', async ({ page }) => {
    const deepLink = '/dashboards?q=' + encodeURIComponent('sum:totalVolume{}');
    await page.goto(deepLink, { waitUntil: 'domcontentloaded' });
    await waitForFeedReady(page);

    // The SPA fallback restores the deep link and the explorer mounts.
    await expect(page.getByText('Metric Explorer').first()).toBeVisible({ timeout: 5000 });
    await expect(page).toHaveURL(/\/dashboards\?q=/);
    expect(new URL(page.url()).searchParams.get('q')).toBe('sum:totalVolume{}');
  });
});
