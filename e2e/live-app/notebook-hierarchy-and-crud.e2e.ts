// spec: e2e/specs/notebooks/notebook-hierarchy-and-crud.md
import { test, expect, TEST_IDS } from '../fixtures/playgroundActor';
import { deleteNoteByRouteId } from '../helpers/wodwikiDb';

// Distinct far-future names so scenarios never collide with real notebooks.
const NB_CRUD = 'Alpine Club 2099';
const NB_CRUD_RENAMED = 'QA Alpine 2099';
const NB_WQL = 'Coastal Runs 2099';

test.describe('Notebook hierarchy and CRUD — /notebooks', () => {
  test.beforeEach(async ({ app }) => {
    // Cards layout is the default surface for /notebooks (Cards / Table only).
    await app.wql.setStreamLayout('/notebooks', 'cards');
  });

  test('[NBK-01.01] the library always shows the built-in notebooks', async ({ app }) => {
    await app.notebooks.openLibrary();

    for (const builtIn of ['Journal', 'Playground']) {
      await app.wql.expectStreamContains(builtIn);
    }
    for (const hiddenSystem of ['Defaults', 'Custom', 'Guides', 'Efforts', 'Equipment', 'Dashboards']) {
      await app.wql.expectStreamExcludes(hiddenSystem);
    }
    app.assertCleanConsole();
  });

  test('[NBK-01.02] a user notebook supports create, rename, acronym breadcrumb fidelity, and delete', async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 1280, height: 900 });

    await app.notebooks.openLibrary();
    await app.notebooks.create(NB_CRUD);
    await expect(page).toHaveURL(/\/notebook\/alpine-club-2099/);

    await app.notebooks.openLibrary();
    // A rename keeps the slug — the slug is the notebook's identity.
    await app.notebooks.rename('alpine-club-2099', NB_CRUD_RENAMED);
    await app.wql.expectStreamContains(NB_CRUD_RENAMED);

    // WW-101: /notebook/:slug heading, navbar breadcrumb (mobile), and member Note < Parent all show QA acronym verbatim across reload
    await app.notebooks.openNotebook('alpine-club-2099');
    await expect(page.getByRole('heading', { level: 1, name: NB_CRUD_RENAMED })).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await app.feeds.waitForReady();
    await expect(page.getByRole('heading', { level: 1, name: NB_CRUD_RENAMED })).toBeVisible({ timeout: 15_000 });

    await page.setViewportSize({ width: 375, height: 812 });
    const breadcrumb = page.locator('nav[aria-label="Breadcrumb"]');
    await expect(breadcrumb).toContainText(NB_CRUD_RENAMED);
    await page.setViewportSize({ width: 1280, height: 900 });

    const memberNoteId = '01950000-0000-7000-8000-000000000801';
    await app.seed.note(
      memberNoteId,
      '# QA Alpine Member WOD\n\n```time\n10 Pull-ups\n```\n',
      { title: 'QA Alpine Member WOD' },
    );
    await app.editor.openNote(memberNoteId);
    await app.notebooks.promoteNote(['notebook/alpine-club-2099']);
    const parentBreadcrumb = page.getByTestId(TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB);
    await expect(parentBreadcrumb).toContainText(NB_CRUD_RENAMED, { timeout: 15_000 });
    await page.keyboard.press('Escape');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await app.feeds.waitForReady();
    await expect(parentBreadcrumb).toBeVisible({ timeout: 15_000 });
    await expect(parentBreadcrumb).toContainText(NB_CRUD_RENAMED);
    await expect(parentBreadcrumb).toHaveAttribute('href', '/notebook/alpine-club-2099');
    await deleteNoteByRouteId(page, memberNoteId);

    await app.notebooks.openLibrary();
    await app.notebooks.delete('alpine-club-2099');
    await app.wql.expectStreamExcludes(NB_CRUD_RENAMED);
    app.assertCleanConsole();
  });

  test('[NBK-01.03] the :notebook{} plane narrows by slug', async ({ app }) => {
    await app.notebooks.openLibrary();
    await app.notebooks.create(NB_WQL);

    await app.wql.queryStream('/notebooks', ':notebook{notebook:coastal-runs-2099}');
    await app.wql.expectStreamContains(NB_WQL);
    // Other notebook containers must not leak into the narrowed plane.
    await app.wql.expectStreamExcludes('Playground');

    // Negation drops Coastal Runs 2099 while other notebook containers remain.
    // Assert on notebook rows directly because StreamQueryBar renders the active
    // `!notebook:coastal-runs-2099` filter pill using the human display title.
    await app.wql.queryStream('/notebooks', ':notebook{!notebook:coastal-runs-2099}');
    await app.wql.expectStreamContains('Playground');
    await expect(
      app.page.getByTestId(TEST_IDS.LIBRARY_ROW_NOTEBOOK).filter({ hasText: NB_WQL }),
    ).toHaveCount(0);

    await app.notebooks.openLibrary();
    await app.notebooks.delete('coastal-runs-2099');
    app.assertCleanConsole();
  });

  test('[NBK-01.04] sidebar Recent section reflects visited notebooks (WW-033)', async ({ app }) => {
    const nbName = 'QA Kettlebell Cycle 2099';
    const nbSlug = 'qa-kettlebell-cycle-2099';
    await app.page.setViewportSize({ width: 1280, height: 850 });

    await app.notebooks.openLibrary();
    await app.notebooks.create(nbName);
    await expect(app.page).toHaveURL(new RegExp(`/notebook/${nbSlug}`));

    await app.notebooks.openLibrary();
    const recent = app.page.getByTestId('conditions-nav-recent');
    await expect(recent).toBeVisible();
    await expect(recent).toContainText(nbName);

    await app.notebooks.delete(nbSlug);
    app.assertCleanConsole();
  });

  test('[NBK-01.05] built-in /notebook/journal allows editing metadata and README while keeping delete disabled (WW-176)', async ({ app }) => {
    const { page } = app;
    const editedTitle = 'Training Log 2099';
    const editedDesc = 'Daily training notes';
    const editedReadme = 'Warm up before every session';

    await page.setViewportSize({ width: 1280, height: 900 });

    try {
      await app.notebooks.openNotebook('journal');
      const header = page.getByTestId(TEST_IDS.NOTEBOOK_LANDING_HEADER);
      await expect(header).toBeVisible({ timeout: 15_000 });
      await expect(header).not.toContainText('Fixed name');
      await expect(page.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_EDIT)).toBeVisible();
      await expect(page.getByTestId(TEST_IDS.NOTEBOOK_README_EDIT_BTN)).toBeVisible();
      await expect(page.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_DELETE)).toHaveCount(0);

      // Edit title and description from /notebook/journal
      await page.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_EDIT).click();
      const dialog = page.locator('[role="dialog"]');
      await dialog.getByPlaceholder('e.g., Morning Routines').fill(editedTitle);
      await dialog.getByPlaceholder('A brief description of this notebook...').fill(editedDesc);
      await dialog.getByRole('button', { name: 'Save' }).click();

      await expect(page).toHaveURL(/\/notebook\/journal$/);
      await expect(page.getByRole('heading', { level: 1, name: editedTitle })).toBeVisible({ timeout: 15_000 });
      await expect(header).toContainText(editedDesc);

      // Edit README inline and wait for the save transaction to commit (editor closes
      // and rendered README note appears) before reloading.
      await page.getByTestId(TEST_IDS.NOTEBOOK_README_EDIT_BTN).click();
      await page.getByTestId(TEST_IDS.NOTEBOOK_README_EDITOR).fill(editedReadme);
      await page.getByTestId(TEST_IDS.NOTEBOOK_README_SAVE_BTN).click();
      await expect(page.getByTestId(TEST_IDS.NOTEBOOK_README_EDITOR)).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByTestId('notebook-readme-note')).toContainText(editedReadme, { timeout: 15_000 });

      await page.reload({ waitUntil: 'domcontentloaded' });
      await app.feeds.waitForReady();
      await expect(page).toHaveURL(/\/notebook\/journal$/);
      await expect(page.getByRole('heading', { level: 1, name: editedTitle })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId(TEST_IDS.NOTEBOOK_LANDING_HEADER)).toContainText(editedDesc);
      await expect(page.getByTestId('notebook-readme-note')).toContainText(editedReadme, { timeout: 15_000 });
      await expect(page.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_DELETE)).toHaveCount(0);

      // Verify /notebooks overflow exposes Edit and omits Delete for journal
      await app.notebooks.openLibrary();
      await app.wql.expectStreamContains(editedTitle);
      const journalRow = page
        .getByTestId(TEST_IDS.LIBRARY_ROW_NOTEBOOK)
        .filter({ has: page.locator('a[href="/notebook/journal"]') })
        .first();
      await journalRow.getByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW).click();
      await expect(page.getByTestId('notebook-edit-journal')).toBeVisible();
      await expect(page.getByTestId('notebook-delete-journal')).toHaveCount(0);
      await page.keyboard.press('Escape');

      // Non-editable built-in /notebook/playground stays immutable with Fixed name
      await app.notebooks.openNotebook('playground');
      const playgroundHeader = page.getByTestId(TEST_IDS.NOTEBOOK_LANDING_HEADER);
      await expect(playgroundHeader).toBeVisible({ timeout: 15_000 });
      await expect(playgroundHeader).toContainText('Fixed name');
      await expect(page.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_EDIT)).toHaveCount(0);
      await expect(page.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_DELETE)).toHaveCount(0);
    } finally {
      // Restore default Journal metadata so subsequent specs see clean built-in state.
      await app.notebooks.openNotebook('journal');
      const editBtn = page.getByTestId(TEST_IDS.NOTEBOOK_DETAIL_EDIT);
      if (await editBtn.isVisible().catch(() => false)) {
        await editBtn.click();
        const restoreDialog = page.locator('[role="dialog"]');
        await restoreDialog.getByPlaceholder('e.g., Morning Routines').fill('Journal');
        await restoreDialog
          .getByPlaceholder('A brief description of this notebook...')
          .fill('Your dated training journal — daily entries and completed sessions.');
        await restoreDialog.getByRole('button', { name: 'Save' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Journal' })).toBeVisible({ timeout: 15_000 });
      }
      const readmeBtn = page.getByTestId(TEST_IDS.NOTEBOOK_README_EDIT_BTN);
      if (await readmeBtn.isVisible().catch(() => false)) {
        await readmeBtn.click();
        await page.getByTestId(TEST_IDS.NOTEBOOK_README_EDITOR).fill('');
        await page.getByTestId(TEST_IDS.NOTEBOOK_README_SAVE_BTN).click();
        await expect(page.getByTestId(TEST_IDS.NOTEBOOK_README_EDITOR)).toHaveCount(0, { timeout: 15_000 });
      }
    }

    app.assertCleanConsole();
  });
});
