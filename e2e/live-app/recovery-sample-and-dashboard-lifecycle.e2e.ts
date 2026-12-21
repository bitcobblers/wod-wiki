// spec: e2e/specs/analytics/recovery-sample-and-dashboard-lifecycle.md
import { test, expect, TEST_IDS, openL3Action } from '../fixtures/playgroundActor';

test.describe('ANL-05 — Recovery Sample Coverage, Precision & User Dashboard Deletion', () => {
  test('[ANL-05.01] Scenario 1: sample data populates Recovery & Readiness and hides contradictory empty-range record counts', async ({
    app,
  }) => {
    const { page } = app;
    const isMobile = (page.viewportSize()?.width ?? 1280) <= 480;
    if (!isMobile) {
      await page.setViewportSize({ width: 1280, height: 850 });
    }
    await app.goto('/dashboards?q=avg%3Acalc.readiness%7B%7D+by+%7Bday%7D');

    // Wait for sample-data status control to mount so we never race async hydration
    const sampleBtn = page.getByRole('button', { name: /Load sample data/i });
    const purgeBtn = page.getByRole('button', { name: /Purge sample data/i });
    await expect(sampleBtn.or(purgeBtn)).toBeVisible({ timeout: 20_000 });
    if ((await purgeBtn.count()) === 0) {
      await expect(page.getByText(/adds \d+ sample notes and \d+ sessions to your local vault/i)).toBeVisible();
      await sampleBtn.click();
      await expect(purgeBtn).toBeVisible({
        timeout: 30_000,
      });
      await expect(
        page.locator('[data-slot="toast-description"]').filter({ hasText: /Added \d+ sample notes? and \d+ sessions?/i }).first(),
      ).toBeVisible({
        timeout: 10_000,
      });
    }

    // WW-028: Recovery & Readiness renders real charts with sample data
    await app.goto('/dashboard/recovery-readiness');
    if (isMobile) {
      await expect(page.getByLabel('Breadcrumb')).toContainText(/Recovery & Readiness/i);
    } else {
      await expect(page.getByRole('heading', { name: /Recovery & Readiness/i }).first()).toBeVisible();
    }
    await expect(page.getByRole('heading', { name: /Readiness today/i }).first()).toBeVisible();
    // Wait for widget queries to settle and confirm widgets no longer all show "No data for this range."
    await expect
      .poll(
        async () => {
          const emptyCount = await page.getByText('No data for this range.').count();
          return emptyCount;
        },
        { timeout: 20_000 },
      )
      .toBeLessThan(3);

    // Prebuilt dashboard must not expose Delete or Rename controls
    await expect(page.getByTestId(TEST_IDS.DELETE_DASHBOARD_BUTTON)).toHaveCount(0);
    await expect(page.getByTestId(TEST_IDS.DASHBOARD_HEADER_RENAME_BTN)).toHaveCount(0);
    await expect(page.getByTestId(TEST_IDS.L3_DASHBOARD_RENAME)).toHaveCount(0);
    await expect(page.getByTestId(TEST_IDS.RENAME_DASHBOARD_BUTTON)).toHaveCount(0);
    if (isMobile) {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, 'no horizontal overflow on /dashboard/recovery-readiness at 375px').toBeLessThanOrEqual(0);
    }

    // WW-029: Empty-range query in explorer hides contradictory records-toggle
    await app.goto('/dashboards?q=sum%3AtotalVolume%7Beffort%3Anonexistent-effort-xyz%7D+by+%7Bweek%7D');
    await expect(page.getByText('No data for this range.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('records-toggle')).toHaveCount(0);

    app.assertCleanConsole();
  });

  test('[ANL-05.02] Scenario 2: user-created dashboard saves only requested widget (WW-243), renames across reload (WW-254), deletes cleanly, and /notes has no stuck Loading more', async ({
    app,
  }) => {
    const { page } = app;
    const isMobile = (page.viewportSize()?.width ?? 1280) <= 480;
    if (!isMobile) {
      await page.setViewportSize({ width: 1280, height: 850 });
    }
    await app.goto('/dashboards?q=sum%3AtotalVolume%7B%7D+by+%7Bweek%7D');

    // Save widget into a new user dashboard (2-step flow: shape widget -> choose board)
    await page.getByTestId('save-query').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/^Title$/i).fill('QA Disposable Volume Widget');
    await dialog.getByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT).click();
    await dialog.getByTestId(TEST_IDS.DASHBOARD_DEST_NEW).click();
    await dialog.getByTestId(TEST_IDS.ADD_DASHBOARD_NEW_TITLE).fill('QA Disposable Volume Board');
    await dialog.getByTestId(TEST_IDS.WIDGET_COMPOSER_APPLY).click();

    await expect(page).toHaveURL(/\/dashboard\//, { timeout: 15_000 });

    // WW-243: only the saved widget is rendered — zero unrequested Weekly Trend
    await expect(page.getByText('QA Disposable Volume Widget').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Weekly Trend')).toHaveCount(0);

    // WW-254: enter Edit mode, rename dashboard, and verify persistence across reload
    const editBtn = page.getByTestId(TEST_IDS.DASHBOARD_EDIT_TOGGLE);
    await openL3Action(page, editBtn);
    await expect(editBtn).toBeVisible({ timeout: 10_000 });
    await editBtn.click();
    if (isMobile) {
      await page.keyboard.press('Escape');
    }

    const renameBtn = page.getByTestId(TEST_IDS.RENAME_DASHBOARD_BUTTON);
    await expect(renameBtn).toBeVisible();
    await renameBtn.click();

    const renameInput = page.getByTestId(TEST_IDS.DASHBOARD_RENAME_INPUT);
    await expect(renameInput).toBeVisible();
    await renameInput.fill('QA Renamed Volume Board');
    await page.getByTestId(TEST_IDS.DASHBOARD_RENAME_SUBMIT).click();

    await expect(page).toHaveURL(/\/dashboard\/qa-renamed-volume-board/, { timeout: 15_000 });

    await page.reload();
    if (isMobile) {
      await expect(page.getByLabel('Breadcrumb')).toContainText(/qa[ -]renamed[ -]volume[ -]board/i, { timeout: 15_000 });
    } else {
      await expect(page.getByRole('heading', { level: 1, name: /QA Renamed Volume Board/i }).first()).toBeVisible({
        timeout: 15_000,
      });
    }
    await expect(page.getByText('QA Disposable Volume Widget').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Weekly Trend')).toHaveCount(0);

    // Re-enter Edit mode after reload and delete user-created dashboard (analytics finding #7)
    const editBtnAfterReload = page.getByTestId(TEST_IDS.DASHBOARD_EDIT_TOGGLE);
    await openL3Action(page, editBtnAfterReload);
    await expect(editBtnAfterReload).toBeVisible({ timeout: 10_000 });
    await editBtnAfterReload.click();
    if (isMobile) {
      await page.keyboard.press('Escape');
    }
    const deleteBtn = page.getByTestId(TEST_IDS.DELETE_DASHBOARD_BUTTON);
    await expect(deleteBtn).toBeVisible();
    await deleteBtn.click();

    const confirmBtn = page.getByTestId(TEST_IDS.CONFIRM_DELETE_DASHBOARD);
    await expect(confirmBtn).toBeVisible();
    await confirmBtn.click();

    await expect(page).toHaveURL(/\/dashboards$/, { timeout: 15_000 });

    // WW-023 + analytics finding #4: /notes settles without any "Loading more" text visible
    await app.goto('/notes');
    await expect(page.locator('main').first()).toHaveAttribute('data-agent-status', 'ready', {
      timeout: 15_000,
    });
    const bodyText = await page.locator('main').first().innerText();
    expect(bodyText).not.toMatch(/Loading more/i);

    app.assertCleanConsole();
  });
});
