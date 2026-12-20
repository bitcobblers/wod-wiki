// spec: e2e/specs/journal/cold-boot-and-home-tour.md
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../fixtures/playgroundActor';

async function dismissSettledSyncToasts(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        for (const close of await page.locator('[toast-close]').all()) {
          await close.click().catch(() => {});
        }
        return page.locator('[toast-close]').count();
      },
      { timeout: 15_000 },
    )
    .toBe(0);
}

async function expectTouchable(control: Locator): Promise<void> {
  await expect(control).toBeVisible();
  await expect
    .poll(
      () =>
        control.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return (
            rect.width >= 44 &&
            rect.height >= 44 &&
            [
              [rect.x + rect.width / 2, rect.top + 8],
              [rect.x + rect.width / 2, rect.bottom - 8],
              [rect.left + 8, rect.y + rect.height / 2],
              [rect.right - 8, rect.y + rect.height / 2],
            ].every(([x, y]) => element.contains(document.elementFromPoint(x, y)))
          );
        }),
      { message: 'Entire control must meet 44x44px touch target without obscuring overlays' },
    )
    .toBe(true);
}

test.describe('JRN-01 — Cold Boot & Home Tour', () => {
  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 375, height: 812 },
  ]) {
    test(`[JRN-01.01] Home Tour renders hero and interactive 3-phase showcase at ${viewport.width}x${viewport.height}`, async ({
      app,
    }) => {
      test.setTimeout(90_000);
      const { page } = app;
      const chartZeroSizeWarnings: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'warning' && /of chart should be greater than 0/.test(msg.text())) {
          chartZeroSizeWarnings.push(msg.text());
        }
      });
      await page.setViewportSize(viewport);
      await app.goto('/');
      await dismissSettledSyncToasts(page);

      await expect(page.getByTestId('tour-hero')).toBeVisible();
      await expect(page.getByTestId('tour-landing-showcase')).toBeVisible();
      await expect(page.getByTestId('tour-why-video')).toHaveCount(0);
      await expect(page.getByTestId('tour-section-editor')).toHaveCount(0);
      await expect(page.getByTestId('tour-section-insights')).toHaveCount(0);

      if (viewport.width >= 1024) {
        await expect(page.getByTestId('landing-desktop-stage')).toBeVisible();
        await page.getByTestId('landing-pill-markdown').click();
        await expect(page.getByTestId('landing-desktop-carousel')).toBeVisible();
        await page.getByTestId('landing-desktop-carousel-next').click();
        await expect(page.getByTestId('landing-phase-timer-expanded')).toBeVisible();
        await page.getByTestId('landing-collapse-stage').click();
        await expect(page.getByTestId('landing-desktop-carousel')).toHaveCount(0);

        await page.getByTestId('landing-timer-play-pause').click();
        await expect(page.getByTestId('landing-data-record-count')).not.toHaveText(/0 records/);
        await page.getByTestId('landing-timer-next').click();
        await page.getByTestId('landing-timer-play-pause').click();
      } else {
        await expect(page.getByTestId('landing-mobile-stage')).toBeVisible();
        const carousel = page.getByTestId('landing-mobile-carousel');
        const runtimeBar = page.getByTestId('landing-mobile-runtime-bar');
        await expect(carousel).toBeVisible();
        await expect(runtimeBar).toBeVisible();
        await expect(page.getByTestId('landing-mobile-pill-markdown')).toHaveCount(0);

        // Mobile runtime control pill sits below the 3 swipe views in the thumb zone
        const [carouselBox, runtimeBarBox] = await Promise.all([
          carousel.boundingBox(),
          runtimeBar.boundingBox(),
        ]);
        expect(carouselBox).not.toBeNull();
        expect(runtimeBarBox).not.toBeNull();
        expect(runtimeBarBox!.y).toBeGreaterThanOrEqual(carouselBox!.y + carouselBox!.height - 1);

        const primaryBtn = page.getByTestId('landing-mobile-runtime-primary');
        await expectTouchable(primaryBtn);
        await primaryBtn.click();
        await expect(page.getByTestId('landing-data-record-count')).not.toHaveText(/0 records/);
        await primaryBtn.click();
      }

      const zeroBoxes = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('.recharts-responsive-container')).filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width <= 0 || r.height <= 0;
        }).length,
      );
      expect(zeroBoxes, `zero-size chart containers at ${viewport.width}x${viewport.height}`).toBe(0);
      expect(chartZeroSizeWarnings, `zero-size chart warnings at ${viewport.width}x${viewport.height}`).toEqual([]);

      app.assertCleanConsole();
    });
  }

  test('[JRN-01.02] Guides & Reference outline scrolls to the 3-track guide directory, guide routes render, and /legacy preserves ADR-0010 boundary', async ({
    app,
  }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await page.setViewportSize({ width: 1600, height: 1000 });
    await app.goto('/');
    await dismissSettledSyncToasts(page);

    const tocEntry = page.getByRole('button', { name: 'Guides & Reference' });
    await expect(tocEntry).toBeVisible();
    await tocEntry.click();

    const section = page.getByTestId('tour-section-university');
    await expect
      .poll(async () => (await section.boundingBox())?.y ?? Infinity, { timeout: 15_000 })
      .toBeLessThan(250);

    const tracks = section.getByTestId('home-guide-track');
    await expect(tracks).toHaveCount(3);

    const chapterLinks = section.getByTestId('home-guide-link');
    await expect(chapterLinks).toHaveCount(11);
    await expect(chapterLinks.first()).toContainText('First Workout');
    await expect(section.locator('a[href="/page/guide-turso-sync"]').first()).toBeVisible();
    await expect(section.locator('a[href="/page/guide-github-feeds"]').first()).toBeVisible();
    await expect(section.getByTestId('home-guide-syntax-link')).toHaveAttribute('href', '/syntax');

    // No fabricated YouTube placeholders or video lightboxes on `/`
    await expect(section.getByTestId('guide-watch')).toHaveCount(0);
    await expect(page.getByTestId('youtube-lightbox')).toHaveCount(0);

    await app.goto('/page/guide-start');
    await expect(page.getByRole('heading', { name: 'First Workout', exact: true }).first()).toBeVisible();

    await app.goto('/page/guide-turso-sync');
    await expect(page.getByRole('heading', { name: 'Turso Backup & Sync', exact: true }).first()).toBeVisible();

    await app.goto('/page/guide-github-feeds');
    await expect(page.getByRole('heading', { name: 'Publish Feeds on GitHub', exact: true }).first()).toBeVisible();

    // ADR-0010 boundary: /legacy renders the classic playground landing without Home Tour onboarding UI
    await app.goto('/legacy');
    await expect(
      page.getByRole('heading', { name: 'Build and preview widget-driven workout pages.' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Run this example' })).toBeVisible();
    await expect(page.getByText(/Step 1 of \d+/)).toHaveCount(0);
    await expect(page.getByText('Getting started')).toHaveCount(0);

    app.assertCleanConsole();
  });

  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 375, height: 812 },
  ]) {
    test(`[JRN-01.03] Home Tour renders a static feed grid and collapses filters behind a disclosure at ${viewport.width}x${viewport.height}`, async ({
      app,
    }) => {
      test.setTimeout(90_000);
      const { page } = app;
      await page.setViewportSize(viewport);
      await app.goto('/');
      await dismissSettledSyncToasts(page);

      // Static feed grid with zero marquee rows; filters live behind one disclosure.
      await page.getByTestId('tour-jump-section').evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await expect(page.getByTestId('jump-feed-grid')).toBeVisible();
      await expect(page.getByTestId('jump-row-a')).toHaveCount(0);
      await expect(page.getByTestId('jump-row-b')).toHaveCount(0);
      await expect(page.getByTestId('jump-row-mobile')).toHaveCount(0);

      const toggle = page.getByTestId('jump-filters-toggle');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('filter-subscribed-only')).toHaveCount(0);
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByTestId('filter-subscribed-only')).toBeVisible();

      app.assertCleanConsole();
    });
  }

  test('[JRN-01.04] The home route spends the full content width at desktop while app routes keep their measure', async ({
    app,
  }) => {
    test.setTimeout(90_000);
    const { page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    await app.goto('/');
    await dismissSettledSyncToasts(page);

    const heroWidth = await page.getByTestId('tour-hero').evaluate((el) => el.getBoundingClientRect().width);
    const railWidth = await page
      .locator('nav')
      .first()
      .evaluate((el) => el.getBoundingClientRect().width)
      .catch(() => 56);
    expect(heroWidth, 'home content spans the width left of the icon rail').toBeGreaterThan(1440 - railWidth - 8);

    await app.goto('/pages');
    const pagesWidth = await page
      .locator('.flex.flex-1.flex-col.min-w-0')
      .first()
      .evaluate((el) => el.getBoundingClientRect().width)
      .catch(() => 0);
    expect(pagesWidth, 'app routes keep the 984px measure').toBeLessThanOrEqual(984);

    app.assertCleanConsole();
  });

  for (const viewport of [
    { width: 1280, height: 900 },
    { width: 375, height: 812 },
  ]) {
    test(`[JRN-01.05] Home Tour meets WCAG A and AA rules at ${viewport.width}x${viewport.height}`, async ({ app }) => {
      test.setTimeout(90_000);
      const { page } = app;
      await page.setViewportSize(viewport);
      await app.goto('/');
      await expect(page.getByTestId('tour-hero')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      expect(
        results.violations.map(({ id, impact, nodes }) => ({
          id,
          impact,
          nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
        })),
      ).toEqual([]);
      app.assertCleanConsole();
    });
  }
});
