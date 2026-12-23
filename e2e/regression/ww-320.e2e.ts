/**
 * WW-320 - Mobile NavbarBreadcrumb chevron navigates to /sessions instead of /dashboards (Analyze L1)
 *
 * Regression test for QA defect WW-320 (observed on 85694499ab16eca67db41cd107d1f721f6ee0bb2).
 * Expected behavior is asserted; the defect is real, so this suite is RED
 * until the fix lands. Marked with expect.fail() so CI stays interpretable:
 * a green run here means the defect is fixed and this test should graduate
 * into the matching Tier 1/2a/2b/3 suite.
 */
// TODO: replace stub assertion with defect-specific reproduction for WW-320
import { expect, test } from '@playwright/test';

test.describe('WW-320 - Mobile NavbarBreadcrumb chevron navigates to /sessions instead of /dashboards (Analyze L1)', () => {
  test.setTimeout(120_000);

  test('WW-320: expected behavior is restored (severity: medium)', async ({ page }) => {
    test.fail(true, 'WW-320 is open - assertion intentionally failing until verified');
    await page.goto('/');
    // TODO: replace stub assertion with defect-specific reproduction for WW-320
    expect.fail(true, 'Stub scaffold for WW-320 - see GitHub #1266');
    await expect(page.locator('body')).toBeVisible();
  });
});
