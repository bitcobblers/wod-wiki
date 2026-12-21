import { test, expect } from '@playwright/test';

/**
 * Deployed-Storybook smoke: proves the artifact this pipeline just shipped
 * boots and renders the flagship workbench stories with live widget content.
 *
 * Runs against STORYBOOK_URL (set by playwright.storybook.config.ts):
 *  - main pushes → https://story.wod.wiki
 *  - PR pushes   → https://<slug>.story.wod.wiki
 *
 * Story IDs are pinned against the build's index.json — the manager-only
 * viewport here; mobile (375px) and dark-theme passes live in
 * storybook.mobile/dark.smoke.e2e.ts.
 *
 * Unit-level interaction coverage lives in apps/storybook tests
 * (vitest browser mode); this suite is the deployed-artifact gate.
 */

function storyUrl(storyId: string) {
  return `/iframe.html?id=${storyId}&viewMode=story`;
}

/**
 * Guard every story navigation against uncaught page errors (#1245): stories
 * boot into the deployed Storybook artifact, so any `pageerror` is a shipped
 * regression, not test noise.
 */
async function gotoStoryWithoutPageErrors(page: import('@playwright/test').Page, url: string) {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return {
    async assertClean() {
      await expect
        .poll(() => pageErrors.length, { timeout: 15_000, message: `Uncaught page errors:\n${pageErrors.join('\n')}` })
        .toBe(0);
    },
  };
}

test('Storybook manager loads', async ({ page }) => {
  const story = await gotoStoryWithoutPageErrors(page, '/');
  await expect(page).toHaveTitle(/storybook/i);
  await story.assertClean();
});

test('Language Workbench story renders live parse and wall clock panel', async ({ page }) => {
  const story = await gotoStoryWithoutPageErrors(page, storyUrl('6-engine-workbench-language-workbench--interactive-scratchpad'));

  // Compiled statements strip and wall clock panel render on workbench boot
  await expect(page.getByTestId('statement-strip')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('panel-wallclock')).toBeVisible({ timeout: 15_000 });
  await story.assertClean();
});

test('WQL Example Gallery story renders widgets', async ({ page }) => {
  const story = await gotoStoryWithoutPageErrors(page, storyUrl('3-organisms-analytics-wql-wql-example-gallery--value-section'));
  // Live gallery renders titled card over corpus QueryResult data
  await expect(page.locator('text=Average sleep').first()).toBeVisible({ timeout: 15_000 });
  await story.assertClean();
});

test('WQL Composer story renders clauses', async ({ page }) => {
  const story = await gotoStoryWithoutPageErrors(page, storyUrl('3-organisms-analytics-wql-wql-composer--workbench'));
  await expect(page.locator('[data-testid="wql-composer"], .wql-composer').first()).toBeVisible({ timeout: 15_000 });
  await story.assertClean();
});

test('Timer Surfaces stories render the Minimal and General tiers', async ({ page }) => {
  const minimal = await gotoStoryWithoutPageErrors(page, storyUrl('3-organisms-timer-cast-timer-surfaces--minimal-rest'));
  await expect(page.getByTestId('timer-status-strip')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('timer')).toBeVisible();
  await minimal.assertClean();

  const general = await gotoStoryWithoutPageErrors(page, storyUrl('3-organisms-timer-cast-timer-surfaces--general-tv'));
  await expect(page.getByText('Helen')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('timer-up-next-caption')).toBeVisible();
  await general.assertClean();
});

test('Timer Surfaces prompt-row variant renders', async ({ page }) => {
  // Live-metric prompt slot renders above the hero.
  const story = await gotoStoryWithoutPageErrors(page, storyUrl('3-organisms-timer-cast-timer-surfaces--general-prompts'));
  await expect(page.getByTestId('prompts-fixture')).toBeVisible({ timeout: 15_000 });
  await story.assertClean();
});
