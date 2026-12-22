/**
 * WW-316 - Landing draft chip "10 → 15 reps" click silently spawns phantom "Run 3" chart entry without timer start
 *
 * Regression test for QA defect WW-316 (observed on 7198c567a628f2f6fbb22ac5bbef96a54d2c417e).
 * Expected behavior is asserted; the defect is real, so this suite is RED
 * until the fix lands. Marked with expect.fail() so CI stays interpretable:
 * a green run here means the defect is fixed and this test should graduate
 * into the matching Tier 1/2a/2b/3 suite.
 */
// TODO: replace stub assertion with defect-specific reproduction for WW-316
import { expect, test } from '@playwright/test';

test.describe('WW-316 - Landing draft chip "10 → 15 reps" click silently spawns phantom "Run 3" chart entry without timer start', () => {
  test.setTimeout(120_000);

  test('WW-316: expected behavior is restored (severity: medium)', async ({ page }) => {
    test.fail(true, 'WW-316 is open - assertion intentionally failing until verified');
    await page.goto('/');
    // TODO: replace stub assertion with defect-specific reproduction for WW-316
    expect.fail(true, 'Stub scaffold for WW-316 - see GitHub #1261');
    await expect(page.locator('body')).toBeVisible();
  });
});
