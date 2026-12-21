import { expect, type Locator, type Page } from '@playwright/test';
import { TEST_IDS } from '../contracts/TestIdContract';

export async function openL3Surface(page: Page): Promise<Locator> {
  const inlineRail = page.getByTestId(TEST_IDS.L3_INLINE_RAIL);
  const desktopTrigger = page.getByTestId('l3-drawer-trigger');
  const mobileOverflow = page.getByTestId(TEST_IDS.ACTIONS_OVERFLOW);

  // Wait for an L3 surface or trigger to mount after client-side navigation/hydration
  // before falling back to document body.
  await inlineRail
    .or(desktopTrigger)
    .or(mobileOverflow)
    .first()
    .waitFor({ state: 'visible', timeout: 10_000 })
    .catch(() => {});

  if (await inlineRail.isVisible().catch(() => false)) {
    return inlineRail;
  }
  if (await desktopTrigger.isVisible().catch(() => false)) {
    const drawer = page.getByTestId(TEST_IDS.L3_RIGHT_DRAWER);
    if (!(await drawer.isVisible().catch(() => false))) {
      await desktopTrigger.click();
    }
    await expect(drawer).toBeVisible({ timeout: 5_000 });
    return drawer;
  }
  if (await mobileOverflow.isVisible().catch(() => false)) {
    const sheet = page.getByTestId(TEST_IDS.ACTIONS_SHEET_L3);
    if (!(await sheet.isVisible().catch(() => false))) {
      await mobileOverflow.click();
    }
    await expect(sheet).toBeVisible({ timeout: 5_000 });
    return sheet;
  }
  return page.locator('body');
}

export async function openL3Action(page: Page, locator: Locator): Promise<void> {
  if (await locator.isVisible().catch(() => false)) return;
  const surface = await openL3Surface(page);
  if (await locator.isVisible().catch(() => false)) return;
  let guard = 10;
  while (guard-- > 0) {
    const nextClosed = surface.locator('details:not([open]) > summary').first();
    if (!(await nextClosed.isVisible().catch(() => false))) break;
    await nextClosed.click();
    if (await locator.isVisible().catch(() => false)) return;
  }
}
