import { test, expect } from '@playwright/test';
import { waitForFeedReady } from '../helpers/feedReadiness';

/**
 * Mobile gate (journal-mobile-375 project): key playground routes render with
 * zero horizontal overflow at a 375px viewport, in forced light theme.
 * Paired WCAG 2.1 A/AA + >= 44x44px touch-target assertions run alongside this
 * file in `e2e/gates/a11y-and-touch.mobile.smoke.e2e.ts`.
 *
 * Scope is deliberate (map #990 acceptance gate): only routes verified clean
 * by the dark-mode/mobile inventory (docs/research/008, H3). Surfaces known
 * broken at phone width get added here by their fix tickets — not before.
 */

const ROUTES = ['/', '/journal', '/notebooks', '/efforts', '/dashboards', '/playground/hello-world'];

// Stable ADR-0014 scenario IDs per route — QA parses these from JUnit output.
const ROUTE_SCENARIO_IDS: Record<string, string> = {
  '/': '[GAT-01.01]',
  '/journal': '[GAT-01.02]',
  '/notebooks': '[GAT-01.03]',
  '/efforts': '[GAT-01.04]',
  '/dashboards': '[GAT-01.05]',
  '/playground/hello-world': '[GAT-01.06]',
};

for (const route of ROUTES) {
  test(`${ROUTE_SCENARIO_IDS[route]} no horizontal overflow at 375px on ${route}`, async ({ page }) => {
    await page.goto(route, { waitUntil: 'domcontentloaded' });

    // Pre-paint boot (#999) ran before React mounted
    await expect(page.locator('html[data-theme-boot="1"]')).toHaveCount(1);
    // Seed-dependent routes must finish importing before layout is measured.
    await waitForFeedReady(page);
    await expect(page.getByRole('main').first()).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
}
