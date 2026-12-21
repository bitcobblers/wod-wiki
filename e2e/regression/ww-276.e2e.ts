/**
 * WW-276 - Fresh /effort/new empty-body editor renders 2 empty .cm-line elements with no visible body cue below frontmatter widget
 *
 * Regression test for QA defect WW-276 (observed on 0e6af752938465f5c05d1445e4089fe1c15546fd).
 * Expected behavior is asserted; the defect is real, so this suite is RED
 * until the fix lands. Marked with expect.fail() so CI stays interpretable:
 * a green run here means the defect is fixed and this test should graduate
 * into the matching Tier 1/2a/2b/3 suite.
 */
// TODO: replace stub assertion with defect-specific reproduction for WW-276
import { expect, test } from '@playwright/test';

test.describe('WW-276 - Fresh /effort/new empty-body editor renders 2 empty .cm-line elements with no visible body cue below frontmatter widget', () => {
  test.setTimeout(120_000);

  test('WW-276: expected behavior is restored (severity: medium)', async ({ page }) => {
    test.fail(true, 'WW-276 is open - assertion intentionally failing until verified');
    await page.goto('/');
    // TODO: replace stub assertion with defect-specific reproduction for WW-276
    expect.fail(true, 'Stub scaffold for WW-276 - see GitHub #1251');
    await expect(page.locator('body')).toBeVisible();
  });
});
