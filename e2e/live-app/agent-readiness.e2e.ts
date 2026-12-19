// spec: e2e/specs/journal/agent-readiness.md
import { test, expect, TEST_IDS } from '../fixtures/playgroundActor';

test.describe('Browser Agent Readiness & WebMCP Journeys', () => {
  test('Scenario 1: static discovery, hydration gates, view-state JSON, and dynamic WebMCP lifecycle', async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width: 1280, height: 800 });

    await app.goto('/');

    // Static Layer 4 discovery documents (WW-153: live Home `/` + full-union parity)
    const llmsRes = await page.request.get('/llms.txt');
    expect(llmsRes.status()).toBe(200);
    const llmsBody = await llmsRes.text();
    expect(llmsBody).toContain('navigator.modelContext');
    expect(llmsBody).toContain(
      '29 portable domain tools + 15 live React UI/Clock tools (7 always-mounted + 8 route-scoped) (40 mounted on /, 44 union across all routes)',
    );
    expect(llmsBody).toContain('Live Home (`/`): **40 tools** (29 domain + 11 UI)');
    expect(llmsBody).toContain('Full union (all routes): **44 tools** (29 domain + 15 UI)');

    const capRes = await page.request.get('/.well-known/agent-capabilities.json');
    expect(capRes.status()).toBe(200);
    const capJson = (await capRes.json()) as {
      domainTools: unknown[];
      uiTools: Array<{ name: string; mountedOnHome?: boolean }>;
    };
    expect(capJson.domainTools).toHaveLength(29);
    expect(capJson.uiTools).toHaveLength(15);
    const expectedHomeUiCount = capJson.uiTools.filter((t) => t.mountedOnHome === true).length;
    expect(expectedHomeUiCount).toBe(11);

    // On Home (/), navigator.modelContext.getTools() mirrors document.modelContext.getTools() with exact 40 live tools (WW-112, WW-153)
    await expect
      .poll(async () => {
        return page.evaluate(async () => {
          const navMc = (navigator as unknown as {
            modelContext: { getTools(): Promise<Array<{ name: string }>> };
          }).modelContext;
          const docMc = (document as unknown as {
            modelContext: { getTools(): Promise<Array<{ name: string }>> };
          }).modelContext;
          const [navTools, docTools] = await Promise.all([navMc.getTools(), docMc.getTools()]);
          const navNames = navTools.map((t) => t.name).sort();
          const docNames = docTools.map((t) => t.name).sort();
          return {
            navCount: navNames.length,
            docCount: docNames.length,
            exactMatch: JSON.stringify(navNames) === JSON.stringify(docNames),
          };
        });
      })
      .toEqual({ navCount: 40, docCount: 40, exactMatch: true });

    // WW-259: ui_navigate accepts same-origin { href } alias without Zod strictObject unrecognized-key failure
    await page.evaluate(async () => {
      const navMc = (navigator as unknown as {
        modelContext: {
          executeTool(tool: unknown, input?: Record<string, unknown> | string): Promise<unknown>;
        };
      }).modelContext;
      await navMc.executeTool('ui_navigate', { href: `${window.location.origin}/journal` });
    });
    await expect(page).toHaveURL(/\/journal$/);

    // Layer 2 hydration, landmark busy state, and embedded view-state script
    await expect(page.locator('body')).toHaveAttribute('data-app-hydrated', 'true');
    const main = page.locator('main').first();
    await expect(main).toHaveAttribute('data-agent-status', 'ready');
    await expect(main).toHaveAttribute('aria-busy', 'false');

    const viewState = await page.evaluate(() => {
      const el = document.getElementById('agent-view-state');
      return el ? JSON.parse(el.textContent || '{}') : null;
    });
    expect(viewState).not.toBeNull();
    expect(viewState.route.pathname).toBe('/journal');
    expect(typeof viewState.build?.version).toBe('string');
    expect(viewState.build.version.length).toBeGreaterThan(0);
    expect(typeof viewState.build?.gitSha).toBe('string');
    expect(typeof viewState.build?.builtAt).toBe('string');

    // Layer 1 WebMCP: navigator.modelContext.getTools() mirrors document.modelContext (WW-112)
    const { navToolNames, docToolNames } = await page.evaluate(async () => {
      const navMc = (navigator as unknown as {
        modelContext: {
          getTools(): Promise<Array<{ name: string }>>;
          listTools(): Array<{ name: string }>;
        };
      }).modelContext;
      const docMc = (document as unknown as {
        modelContext: {
          getTools(): Promise<Array<{ name: string }>>;
        };
      }).modelContext;
      const [navTools, docTools] = await Promise.all([navMc.getTools(), docMc.getTools()]);
      return {
        navToolNames: navTools.map((t) => t.name).sort(),
        docToolNames: docTools.map((t) => t.name).sort(),
      };
    });
    expect(navToolNames.length).toBeGreaterThan(0);
    expect(navToolNames).toEqual(docToolNames);
    const journalTools = navToolNames;
    expect(journalTools).toContain('wod_note_upsert');
    expect(journalTools).toContain('wod_catalog_delete');
    expect(journalTools).toContain('ui_preferences');
    expect(journalTools).toContain('ui_set_stream_query');
    expect(journalTools).toContain('snapshot');
    expect(journalTools).toContain('act');
    expect(journalTools).toContain('query');
    expect(journalTools).not.toContain('ui_set_explorer_query');
    expect(journalTools).not.toContain('ui_editor_draft');
    expect(journalTools).not.toContain('ui_clock_control');

    // Verify navigator.modelContext.executeTool across RegisteredTool + object, JSON-string, and string-name shapes (WW-259, WW-130)
    const prefsOut = await page.evaluate(async () => {
      const mc = (navigator as unknown as {
        modelContext: {
          getTools(): Promise<Array<{ name: string }>>;
          executeTool(tool: unknown, input?: Record<string, unknown> | string): Promise<unknown>;
        };
      }).modelContext;
      const tools = await mc.getTools();
      const prefs = tools.find((t) => t.name === 'ui_preferences');
      if (!prefs) throw new Error('ui_preferences missing');
      const objResult = await mc.executeTool(prefs, { action: 'set', theme: 'dark' });
      const jsonStrResult = await mc.executeTool(prefs, JSON.stringify({ action: 'get' }));
      const nameStrResult = await mc.executeTool('ui_preferences', { action: 'get' });
      return { objResult, jsonStrResult, nameStrResult };
    });
    expect(typeof prefsOut.objResult).toBe('object');
    expect(JSON.stringify(prefsOut.objResult)).toContain('dark');
    expect(JSON.stringify(prefsOut.jsonStrResult)).toContain('dark');
    expect(JSON.stringify(prefsOut.nameStrResult)).toContain('dark');
    await expect(page.locator('html')).toHaveClass(/dark/);

    // WW-025: single-envelope navigator.modelContext.executeTool({ name, arguments }) also delivers arguments
    const singleEnvelopeOut = await page.evaluate(async () => {
      const mc = (navigator as unknown as {
        modelContext: {
          listTools(): Array<{ name: string; description?: string }>;
          executeTool(envelope: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContext;
      const prefs = mc.listTools().find((t) => t.name === 'ui_preferences');
      if (!prefs) throw new Error('ui_preferences missing on navigator.modelContext');
      return mc.executeTool({
        name: 'ui_preferences',
        description: prefs.description ?? '',
        origin: window.location.origin,
        window,
        arguments: { action: 'set', theme: 'light' },
      });
    });
    expect(typeof singleEnvelopeOut).toBe('object');
    expect(JSON.stringify(singleEnvelopeOut)).toContain('light');
    await expect(page.locator('html')).toHaveClass(/(^|\s)light(\s|$)/);

    // Switch back to dark via name+args convenience form and WW-112 callTool / modelContextTesting alias
    const callToolOut = await page.evaluate(async () => {
      const mc = (navigator as unknown as {
        modelContext: {
          executeTool(toolOrName: unknown, input?: Record<string, unknown>): Promise<unknown>;
          callTool(toolOrName: unknown, input?: Record<string, unknown>): Promise<unknown>;
        };
        modelContextTesting?: {
          listTools(): Promise<Array<{ name: string }>> | Array<{ name: string }>;
          callTool(toolOrName: unknown, input?: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContext;
      const mct = (navigator as unknown as {
        modelContextTesting?: {
          listTools(): Promise<Array<{ name: string }>> | Array<{ name: string }>;
          callTool(toolOrName: unknown, input?: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContextTesting;
      if (!mct) throw new Error('navigator.modelContextTesting missing');
      const testingTools = await mct.listTools();
      if (!testingTools.some((t) => t.name === 'ui_preferences')) {
        throw new Error('ui_preferences missing on navigator.modelContextTesting');
      }
      await mc.callTool('ui_preferences', { action: 'set', theme: 'dark' });
      return mct.callTool('ui_preferences', { action: 'status' });
    });
    expect(typeof callToolOut).toBe('object');
    await expect(page.locator('html')).toHaveClass(/(^|\s)dark(\s|$)/);
    // Create a workout Note via WebMCP domain tool
    const created = await page.evaluate(async () => {
      const mc = (document as unknown as {
        modelContext: {
          getTools(): Promise<Array<{ name: string }>>;
          executeTool(tool: unknown, input: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContext;
      const tools = await mc.getTools();
      const upsert = tools.find((t) => t.name === 'wod_note_upsert');
      if (!upsert) throw new Error('wod_note_upsert missing');
      const raw = await mc.executeTool(upsert, {
        title: 'Agent WebMCP Workout',
        content: '# Agent WebMCP Workout\n\n```time\n3 Rounds\n  10 Push-ups\n  15 Air Squats\n```',
      });
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    });
    const noteId: string =
      created?.structuredContent?.noteId ??
      created?.noteId ??
      JSON.parse(created?.content?.[0]?.text ?? '{}').noteId;
    expect(noteId).toBeTruthy();

    // Navigate to /note/:noteId via ui_navigate WebMCP UI tool
    await page.evaluate(async (targetPath) => {
      const mc = (document as unknown as {
        modelContext: {
          getTools(): Promise<Array<{ name: string }>>;
          executeTool(tool: unknown, input: Record<string, unknown>): Promise<string>;
        };
      }).modelContext;
      const tools = await mc.getTools();
      const nav = tools.find((t) => t.name === 'ui_navigate');
      if (!nav) throw new Error('ui_navigate missing');
      await mc.executeTool(nav, { path: targetPath });
    }, `/note/${noteId}`);

    await expect(page).toHaveURL(new RegExp(`/note/${noteId}`));

    // Verify editor WebMCP tools dynamically registered once NoteEditor mounted
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const mc = (
            navigator as unknown as { modelContext: { listTools(): Array<{ name: string }> } }
          ).modelContext;
          return mc.listTools().map((t) => t.name);
        });
      })
      .toEqual(expect.arrayContaining(['ui_editor_draft', 'ui_start_live_workout']));

    // Launch live workout clock via ui_start_live_workout
    await page.evaluate(async () => {
      const mc = (document as unknown as {
        modelContext: {
          getTools(): Promise<Array<{ name: string }>>;
          executeTool(tool: unknown, input: Record<string, unknown>): Promise<string>;
        };
      }).modelContext;
      const tools = await mc.getTools();
      const startLive = tools.find((t) => t.name === 'ui_start_live_workout');
      if (!startLive) throw new Error('ui_start_live_workout missing');
      await mc.executeTool(startLive, { autoStart: true });
    });

    // Verify ui_clock_control dynamically registers while live workout timer is active
    await expect
      .poll(async () => {
        return page.evaluate(() => {
          const mc = (
            navigator as unknown as { modelContext: { listTools(): Array<{ name: string }> } }
          ).modelContext;
          return mc.listTools().map((t) => t.name);
        });
      })
      .toContain('ui_clock_control');

    const clockStatusRaw = await page.evaluate(async () => {
      const mc = (document as unknown as {
        modelContext: {
          getTools(): Promise<Array<{ name: string }>>;
          executeTool(tool: unknown, input: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContext;
      const tools = await mc.getTools();
      const clockTool = tools.find((t) => t.name === 'ui_clock_control');
      if (!clockTool) throw new Error('ui_clock_control missing');
      return mc.executeTool(clockTool, { command: 'status' });
    });
    expect(JSON.stringify(clockStatusRaw)).toContain('runId');

    // WW-250: Navigating to /notebooks and mutating via wod_notebook_save updates DOM immediately without reload
    await page.evaluate(async () => {
      const mc = (navigator as unknown as {
        modelContext: {
          executeTool(tool: unknown, input?: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContext;
      await mc.executeTool('ui_navigate', { path: '/notebooks' });
    });
    await expect(page).toHaveURL(/\/notebooks$/);
    await expect(page.locator('main').first()).toHaveAttribute('data-agent-status', 'ready');

    const createdNotebookId = await page.evaluate(async () => {
      const mc = (navigator as unknown as {
        modelContext: {
          executeTool(tool: unknown, input?: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContext;
      const raw = (await mc.executeTool('wod_notebook_save', {
        action: 'create',
        name: 'Agent E2E NB',
        description: 'Created by agent-readiness E2E',
      })) as {
        structuredContent?: { notebookId?: string };
        notebookId?: string;
        content?: Array<{ text?: string }>;
      };
      return (
        raw?.structuredContent?.notebookId ??
        raw?.notebookId ??
        (raw?.content?.[0]?.text
          ? (JSON.parse(raw.content[0].text) as { notebookId?: string }).notebookId
          : undefined)
      );
    });
    expect(createdNotebookId).toBeTruthy();
    const createdNotebookLink = page
      .getByTestId(TEST_IDS.STREAM_VIEW)
      .getByRole('link', { name: 'Agent E2E NB', exact: true });
    await expect(createdNotebookLink).toBeVisible();

    await page.evaluate(async (nbId) => {
      const mc = (navigator as unknown as {
        modelContext: {
          executeTool(tool: unknown, input?: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContext;
      await mc.executeTool('wod_notebook_delete', {
        notebookId: nbId,
        confirmId: nbId,
      });
    }, createdNotebookId);
    await expect(createdNotebookLink).toHaveCount(0);

    app.assertCleanConsole();
  });

  test('Scenario 2: Tier 2 confirmation modal gates destructive WebMCP tool calls and mobile URL layout sync', async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width: 1280, height: 800 });
    await app.goto('/journal');

    // Create disposable note
    const noteId = await page.evaluate(async () => {
      const mc = (document as unknown as {
        modelContext: {
          getTools(): Promise<Array<{ name: string }>>;
          executeTool(tool: unknown, input: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContext;
      const tools = await mc.getTools();
      const upsert = tools.find((t) => t.name === 'wod_note_upsert')!;
      const raw = await mc.executeTool(upsert, {
        title: 'Disposable Tier 2 Note',
        content: '# Disposable Tier 2 Note\n\n```time\n10 Burpees\n```',
      });
      const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as {
        structuredContent?: { noteId?: string };
        noteId?: string;
        content?: Array<{ text?: string }>;
      };
      return (
        parsed?.structuredContent?.noteId ??
        parsed?.noteId ??
        JSON.parse(parsed?.content?.[0]?.text ?? '{}').noteId
      ) as string;
    });
    expect(noteId).toBeTruthy();

    // 1. Trigger wod_note_delete WITHOUT confirmId -> must open AgentConfirmHost modal
    const deniedPromise = page.evaluate(async (id) => {
      const mc = (document as unknown as {
        modelContext: {
          getTools(): Promise<Array<{ name: string }>>;
          executeTool(tool: unknown, input: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContext;
      const tools = await mc.getTools();
      const del = tools.find((t) => t.name === 'wod_note_delete')!;
      try {
        const res = await mc.executeTool(del, { noteId: id });
        return { ok: true, res };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    }, noteId);

    const dialog = page.getByTestId(TEST_IDS.AGENT_CONFIRM_DIALOG);
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(noteId);

    // Click Deny -> note stays intact
    await page.getByTestId(TEST_IDS.AGENT_CONFIRM_CANCEL).click();
    const deniedOutcome = await deniedPromise;
    const deniedSerialized = JSON.stringify(deniedOutcome.res ?? '');
    expect(
      !deniedOutcome.ok || deniedSerialized.includes('declined') || deniedSerialized.includes('isError'),
    ).toBe(true);

    // 2. Trigger wod_note_delete again and click Approve Action
    const approvedPromise = page.evaluate(async (id) => {
      const mc = (document as unknown as {
        modelContext: {
          getTools(): Promise<Array<{ name: string }>>;
          executeTool(tool: unknown, input: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContext;
      const tools = await mc.getTools();
      const del = tools.find((t) => t.name === 'wod_note_delete')!;
      return mc.executeTool(del, { noteId: id });
    }, noteId);

    await expect(dialog).toBeVisible();
    await page.getByTestId(TEST_IDS.AGENT_CONFIRM_APPROVE).click();
    const approvedRaw = await approvedPromise;
    expect(JSON.stringify(approvedRaw)).toMatch(/\\?"deleted\\?":true/);

    // 2b. WW-211: on fresh /dashboards, first ui_set_explorer_query call with weeks + query preserves both URL params
    await page.evaluate(async () => {
      const mc = (document as unknown as {
        modelContext: {
          getTools(): Promise<Array<{ name: string }>>;
          executeTool(tool: unknown, input: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContext;
      const tools = await mc.getTools();
      const nav = tools.find((t) => t.name === 'ui_navigate');
      if (!nav) throw new Error('ui_navigate missing');
      await mc.executeTool(nav, { path: '/dashboards' });
    });
    await expect(page).toHaveURL(/\/dashboards$/);
    await expect
      .poll(async () =>
        page.evaluate(() =>
          (navigator as unknown as { modelContext: { listTools(): Array<{ name: string }> } })
            .modelContext.listTools()
            .map((t) => t.name),
        ),
      )
      .toContain('ui_set_explorer_query');

    const explorerResult = await page.evaluate(async () => {
      const mc = (document as unknown as {
        modelContext: {
          getTools(): Promise<Array<{ name: string }>>;
          executeTool(tool: unknown, input: Record<string, unknown>): Promise<unknown>;
        };
      }).modelContext;
      const tools = await mc.getTools();
      const setExplorer = tools.find((t) => t.name === 'ui_set_explorer_query');
      if (!setExplorer) throw new Error('ui_set_explorer_query missing');
      return mc.executeTool(setExplorer, {
        query: 'sum:totalReps{} by {week}',
        weeks: 8,
      });
    });
    const explorerPayload = (
      explorerResult as { structuredContent?: Record<string, unknown> }
    )?.structuredContent ?? explorerResult;
    expect(explorerPayload).toMatchObject({
      submitted: 'sum:totalReps{} by {week}',
      weeks: 8,
    });
    const explorerSearch = await page.evaluate(() => window.location.search);
    const explorerParams = new URLSearchParams(explorerSearch);
    expect(explorerParams.get('weeks')).toBe('8');
    expect(explorerParams.get('q')).toBe('sum:totalReps{} by {week}');

    // 3. Mobile 375x812 viewport + ?layout=rows URL state check
    await page.setViewportSize({ width: 375, height: 812 });
    await app.goto('/journal?layout=rows');
    await expect(page).toHaveURL(/layout=rows/);
    await expect(page.locator('main').first()).toHaveAttribute('data-agent-status', 'ready');

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(hasHorizontalOverflow).toBe(false);

    const mainAria = await page.locator('main').first().ariaSnapshot();
    expect(mainAria).toBeTruthy();

    // WW-026: Unknown route preserves <main data-agent-status="ready"> and <nav> landmarks
    await page.goto('/does-not-exist-qa');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await expect(page.locator('main')).toHaveAttribute('data-agent-status', 'ready');
    expect(await page.locator('nav').count()).toBeGreaterThan(0);
    app.assertCleanConsole();
  });

  test('Scenario 3: live Chromium navigator.modelContext.executeTool accepts all 5+ argument shapes without UnknownError (WW-259)', async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width: 1280, height: 800 });
    await app.goto('/');

    await expect
      .poll(async () =>
        page.evaluate(async () => {
          const navMc = (
            navigator as unknown as {
              modelContext?: { getTools(): Promise<Array<{ name: string }>> };
            }
          ).modelContext;
          if (!navMc) return false;
          const tools = await navMc.getTools();
          return tools.some((t) => t.name === 'ui_navigate');
        }),
      )
      .toBe(true);

    // Shape 1: executeTool('ui_navigate', { href })
    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: { executeTool(...args: unknown[]): Promise<unknown> };
        }
      ).modelContext;
      await navMc.executeTool('ui_navigate', { href: `${window.location.origin}/journal` });
    });
    await expect(page).toHaveURL(/\/journal$/);

    // Shape 2: executeTool('ui_navigate', { path })
    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: { executeTool(...args: unknown[]): Promise<unknown> };
        }
      ).modelContext;
      await navMc.executeTool('ui_navigate', { path: '/notebooks' });
    });
    await expect(page).toHaveURL(/\/notebooks$/);

    // Shape 3: executeTool({ name: 'ui_navigate', arguments: ... })
    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: { executeTool(...args: unknown[]): Promise<unknown> };
        }
      ).modelContext;
      await navMc.executeTool({ name: 'ui_navigate', arguments: { path: '/dashboards' } });
    });
    await expect(page).toHaveURL(/\/dashboards$/);

    // Shape 4: executeTool('ui_navigate', JSON.stringify({ path }))
    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: { executeTool(...args: unknown[]): Promise<unknown> };
        }
      ).modelContext;
      await navMc.executeTool('ui_navigate', JSON.stringify({ path: '/efforts' }));
    });
    await expect(page).toHaveURL(/\/efforts$/);

    // Shape 5: executeTool({ name: 'ui_navigate', input: ... })
    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: { executeTool(...args: unknown[]): Promise<unknown> };
        }
      ).modelContext;
      await navMc.executeTool({ name: 'ui_navigate', input: { path: '/sessions' } });
    });
    await expect(page).toHaveURL(/\/sessions$/);

    // Shape 6: executeTool(descriptor, { path })
    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: {
            getTools(): Promise<Array<{ name: string }>>;
            executeTool(...args: unknown[]): Promise<unknown>;
          };
        }
      ).modelContext;
      const tools = await navMc.getTools();
      const nav = tools.find((t) => t.name === 'ui_navigate');
      if (!nav) throw new Error('ui_navigate missing');
      await navMc.executeTool(nav, { path: '/notes' });
    });
    await expect(page).toHaveURL(/\/notes$/);

    // Shape 7: executeTool(descriptor, JSON.stringify({ path }))
    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: {
            getTools(): Promise<Array<{ name: string }>>;
            executeTool(...args: unknown[]): Promise<unknown>;
          };
        }
      ).modelContext;
      const tools = await navMc.getTools();
      const nav = tools.find((t) => t.name === 'ui_navigate');
      if (!nav) throw new Error('ui_navigate missing');
      await navMc.executeTool(nav, JSON.stringify({ path: '/' }));
    });
    await expect(page).toHaveURL(/\/$/);

    app.assertCleanConsole();
  });

  test('Scenario 4: Blink-faithful native ModelContext wrapped by @mcp-b/global succeeds across WW-259 & WW-279 executeTool shapes with 1-arg native execute callback', async ({
    app,
  }) => {
    const { page } = app;
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.addInitScript(() => {
      interface NativeToolDef {
        name: string;
        title?: string;
        description?: string;
        inputSchema?: unknown;
        annotations?: Record<string, unknown>;
        execute: (
          args: Record<string, unknown>,
          ctx?: { signal?: AbortSignal },
        ) => Promise<unknown> | unknown;
      }

      const stats = {
        calls: 0,
        arityErrors: 0,
        brandErrors: 0,
        parseErrors: 0,
        oneArgExecutions: 0,
        succeeded: 0,
      };
      (window as unknown as { __blinkNativeStats?: typeof stats }).__blinkNativeStats = stats;

      class RegisteredToolDeprecated {
        // NOTE: no ES #private fields here — Playwright's TS/Babel transform
        // compiles them into module-scoped helpers (_classPrivateFieldInitSpec)
        // that live OUTSIDE the serialized addInitScript body and crash in the
        // browser with a ReferenceError. Plain properties keep the closure
        // 100% self-contained.
        /** @internal */
        _execute: NativeToolDef['execute'];
        readonly name: string;
        readonly title?: string;
        readonly description: string;
        readonly inputSchema: string;
        readonly annotations?: Record<string, unknown>;
        readonly origin: string;
        readonly window: Window;

        constructor(def: NativeToolDef) {
          this._execute = def.execute;
          this.name = def.name;
          if (def.title !== undefined) this.title = def.title;
          this.description = def.description ?? '';
          this.inputSchema =
            typeof def.inputSchema === 'string'
              ? def.inputSchema
              : JSON.stringify(def.inputSchema ?? { type: 'object', properties: {} });
          if (def.annotations !== undefined) this.annotations = def.annotations;
          this.origin = window.location.origin;
          this.window = window;
        }

        invoke(args: Record<string, unknown>): Promise<unknown> | unknown {
          // WW-279: Live Chromium Blink invokes registered execute callbacks with 1 arg
          // (`client === undefined`), which crashes @mcp-b/global's `t.signal` read unless
          // patchNativeModelContextHost wraps native registerTool.
          stats.oneArgExecutions += 1;
          return this._execute(args);
        }
      }

      class BlinkNativeModelContext extends EventTarget {
        _tools = new Map<string, RegisteredToolDeprecated>();

        async registerTool(
          def: NativeToolDef,
          options?: { signal?: AbortSignal },
        ): Promise<void> {
          const entry = new RegisteredToolDeprecated(def);
          this._tools.set(def.name, entry);
          if (options?.signal) {
            options.signal.addEventListener(
              'abort',
              () => {
                if (this._tools.get(def.name) === entry) {
                  this._tools.delete(def.name);
                  this.dispatchEvent(new Event('toolchange'));
                }
              },
              { once: true },
            );
          }
          this.dispatchEvent(new Event('toolchange'));
        }

        async getTools(): Promise<RegisteredToolDeprecated[]> {
          return Array.from(this._tools.values());
        }

        async executeTool(...args: unknown[]): Promise<string> {
          stats.calls += 1;
          if (args.length < 2) {
            stats.arityErrors += 1;
            throw new TypeError(
              `Failed to execute 'executeTool' on 'ModelContext': 2 arguments required, but only ${args.length} present.`,
            );
          }
          const [tool, inputJson] = args;
          if (!(tool instanceof RegisteredToolDeprecated)) {
            stats.brandErrors += 1;
            throw new TypeError(
              "Failed to execute 'executeTool' on 'ModelContext': parameter 1 is not of type 'RegisteredToolDeprecated'.",
            );
          }
          // Blink WebIDL DOMString coercion turns JS objects into "[object Object]"
          const serialized = inputJson === undefined ? '{}' : String(inputJson);
          let parsed: Record<string, unknown>;
          try {
            const candidate: unknown = JSON.parse(serialized);
            if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
              throw new SyntaxError('Expected JSON object');
            }
            parsed = candidate as Record<string, unknown>;
          } catch {
            stats.parseErrors += 1;
            throw new DOMException('Failed to parse input arguments', 'UnknownError');
          }
          const result = await tool.invoke(parsed);
          stats.succeeded += 1;
          return typeof result === 'string' ? result : JSON.stringify(result);
        }
      }

      const nativeMc = new BlinkNativeModelContext();
      Object.defineProperty(document, 'modelContext', {
        configurable: true,
        enumerable: true,
        writable: true,
        value: nativeMc,
      });
    });

    await app.goto('/');

    await expect
      .poll(async () =>
        page.evaluate(async () => {
          const navMc = (
            navigator as unknown as {
              modelContext?: {
                __isBrowserMcpServer?: boolean;
                getTools(): Promise<Array<{ name: string; inputSchema?: unknown }>>;
              };
            }
          ).modelContext;
          if (!navMc) return { ready: false, isServer: false, schemaIsObject: false };
          const tools = await navMc.getTools();
          const nav = tools.find((t) => t.name === 'ui_navigate');
          const viewCtx = tools.find((t) => t.name === 'ui_get_view_context');
          const noteList = tools.find((t) => t.name === 'wod_note_list');
          return {
            ready: Boolean(nav && viewCtx && noteList),
            isServer: navMc.__isBrowserMcpServer === true,
            schemaIsObject:
              typeof nav?.inputSchema === 'object' && nav?.inputSchema !== null,
          };
        }),
      )
      .toEqual({ ready: true, isServer: true, schemaIsObject: true });

    // Exercise all 5 WW-259 executeTool shapes through BrowserMcpServer -> BlinkNativeModelContext
    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: { executeTool(...args: unknown[]): Promise<unknown> };
        }
      ).modelContext;
      await navMc.executeTool('ui_navigate', { href: `${window.location.origin}/journal` });
    });
    await expect(page).toHaveURL(/\/journal$/);

    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: { executeTool(...args: unknown[]): Promise<unknown> };
        }
      ).modelContext;
      await navMc.executeTool('ui_navigate', { path: '/notebooks' });
    });
    await expect(page).toHaveURL(/\/notebooks$/);

    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: { executeTool(...args: unknown[]): Promise<unknown> };
        }
      ).modelContext;
      await navMc.executeTool({ name: 'ui_navigate', arguments: { path: '/dashboards' } });
    });
    await expect(page).toHaveURL(/\/dashboards$/);

    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: { executeTool(...args: unknown[]): Promise<unknown> };
        }
      ).modelContext;
      await navMc.executeTool('ui_navigate', JSON.stringify({ path: '/efforts' }));
    });
    await expect(page).toHaveURL(/\/efforts$/);

    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: { executeTool(...args: unknown[]): Promise<unknown> };
        }
      ).modelContext;
      await navMc.executeTool({ name: 'ui_navigate', input: { path: '/sessions' } });
    });
    await expect(page).toHaveURL(/\/sessions$/);

    // WW-279: 1-arg descriptor call on ui_get_view_context (must default missing 2nd arg to '{}' and not throw arity error)
    const viewCtxOut = await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: {
            getTools(): Promise<Array<{ name: string }>>;
            executeTool(...args: unknown[]): Promise<unknown>;
          };
        }
      ).modelContext;
      const tools = await navMc.getTools();
      const viewCtx = tools.find((t) => t.name === 'ui_get_view_context');
      if (!viewCtx) throw new Error('ui_get_view_context missing');
      const raw = await navMc.executeTool(viewCtx);
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    });
    const viewCtxPayload =
      viewCtxOut?.structuredContent ??
      (viewCtxOut?.content?.[0]?.text ? JSON.parse(viewCtxOut.content[0].text) : viewCtxOut);
    expect(viewCtxPayload?.route?.pathname).toBe('/sessions');

    // WW-279: descriptor from getTools() + JSON string argument
    await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: {
            getTools(): Promise<Array<{ name: string }>>;
            executeTool(...args: unknown[]): Promise<unknown>;
          };
        }
      ).modelContext;
      const tools = await navMc.getTools();
      const nav = tools.find((t) => t.name === 'ui_navigate');
      if (!nav) throw new Error('ui_navigate missing');
      await navMc.executeTool(nav, JSON.stringify({ path: '/notes' }));
    });
    await expect(page).toHaveURL(/\/notes$/);

    // WW-279: domain tool execution (wod_note_list) with 1-arg Blink execute callback
    const noteListOut = await page.evaluate(async () => {
      const navMc = (
        navigator as unknown as {
          modelContext: { executeTool(...args: unknown[]): Promise<unknown> };
        }
      ).modelContext;
      const raw = await navMc.executeTool('wod_note_list', '{}');
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    });
    const noteListPayload =
      noteListOut?.structuredContent ??
      (noteListOut?.content?.[0]?.text ? JSON.parse(noteListOut.content[0].text) : noteListOut);
    expect(Array.isArray(noteListPayload?.notes)).toBe(true);
    expect(typeof noteListPayload?.totalCount).toBe('number');

    const nativeStats = await page.evaluate(
      () =>
        (
          window as unknown as {
            __blinkNativeStats?: {
              calls: number;
              arityErrors: number;
              brandErrors: number;
              parseErrors: number;
              oneArgExecutions: number;
              succeeded: number;
            };
          }
        ).__blinkNativeStats,
    );
    expect(nativeStats).toBeDefined();
    expect(nativeStats!.arityErrors).toBe(0);
    expect(nativeStats!.brandErrors).toBe(0);
    expect(nativeStats!.parseErrors).toBeLessThanOrEqual(1);
    expect(nativeStats!.oneArgExecutions).toBe(8);
    expect(nativeStats!.succeeded).toBe(8);
    expect(nativeStats!.calls).toBe(nativeStats!.succeeded + nativeStats!.parseErrors);

    app.assertCleanConsole();
  });
});
