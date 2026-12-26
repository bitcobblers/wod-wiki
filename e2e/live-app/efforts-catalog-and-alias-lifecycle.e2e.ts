// spec: e2e/specs/properties/efforts-catalog-and-alias-lifecycle.md
import { test, expect, TEST_IDS, openL3Action } from '../fixtures/playgroundActor';

function buildCustomEffortYaml(slug: string, label: string, body: string): string {
  return [
    '---',
    `id: effort-user-${slug}`,
    `slug: ${slug}`,
    `label: "${label}"`,
    'aliases:',
    `  - ${slug}`,
    'baseAttributes:',
    '  met: 7.5',
    '  discipline: strength',
    '  intensityTier: moderate',
    'registrySource: user',
    '---',
    body,
    '',
  ].join('\n');
}

test.describe('PRP-01 — Efforts Catalog & Alias Lifecycle', () => {
  test('[PRP-01.01] Scenario 1: filters /efforts across text, discipline, and origin WQL predicates and opens detail', async ({
    app,
  }) => {
    await app.page.setViewportSize({ width: 1280, height: 900 });
    await app.seed.bundledEfforts();

    const efforts = await app.properties.openEffort();
    await efforts.waitForCatalogLoaded();

    await expect(app.page.getByTestId(TEST_IDS.STREAM_QUERY_BAR)).toBeVisible();
    await expect(app.page.getByTestId(TEST_IDS.STREAM_VIEW_POPOVER_TRIGGER)).toBeVisible();
    await expect(efforts.effortRow('burpee')).toBeVisible();
    await expect(efforts.effortRow('rowing')).toBeVisible();
    await expect.poll(() => efforts.effortRows().count(), { timeout: 15_000 }).toBeGreaterThan(10);

    // Text filter matches the burpee family while excluding unrelated movements
    await app.wql.fillStreamQueryBar(':effort{text:burpee}');
    await expect(efforts.effortRow('burpee')).toBeVisible();
    await expect(efforts.effortRow('burpee-pull-up')).toBeVisible();
    await expect(efforts.effortRow('rowing')).toHaveCount(0);

    // Discipline filter isolates kettlebell movements
    await app.wql.fillStreamQueryBar(':effort{discipline:kettlebell}');
    await expect(efforts.effortRow('kettlebell-swing')).toBeVisible();
    await expect(efforts.effortRow('burpee')).toHaveCount(0);

    // Unmatched query renders explicit stream empty state
    await app.wql.fillStreamQueryBar(':effort{text:xyznonexistent}');
    await expect(efforts.emptyState()).toBeVisible();
    await expect(app.page.getByText(/No efforts match/i)).toBeVisible();

    // Bundled origin filter restores bundled movements and navigates on row click
    await app.wql.fillStreamQueryBar(':effort{origin:bundled}');
    await expect(efforts.effortRow('rowing')).toBeVisible();
    await efforts.clickEffortRow('burpee');
    await expect(app.page).toHaveURL(/\/effort\/burpee$/);
    await expect(efforts.detailLabel()).toHaveText('Burpee');

    app.assertCleanConsole();
  });

  test('[PRP-01.02] Scenario 2: bundled Effort detail renders frontmatter Metrics, alias chips, and seeded Markdown prose', async ({
    app,
  }) => {
    await app.page.setViewportSize({ width: 1280, height: 900 });
    await app.seed.bundledEfforts();

    const rowing = await app.properties.openEffort('rowing');
    await expect(rowing.detailRoot()).toBeVisible();
    await expect(rowing.detailLabel()).toHaveText('Rowing');
    await expect(rowing.detailSource()).toHaveText('Bundled');
    await openL3Action(app.page, rowing.cloneButton());
    await expect(rowing.cloneButton()).toBeVisible();
    await expect(rowing.editButton()).toHaveCount(0);
    await app.page.keyboard.press('Escape');

    const rowingProps = rowing.frontmatterProperties();
    await expect(rowingProps).toBeVisible();
    await rowingProps.getByRole('button', { name: 'Show property details' }).click();
    await expect(rowingProps.locator('[data-frontmatter-property="slug"]')).toHaveText('rowing');
    await expect
      .poll(async () => Number(await rowingProps.locator('[data-frontmatter-property="metrics.met"]').textContent()))
      .toBe(7);
    await expect(rowingProps.locator('[data-frontmatter-property="intensityTier"]')).toHaveText('high');

    // WW-071: self-referencing aliases render as visible non-link pills, not self-linking anchors.
    await expect(rowingProps.getByText('row', { exact: true })).toBeVisible();
    await expect(rowingProps.getByText('rower', { exact: true })).toBeVisible();
    await expect(rowingProps.getByText('concept2 row', { exact: true })).toBeVisible();
    await expect(rowingProps.getByRole('link', { name: 'Open Rowing page' })).toHaveCount(0);

    // Bundled Markdown prose renders in the Note editor on /effort/burpee
    const burpee = await app.properties.openEffort('burpee');
    await expect(burpee.detailLabel()).toHaveText('Burpee');
    await expect(burpee.notebookEditor()).toContainText(
      'Burpees are a full-body conditioning effort that combine a squat, plank, and jump.',
    );
    await expect(burpee.notebookEditor()).toContainText(
      'Use this bundled note to seed markdown-backed effort detail content in the UI.',
    );

    app.assertCleanConsole();
  });

  test('[PRP-01.03] Scenario 3: explicit Duplicate and Global Override on bundled Efforts persist without mutating bundled sources', async ({
    app,
  }) => {
    await app.page.setViewportSize({ width: 1280, height: 900 });
    await app.seed.bundledEfforts();

    // 1. Explicit Clone on /effort/burpee + inline property autosave
    const burpee = await app.properties.openEffort('burpee');
    await expect(burpee.detailRoot()).toBeVisible();
    await openL3Action(app.page, burpee.cloneButton());
    await burpee.cloneButton().click();
    await expect(app.page).toHaveURL(/\/effort\/burpee-custom$/);
    await expect(burpee.detailSource()).toContainText('Custom');

    await burpee.frontmatterProperties().getByRole('button', { name: 'Show property details' }).click();
    const labelInput = burpee.frontmatterProperties().getByLabel('Value for label');
    await labelInput.fill('Burpee training notes');
    await labelInput.press('Tab');

    await expect
      .poll(() => app.editor.readStoredContent('effort/burpee-custom'), { timeout: 15_000 })
      .toContain('Burpee training notes');

    await app.page.reload({ waitUntil: 'domcontentloaded' });
    await app.feeds.waitForReady();
    await expect(burpee.detailLabel()).toHaveText('Burpee training notes');
    await expect(burpee.notebookEditor()).toContainText('full-body conditioning');

    await app.properties.openEffort('burpee');
    await expect(burpee.detailLabel()).toHaveText('Burpee');
    await expect(burpee.detailSource()).toContainText('Bundled');

    // 2. Explicit Override globally on bundled /effort/thruster persists under override/custom/ without mutating bundled
    const thruster = await app.properties.openEffort('thruster');
    await expect(thruster.detailRoot()).toBeVisible();
    await thruster.detailRoot().getByTestId(TEST_IDS.PROPERTY_LAYER_OVERRIDE_GLOBAL).click();
    await expect(
      thruster.detailRoot().getByTestId(`${TEST_IDS.PROPERTY_LAYER_PILL_PREFIX}notebook/custom`),
    ).toBeVisible({ timeout: 15_000 });
    await thruster.frontmatterProperties().getByRole('button', { name: 'Show property details' }).click();
    const metInput = thruster.frontmatterProperties().getByLabel('Value for metrics.met');
    await metInput.fill('9');
    await metInput.press('Enter');

    await expect(app.page).toHaveURL(/\/effort\/thruster$/, { timeout: 15_000 });
    await expect(app.page.getByText(/Save failed|changed since it was loaded/i)).toHaveCount(0);
    await expect
      .poll(() => app.editor.readStoredContent('override/custom/effort/thruster'), { timeout: 15_000 })
      .toContain('met: 9');

    await app.page.reload({ waitUntil: 'domcontentloaded' });
    await app.feeds.waitForReady();
    await expect(thruster.detailSource()).toContainText('Custom');
    await thruster.frontmatterProperties().getByRole('button', { name: 'Show property details' }).click();
    await expect(thruster.frontmatterProperties().getByLabel('Value for metrics.met')).toHaveValue('9');

    await thruster.detailRoot().getByTestId(`${TEST_IDS.PROPERTY_LAYER_PILL_PREFIX}notebook/defaults`).click();
    await thruster.frontmatterProperties().getByRole('button', { name: 'Show property details' }).click();
    await expect(thruster.frontmatterProperties().locator('[data-frontmatter-property="metrics.met"]')).toHaveText('8');
    await expect
      .poll(async () => (await app.editor.readStoredContent('effort/thruster')) ?? '', { timeout: 5_000 })
      .not.toContain('met: 9');

    // 3. :effort{origin:user} lists the user-defined Custom Efforts and excludes bundled rows
    await app.wql.queryStream('/efforts', ':effort{origin:user}');
    await app.wql.expectStreamContains('Burpee training notes');
    await expect(thruster.effortRow('rowing')).toHaveCount(0);

    app.assertCleanConsole();
  });

  test('[PRP-01.04] Scenario 4: creates a Custom Effort from not-found create mode and links an unknown slug as a resolving alias', async ({
    app,
  }) => {
    await app.page.setViewportSize({ width: 1280, height: 900 });
    const suffix = Date.now().toString().slice(-6);
    const createdSlug = `sled-drive-${suffix}`;
    const aliasSlug = `prowler-sprint-${suffix}`;

    // 1. Unknown /effort/:slug -> Create Effort Page -> Edit YAML -> Create Effort -> survives reload
    const missingForCreate = await app.properties.openEffort(createdSlug);
    await expect(missingForCreate.detailNotFound()).toBeVisible();
    await expect(app.page.getByRole('button', { name: 'Back to library' })).toBeVisible();
    await app.page.getByTestId(TEST_IDS.EFFORT_NOT_FOUND_CREATE_BTN).click();
    await expect(app.page).toHaveURL(new RegExp(`/effort/${createdSlug}\\?mode=create$`));

    await app.page.getByRole('button', { name: 'Edit YAML' }).click();
    await expect(app.page.locator('.cm-content').first()).toContainText('registrySource');
    await app.editor.replaceDocument(
      buildCustomEffortYaml(createdSlug, 'Sled Drive QA', 'Heavy horizontal sled drive.'),
    );
    await app.page.getByTestId('effort-create-btn').click();

    await expect(app.page).toHaveURL(new RegExp(`/effort/${createdSlug}$`), { timeout: 15_000 });
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL)).toHaveText('Sled Drive QA');
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_SOURCE)).toContainText('Custom');
    await expect
      .poll(() => app.editor.readStoredContent(`effort/${createdSlug}`), { timeout: 15_000 })
      .toContain('Heavy horizontal sled drive.');

    await app.page.reload({ waitUntil: 'domcontentloaded' });
    await app.feeds.waitForReady();
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL)).toHaveText('Sled Drive QA');
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_NOTEBOOK_EDITOR)).toContainText(
      'Heavy horizontal sled drive.',
    );

    // 2. From hydrated /efforts, transition in-app to unknown /effort/:aliasSlug -> Link as Alias
    const catalog = await app.properties.openEffort();
    await catalog.waitForCatalogLoaded();
    await app.wql.expectStreamContains('Sled Drive QA');

    await app.page.evaluate((path) => {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, `/effort/${aliasSlug}`);

    await expect(catalog.detailNotFound()).toBeVisible();
    await app.page.getByTestId(TEST_IDS.EFFORT_NOT_FOUND_ALIAS_BTN).click();
    const aliasSelect = app.page.getByTestId(TEST_IDS.EFFORT_NOT_FOUND_ALIAS_SELECT);
    await expect(aliasSelect).toBeVisible();
    await aliasSelect.click();
    await app.page.getByRole('option', { name: new RegExp(`\\(${createdSlug}\\)`) }).click();
    await app.page.getByTestId(TEST_IDS.EFFORT_NOT_FOUND_ALIAS_CONFIRM).click();

    await expect(app.page).toHaveURL(new RegExp(`/effort/${createdSlug}$`), { timeout: 15_000 });
    await expect(catalog.detailLabel()).toHaveText('Sled Drive QA');

    // Full reload/navigation to the alias slug now resolves directly to the canonical Effort
    const resolvedViaAlias = await app.properties.openEffort(aliasSlug);
    await expect(resolvedViaAlias.detailNotFound()).toHaveCount(0);
    await expect(resolvedViaAlias.detailLabel()).toHaveText('Sled Drive QA');

    app.assertCleanConsole();
  });

  test('[PRP-01.05] Scenario 5: Athlete deletes a Custom Effort from the detail surface without affecting bundled Efforts (#719)', async ({
    app,
  }) => {
    const slug = `delete-me-${Date.now().toString().slice(-6)}`;
    const customLabel = `Delete Me QA ${slug.slice(-4)}`;

    // 1. Create a Custom Effort and confirm it lists under :effort{origin:user}
    await app.goto('/effort/new?mode=create');
    await app.page.getByRole('button', { name: 'Edit YAML' }).click();
    await app.editor.replaceDocument(buildCustomEffortYaml(slug, customLabel, 'Temporary custom effort.'));
    await app.page.getByTestId('effort-create-btn').click();
    await expect(app.page).toHaveURL(new RegExp(`/effort/${slug}$`), { timeout: 15_000 });

    await app.wql.queryStream('/efforts', ':effort{origin:user}');
    await app.wql.expectStreamContains(customLabel);

    // 2. Bundled Effort hides Delete; Custom Effort exposes Delete and confirms removal -> /efforts
    const burpeeDetail = await app.properties.openEffort('burpee');
    await burpeeDetail.waitForDetailLoaded();
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_DELETE_BTN)).toHaveCount(0);

    const customDetail = await app.properties.openEffort(slug);
    await customDetail.waitForDetailLoaded();
    const deleteEffortBtn = app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_DELETE_BTN);
    await openL3Action(app.page, deleteEffortBtn);
    await expect(deleteEffortBtn).toBeVisible();
    await deleteEffortBtn.click();

    const deleteDialog = app.page.getByTestId('effort-delete-dialog');
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByTestId('effort-delete-confirm').click();
    await expect(app.page).toHaveURL(/\/efforts(?:\?.*)?$/, { timeout: 15_000 });

    // 3. Excluded from :effort{origin:user} immediately and across reload; bundled Efforts remain intact
    await app.wql.queryStream('/efforts', ':effort{origin:user}');
    await app.wql.expectStreamExcludes(customLabel);

    await app.page.reload({ waitUntil: 'domcontentloaded' });
    await app.feeds.waitForReady();
    await app.wql.expectStreamExcludes(customLabel);

    await app.wql.queryStream('/efforts', ':effort{origin:bundled}');
    await app.wql.expectStreamContains('Burpee');
    await app.wql.expectStreamContains('Rowing');

    const deletedRoute = await app.properties.openEffort(slug);
    await expect(deletedRoute.detailNotFound()).toBeVisible();

    app.assertCleanConsole();
  });

  test('[PRP-01.06] Scenario 6: /effort/:slug honors ?tab=resolved, ?tab=definition, and surfaces inline notice for unsupported ?tab=history (WW-205)', async ({
    app,
  }) => {
    await app.page.setViewportSize({ width: 1280, height: 900 });
    await app.seed.bundledEfforts();

    // 1. ?tab=resolved opens the Effective Resolution panel and survives reload
    await app.goto('/effort/burpee?tab=resolved');
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL)).toBeVisible();
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_UNSUPPORTED_TAB_NOTICE)).toHaveCount(0);

    await app.page.reload({ waitUntil: 'domcontentloaded' });
    await app.feeds.waitForReady();
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL)).toBeVisible();

    // 2. ?tab=definition shows the definition view with neither resolved panel nor warning
    await app.goto('/effort/burpee?tab=definition');
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL)).toHaveText('Burpee');
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL)).toHaveCount(0);
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_UNSUPPORTED_TAB_NOTICE)).toHaveCount(0);

    // 3. ?tab=history surfaces an accessible unsupported-tab notice with quick switch to resolved
    await app.goto('/effort/burpee?tab=history');
    const notice = app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_UNSUPPORTED_TAB_NOTICE);
    await expect(notice).toBeVisible();
    await expect(notice).toHaveAttribute('role', 'alert');
    await expect(notice).toContainText('?tab=history');
    await expect(notice).toContainText('definition');
    await expect(notice).toContainText('resolved');
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL)).toHaveText('Burpee');
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL)).toHaveCount(0);

    await notice.getByRole('button', { name: 'Show Resolved' }).click();
    await expect(app.page).toHaveURL(/\/effort\/burpee\?tab=resolved$/);
    await expect(notice).toHaveCount(0);
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_RESOLVED_PANEL)).toBeVisible();

    app.assertCleanConsole();
  });

  test('[PRP-01.07] Scenario 7: /effort/new accepts valid --- YAML frontmatter drafts with whitespace/CRLF and rejects genuinely missing delimiters (WW-270)', async ({
    app,
  }) => {
    await app.page.setViewportSize({ width: 1280, height: 900 });
    const suffix = Date.now().toString().slice(-6);
    const slug = `frontmatter-qa-${suffix}`;
    const label = `Frontmatter QA ${suffix}`;
    const body = 'Heavy sandbag carry across turf.';

    await app.goto('/effort/new');
    await expect(app.page.getByTestId('effort-create-btn')).toBeVisible();
    await expect(app.page.getByTestId('effort-create-editor')).toBeVisible();
    await app.page.getByRole('button', { name: 'Edit YAML' }).click();
    await expect(app.page.locator('.cm-content').first()).toContainText('registrySource');

    // 1. Genuinely unclosed frontmatter preserves clear delimiter error and stays on /effort/new
    await app.editor.replaceDocument(`---\nid: effort-user-${slug}\nslug: ${slug}\nlabel: "${label}"\n`);
    await app.page.getByTestId('effort-create-btn').click();
    await expect(app.page.getByText('Missing YAML frontmatter delimiters (---)')).toBeVisible();
    await expect(app.page).toHaveURL(/\/effort\/new(?:\?.*)?$/);

    // 2. Valid --- draft with leading blank line, spaces around ---, and CRLF persists cleanly
    const paddedCrlfDraft = [
      '',
      '  ---  ',
      `id: effort-user-${slug}`,
      `slug: ${slug}`,
      `label: "${label}"`,
      'aliases:',
      `  - ${slug}`,
      'baseAttributes:',
      '  met: 8.5',
      '  discipline: strength',
      '  intensityTier: high',
      'registrySource: user',
      '---   ',
      '',
      body,
      '',
    ].join('\r\n');

    await app.editor.replaceDocument(paddedCrlfDraft);
    await app.page.getByTestId('effort-create-btn').click();

    await expect(app.page).toHaveURL(new RegExp(`/effort/${slug}$`), { timeout: 15_000 });
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL)).toHaveText(label);
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_SOURCE)).toContainText('Custom');
    await expect
      .poll(() => app.editor.readStoredContent(`effort/${slug}`), { timeout: 15_000 })
      .toContain(body);

    // 3. Reload confirms durable persistence
    await app.page.reload({ waitUntil: 'domcontentloaded' });
    await app.feeds.waitForReady();
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL)).toHaveText(label);
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_NOTEBOOK_EDITOR)).toContainText(body);

    app.assertCleanConsole();
  });

  test('[PRP-01.08] Scenario 8: clears Save failed alert after recovering from missing-id draft across SPA navigation and reload (WW-270)', async ({
    app,
  }) => {
    await app.page.setViewportSize({ width: 1280, height: 900 });
    const suffix = Date.now().toString().slice(-6);
    const slug = `qa-persist-draft-${suffix}`;
    const label = `QA Persist Draft ${suffix}`;
    const body = 'Recovered effort body after missing-id rejection.';

    await app.goto('/effort/new');
    await expect(app.page.getByTestId('effort-create-btn')).toBeVisible();
    await expect(app.page.getByTestId('effort-create-editor')).toBeVisible();
    await app.page.getByRole('button', { name: 'Edit YAML' }).click();
    await expect(app.page.locator('.cm-content').first()).toContainText('registrySource');

    // 1. Submit rejected draft missing stable `id` -> alert region shows Save failed
    const missingIdDraft = [
      '---',
      `slug: ${slug}`,
      `label: "${label}"`,
      'aliases: []',
      'baseAttributes:',
      '  met: 6',
      'registrySource: user',
      '---',
      '',
      body,
      '',
    ].join('\n');

    await app.editor.replaceDocument(missingIdDraft);
    await app.page.getByTestId('effort-create-btn').click();
    await expect(app.page.getByText(/Save failed/i).first()).toBeVisible();
    await expect(app.page.getByText(/Missing required field: id/i).first()).toBeVisible();
    await expect(app.page).toHaveURL(/\/effort\/new(?:\?.*)?$/);

    // 2. Patch `id` back in and create -> navigates to /effort/:slug and clears Save failed alert
    const validDraft = buildCustomEffortYaml(slug, label, body);
    await app.editor.replaceDocument(validDraft);
    await app.page.getByTestId('effort-create-btn').click();

    await expect(app.page).toHaveURL(new RegExp(`/effort/${slug}$`), { timeout: 15_000 });
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL)).toHaveText(label);
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_NOTEBOOK_EDITOR)).toContainText(body);

    const readAlertTexts = () =>
      app.page.locator('[role="alert"]').evaluateAll((els) =>
        els.map((el) => (el.textContent ?? '').trim()).filter(Boolean),
      );

    await expect
      .poll(async () => (await readAlertTexts()).some((text) => /Save failed/i.test(text)), {
        timeout: 10_000,
      })
      .toBe(false);
    await expect(app.page.locator('[data-slot="toast-list"]').getByText(/Save failed/i)).toHaveCount(0);

    // 3. Hard reload confirms no Save failed residue re-appears
    await app.page.reload({ waitUntil: 'domcontentloaded' });
    await app.feeds.waitForReady();
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL)).toHaveText(label);
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_NOTEBOOK_EDITOR)).toContainText(body);
    await expect
      .poll(async () => (await readAlertTexts()).some((text) => /Save failed/i.test(text)), {
        timeout: 10_000,
      })
      .toBe(false);

    app.assertCleanConsole();
  });

  test('[PRP-01.09] Scenario 9: frontmatter-only effort provides focusable editable body line below CM6 Properties and persists typed prose (WW-276)', async ({
    app,
  }) => {
    await app.page.setViewportSize({ width: 1280, height: 900 });
    const suffix = Date.now().toString().slice(-6);
    const slug = `qa-empty-body-${suffix}`;
    const label = `QA Empty Body ${suffix}`;
    const typedBody = 'Typed body line below properties.';

    await app.goto('/effort/new');
    await expect(app.page.getByTestId('effort-create-btn')).toBeVisible();
    await expect(app.page.getByTestId('effort-create-editor')).toBeVisible();
    await app.page.getByRole('button', { name: 'Edit YAML' }).click();
    await expect(app.page.locator('.cm-content').first()).toContainText('registrySource');

    // 1. Create frontmatter-only effort with no trailing body content
    const frontmatterOnlyDraft = [
      '---',
      `id: effort-user-${slug}`,
      `slug: ${slug}`,
      `label: "${label}"`,
      'aliases: []',
      'baseAttributes:',
      '  met: 6',
      'registrySource: user',
      '---',
    ].join('\n');

    await app.editor.replaceDocument(frontmatterOnlyDraft);
    await app.page.getByTestId('effort-create-btn').click();

    await expect(app.page).toHaveURL(new RegExp(`/effort/${slug}$`), { timeout: 15_000 });
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL)).toHaveText(label);
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_SOURCE)).toContainText('Custom');

    const editorContainer = app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_NOTEBOOK_EDITOR);
    await expect(editorContainer.locator('.cm-frontmatter-preview')).toBeVisible();
    await expect(editorContainer.locator('.cm-content')).toHaveAttribute('contenteditable', 'true');

    // 2. Click editable body line below CM6 Properties widget, type prose, and blur to save
    const lastLine = editorContainer.locator('.cm-line').last();
    await expect(lastLine).toBeVisible();
    await lastLine.click();
    await app.page.keyboard.type(typedBody);
    await app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL).click();

    await expect
      .poll(() => app.editor.readStoredContent(`effort/${slug}`), { timeout: 15_000 })
      .toContain(typedBody);
    await expect
      .poll(() => app.editor.readStoredContent(`effort/${slug}`), { timeout: 15_000 })
      .toContain(`id: effort-user-${slug}`);

    // 3. Reload confirms typed body prose persists
    await app.page.reload({ waitUntil: 'domcontentloaded' });
    await app.feeds.waitForReady();
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_LABEL)).toHaveText(label);
    await expect(app.page.getByTestId(TEST_IDS.EFFORT_DETAIL_NOTEBOOK_EDITOR)).toContainText(typedBody);

    app.assertCleanConsole();
  });
});

