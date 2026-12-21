import { test, expect, type Page } from '@playwright/test';

/**
 * Mobile gate (storybook-mobile-375 project): flagship stories render with
 * zero horizontal overflow at a 375px viewport.
 *
 * Originally scoped to stories verified clean by the dark-mode/mobile
 * inventory (docs/research/008); the workbench stories joined in #997 once
 * the Session Outputs Table grew its Card List below sm. Surfaces known
 * broken at phone width get added here by their fix tickets — not before.
 */

async function renderedContent(page: Page) {
  return (await page.locator('body').innerText()).trim().length;
}


const STORIES = [
  '3-organisms-analytics-wql-wql-composer--workbench',
  '3-organisms-analytics-wql-wql-example-gallery--bar-section',
  '3-organisms-analytics-wql-wql-example-gallery--table-section',
  '3-organisms-analytics-wql-wql-example-gallery--value-section',
  // Workbench story — covered since #997: the Session Outputs Table renders
  // its Card List below sm, so this previously-overflowing story holds.
  '6-engine-workbench-language-workbench--runtime-pipeline-tour',
  '3-organisms-editor-authoring-noteeditor--universal-note-editor',
  // rows cards (inventory 008 measured 815px cards / 472px overflow here),
  // and GalleryCardView roots carry min-w-0 against grid blowout.
  '3-organisms-analytics-wql-wql-example-gallery--rows-find-section',
  // Timer surfaces — Minimal tier is the 375px-first surface; the viewport
  // fills cleanly without overflow.
  '3-organisms-timer-cast-timer-surfaces--minimal-rest',
  '3-organisms-timer-cast-timer-surfaces--minimal-prompts',
];

/**
 * Guard story navigation against uncaught page errors (#1245): any
 * `pageerror` in the deployed Storybook artifact is a shipped regression.
 */
async function gotoStoryWithoutPageErrors(page: Page, url: string) {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(url, { waitUntil: 'networkidle' });
  return {
    async assertClean() {
      expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    },
  };
}

for (const storyId of STORIES) {
  test(`${storyId} has no horizontal overflow at 375px`, async ({ page }) => {
    const story = await gotoStoryWithoutPageErrors(page, `/iframe.html?id=${storyId}&viewMode=story`);

    await expect.poll(() => renderedContent(page), { timeout: 15_000 }).toBeGreaterThan(30);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    await story.assertClean();
  });
}

test('3-organisms-editor-authoring-noteeditor--universal-note-editor completion menu uses 48px coarse-pointer touch targets at 375px', async ({ page }) => {
  const story = await gotoStoryWithoutPageErrors(
    page,
    '/iframe.html?id=3-organisms-editor-authoring-noteeditor--universal-note-editor&viewMode=story',
  );
  const host = page.getByTestId('note-editor-host');
  await expect(host.locator('.cm-content')).toBeVisible({ timeout: 15_000 });

  await host.locator('.cm-line').first().click();
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="note-editor-host"]') as unknown as {
      __codemirrorView?: {
        state: { doc: { line: (n: number) => { from: number; to: number } } };
        dispatch: (tr: { changes: { from: number; to: number; insert: string }; selection: { anchor: number } }) => void;
        focus: () => void;
      };
    };
    const view = el?.__codemirrorView;
    if (!view) throw new Error('note editor view not found');
    const line = view.state.doc.line(23);
    view.dispatch({ changes: { from: line.from, to: line.to, insert: '' }, selection: { anchor: line.from } });
    view.focus();
  });
  await page.keyboard.type('circ');
  const menu = page.locator('.cm-tooltip-autocomplete');
  await expect(menu).toBeVisible();
  await expect
    .poll(() => menu.locator('li').first().evaluate((row) => getComputedStyle(row).minHeight))
    .toBe('48px');
  await story.assertClean();
});
