import { test, expect, TEST_IDS } from '../fixtures/playgroundActor';
import { WOD_DB, getNoteContentByRouteId, seedNote } from '../helpers/wodwikiDb';
import { timerSeconds } from '../pages/WallClockPage';

/**
 * Cross-browser WebKit smoke suite (`Desktop Safari` + `iPhone 13`).
 *
 * Exercises WebKit's IndexedDB + Web Worker seed pipeline, WQL stream
 * filtering, Effort catalog -> detail routing, Analytics Explorer, CodeMirror 6
 * editing + persistence, and the /run/:id live timer surface, plus 375x812
 * mobile navigation/options drawers — all with zero `pageerror`s.
 */
test.describe('WebKit Cross-Browser Smoke Gate', () => {
  test('[WBK-01.01] cold-boots core seed into WebKit IndexedDB and navigates /journal, /notebooks WQL filtering, /efforts detail, and /dashboards', async ({
    app,
  }) => {
    const { page } = app;

    // 1. Cold boot & core seed readiness on '/'
    await app.goto('/');
    await expect(page.locator('html[data-theme-boot="1"]')).toHaveCount(1);
    await expect(page.locator('html')).toHaveAttribute('data-boot-feed-settled', /.+/, {
      timeout: 60_000,
    });
    await expect(page.getByTestId('tour-hero')).toBeVisible();

    const coreVersion = await page.evaluate(async (dbName) => {
      const db = await new Promise<IDBDatabase>((resolveDb, rejectDb) => {
        const req = indexedDB.open(dbName);
        req.onsuccess = () => resolveDb(req.result);
        req.onerror = () => rejectDb(req.error);
      });
      try {
        return await new Promise<number>((resolveVer, rejectVer) => {
          const tx = db.transaction('meta', 'readonly');
          const req = tx.objectStore('meta').get('seed:core');
          req.onsuccess = () => {
            const row = req.result as { seedVersion?: number } | undefined;
            resolveVer(row?.seedVersion ?? 0);
          };
          req.onerror = () => rejectVer(req.error);
        });
      } finally {
        db.close();
      }
    }, WOD_DB);
    expect(coreVersion).toBeGreaterThan(0);

    // 2. /journal stream surface + agent readiness state
    await app.journal.openStream();
    await expect(page.locator('main').first()).toHaveAttribute('data-agent-status', 'ready', {
      timeout: 20_000,
    });
    await expect(page.getByTestId(TEST_IDS.STREAM_VIEW)).toBeVisible();

    // 3. /notebooks UI creation + WQL stream filtering (`:notebook{notebook:...}`)
    await app.notebooks.openLibrary();
    await app.notebooks.create('WebKit Safari Smoke 2099', 'Cross-browser WebKit IndexedDB + WQL check');
    await app.wql.queryStream('/notebooks', ':notebook{notebook:webkit-safari-smoke-2099}');
    await expect(page.locator('main').first()).toHaveAttribute('data-agent-status', 'ready', {
      timeout: 20_000,
    });
    await app.wql.expectStreamContains('WebKit Safari Smoke 2099');
    await app.wql.expectStreamExcludes('My Workout');

    // 4. /efforts catalog -> Effort detail navigation
    const effortsPage = await app.properties.openEffort();
    await effortsPage.waitForSeedRegistry(20);
    const firstEffortRow = effortsPage.effortRows().first();
    await expect(firstEffortRow).toBeVisible();
    const firstEffortTitle = (await firstEffortRow.getByRole('heading').first().innerText()).trim();
    expect(firstEffortTitle.length).toBeGreaterThan(0);

    await firstEffortRow.click();
    await expect(page).toHaveURL(/\/effort\/.+/, { timeout: 15_000 });
    await expect(effortsPage.detailRoot()).toBeVisible({ timeout: 15_000 });
    await expect(effortsPage.detailLabel()).toContainText(firstEffortTitle);

    // 5. /dashboards Analytics Explorer deep-link query
    await app.wql.openExplorer('sum:totalVolume{}');
    await expect(page.locator('main').first()).toHaveAttribute('data-agent-status', 'ready', {
      timeout: 20_000,
    });
    await expect(page.getByTestId('explorer-meta')).toBeVisible();
    if ((page.viewportSize()?.width ?? 1280) >= 1024) {
      await expect(page.getByRole('heading', { name: 'Metric Explorer' })).toBeVisible();
    } else {
      await expect(page.getByLabel('Breadcrumb')).toContainText(/Analyze|Dashboards/);
    }
    expect(new URL(page.url()).searchParams.get('q')).toBe('sum:totalVolume{}');
  });

  test('[WBK-01.02] 375x812 mobile drawer navigation switches L1 surfaces without horizontal overflow or pageerrors', async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width: 375, height: 812 });

    await app.goto('/journal');
    await expect(page.locator('main').first()).toHaveAttribute('data-agent-status', 'ready', {
      timeout: 20_000,
    });

    const expectNoHorizontalOverflow = async (routeLabel: string): Promise<void> => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `no horizontal overflow on ${routeLabel} at 375x812`).toBe(0);
    };

    await expectNoHorizontalOverflow('/journal');

    // Open mobile drill-down drawer and switch to /dashboards via Analyze -> Metric Explorer
    await page.getByTestId(TEST_IDS.MOBILE_NAV_OPEN).click();
    const navDrawer = page.getByTestId(TEST_IDS.MOBILE_NAV_DRAWER);
    await expect(navDrawer).toBeVisible();

    await navDrawer.getByTestId('nav-l1-analyze').click();
    await expect(navDrawer.getByTestId(TEST_IDS.ANALYZE_ZONE_PANEL)).toBeVisible();
    await navDrawer.getByTestId(TEST_IDS.ANALYZE_PLACE_EXPLORER).click();
    await expect(page).toHaveURL(/\/dashboards$/, { timeout: 15_000 });
    await expect(navDrawer).toBeHidden();
    await expect(page.locator('main').first()).toHaveAttribute('data-agent-status', 'ready', {
      timeout: 20_000,
    });
    await expectNoHorizontalOverflow('/dashboards');

    // Re-open mobile drill-down drawer and switch to /efforts via Catalog -> Efforts
    await page.getByTestId(TEST_IDS.MOBILE_NAV_OPEN).click();
    await expect(navDrawer).toBeVisible();
    await navDrawer.getByTestId('nav-l1-catalog').click();
    await expect(navDrawer.getByTestId(TEST_IDS.CATALOG_ZONE_PANEL)).toBeVisible();
    await navDrawer.getByTestId(TEST_IDS.CATALOG_PLACE_EFFORTS).click();
    await expect(page).toHaveURL(/\/efforts$/, { timeout: 15_000 });
    await expect(navDrawer).toBeHidden();
    await expect(page.getByTestId(TEST_IDS.STREAM_VIEW)).toBeVisible();
    await expectNoHorizontalOverflow('/efforts');

    // Open and dismiss thumb-dock L3 page-options sheet on a detail/board route cleanly at 375x812
    await app.goto('/dashboard/recovery-readiness');
    await page.getByTestId(TEST_IDS.ACTIONS_OVERFLOW).click();
    const dockSheet = page.getByTestId(TEST_IDS.ACTIONS_SHEET_L3);
    await expect(dockSheet).toBeVisible();
    await page.getByTestId(TEST_IDS.L3_DRAWER_DONE_BTN).click();
    await expect(dockSheet).toBeHidden();
  });

  test('[WBK-01.03] CodeMirror 6 edit persists in WebKit and /run/:id mounts the live timer with zero pageerrors', async ({
    app,
  }) => {
    test.setTimeout(120_000);
    const { page } = app;

    await page.setViewportSize({ width: 1280, height: 900 });

    // 1. Create a workout note through the playground surface (the same
    //    navigateToRunPage helper the live-app runtime suite uses: seed via
    //    IndexedDB, open /playground/:id, verify the CodeMirror editor mounts).
    const seedNoteId = `webkit-edit-run-${Date.now()}`;
    const marker = `Finisher: WebKit Goblet Squats ${Date.now()}`;

    // 2. Edit inside the CodeMirror 6 editor and confirm the edit renders and
    //    persists without any pageerror. (Same seed + open flow as the
    //    live-app runtime suite's navigateToRunPage helper, minus the Play
    //    click so the edit happens first.)
    const wodScript = '```time\nTimer: 1:00\n10 Burpees\n```';
    await app.goto('/');
    await seedNote(page, `playground/${seedNoteId}`, `# ${seedNoteId}\n\n${wodScript}\n`, {
      type: 'playground',
      title: seedNoteId,
    });
    await app.goto(`/playground/${seedNoteId}`);
    const editor = page.locator('.cm-content[contenteditable="true"]').first();
    await expect(editor).toBeVisible({ timeout: 15_000 });
    await editor.click();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type(marker);
    await page.keyboard.press('Enter');

    // Autosave debounces at ~350ms; flush via Ctrl/Cmd+S (NoteEditor save) and
    // then assert the persisted rawContent in IndexedDB contains the edit.
    await page.keyboard.press('ControlOrMeta+s');
    await expect
      .poll(
        async () => await getNoteContentByRouteId(page, `playground/${seedNoteId}`),
        { timeout: 15_000, message: 'CodeMirror edit must persist to the playground note' },
      )
      .toContain(marker);
    const stored = await getNoteContentByRouteId(page, `playground/${seedNoteId}`);
    expect(stored).toContain('```time');

    // The heading renders from the edited document (render, not just storage).
    await expect(page.locator('main').getByRole('heading', { name: seedNoteId, level: 1 })).toBeVisible({
      timeout: 15_000,
    });

    // 3. Launch the live workout runner (/run/:id) and verify the timer
    //    surface mounts cleanly in WebKit with zero pageerrors.
    const play = page.getByTestId(TEST_IDS.EDITOR_START_WORKOUT).first();
    await expect(play).toBeVisible({ timeout: 15_000 });
    await play.click();
    await expect(page).toHaveURL(/\/run\/[^/]+/, { timeout: 15_000 });

    // FocusedDialog close button = stable "overlay mounted" signal (see
    // WallClockPage.navigateToRunPage).
    await expect(page.getByTestId(TEST_IDS.FOCUSED_DIALOG_CLOSE).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.locator(`[data-testid="${TEST_IDS.TIMER_DISPLAY}"]:visible`).first(),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.locator(`[data-testid="${TEST_IDS.TIMER_PLAY_PAUSE}"]:visible`).first(),
    ).toBeVisible({ timeout: 15_000 });

    // The timer is live: the displayed clock advances while the run sits idle.
    const firstReading = await timerSeconds(page);
    await expect
      .poll(async () => await timerSeconds(page), { timeout: 10_000, intervals: [1_000] })
      .toBeGreaterThan(firstReading);

    app.assertCleanConsole();
  });
});
