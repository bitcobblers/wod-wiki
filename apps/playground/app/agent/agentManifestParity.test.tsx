/**
 * WW-153: Contract test enforcing exact 1:1 parity across:
 * 1. `DOMAIN_AGENT_TOOLS` (29 portable domain tools)
 * 2. `exportPlaygroundUiToolsManifest()` (15 UI tools: 7 always-mounted + 8 route-scoped)
 * 3. Static Layer 4 discovery files (`apps/playground/public/.well-known/agent-capabilities.json`,
 *    `apps/playground/public/llms.txt`, `apps/playground/public/llms-full.txt`)
 * 4. Live `<PlaygroundAgentProvider />` registrations on `navigator.modelContext.getTools()`
 *    both at baseline (36 tools) and with all route/surface bridges mounted (44 tools).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { act, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DOMAIN_AGENT_TOOLS } from '@bitcobblers/wod-wiki-engine/agent';
import {
  registerActiveEditorBridge,
  registerActiveExplorerBridge,
  registerActivePeekBridge,
  registerActiveResultsBridge,
  registerActiveStreamBridge,
} from '@/agent/surfaceBridges';
import { useClockController, type ClockSnapshot } from '@/clock/clockCommands';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { PlaygroundAgentProvider } from './PlaygroundAgentProvider';
import { exportPlaygroundUiToolsManifest } from './uiToolSpecs';

const PUBLIC_DIR = resolve(import.meta.dirname, '../../public');

interface CapabilitiesJson {
  domainTools: Array<{ name: string }>;
  uiTools: Array<{ name: string; mountScope: string; mountedOnHome?: boolean }>;
}

function createTrackingModelContext() {
  const tools = new Map<string, { name: string }>();
  return {
    __isBrowserMcpServer: true,
    async registerTool(tool: { name: string }, options?: { signal?: AbortSignal }) {
      const entry = { name: tool.name };
      const unregister = () => {
        if (tools.get(tool.name) === entry) {
          tools.delete(tool.name);
        }
      };
      if (options?.signal?.aborted) {
        return { unregister };
      }
      tools.set(tool.name, entry);
      options?.signal?.addEventListener('abort', unregister, { once: true });
      return { unregister };
    },
    getTools: async () => [...tools.values()],
    listTools: () => [...tools.values()],
    executeTool: async () => JSON.stringify({ ok: true }),
  };
}

const sampleClockSnapshot: ClockSnapshot = {
  runId: 'run-parity-test',
  phase: 'live',
  status: 'running',
  canNext: true,
  canStop: true,
  stopRequested: false,
  reps: [],
  selectedOccurrenceId: null,
  entry: null,
  error: null,
  saving: false,
};

const ClockBridgeMount: React.FC<{ onController: (setActive: (next: boolean) => void) => void }> = ({
  onController,
}) => {
  const [active, setActive] = React.useState(false);
  React.useEffect(() => {
    onController(setActive);
  }, [onController]);
  useClockController(active ? sampleClockSnapshot : null, () => true);
  return null;
};

describe('WebMCP / llms.txt / agent-capabilities.json parity (WW-153)', () => {
  afterEach(() => {
    const docAny = document as unknown as Record<string, unknown>;
    const navAny = navigator as unknown as Record<string, unknown>;
    delete docAny.modelContext;
    delete navAny.modelContext;
    delete navAny.modelContextTesting;
  });

  it('keeps static discovery files 1:1 with DOMAIN_AGENT_TOOLS, exportPlaygroundUiToolsManifest(), and live Home (/) inventory', () => {
    const domainNames = DOMAIN_AGENT_TOOLS.map((t) => t.name).sort();
    const uiSpecs = exportPlaygroundUiToolsManifest();
    const uiNames = uiSpecs.map((t) => t.name).sort();
    const alwaysNames = uiSpecs
      .filter((t) => t.mountScope.startsWith('always'))
      .map((t) => t.name)
      .sort();
    const routeScopedNames = uiSpecs
      .filter((t) => !t.mountScope.startsWith('always'))
      .map((t) => t.name)
      .sort();
    const homeUiNames = uiSpecs
      .filter((t) => t.mountedOnHome === true)
      .map((t) => t.name)
      .sort();
    const fullUnionCount = domainNames.length + uiNames.length;
    const liveHomeCount = domainNames.length + homeUiNames.length;

    // Canonical counts (29 domain + 15 UI = 44 full union; 7 always-mounted + 8 route-scoped; 11 UI / 40 total on live Home `/`)
    expect(domainNames).toHaveLength(29);
    expect(uiNames).toHaveLength(15);
    expect(alwaysNames).toHaveLength(7);
    expect(routeScopedNames).toHaveLength(8);
    expect(homeUiNames).toHaveLength(11);
    expect(fullUnionCount).toBe(44);
    expect(liveHomeCount).toBe(40);

    // 1. /.well-known/agent-capabilities.json matches 1:1 including mountedOnHome flags
    const capabilities = JSON.parse(
      readFileSync(resolve(PUBLIC_DIR, '.well-known/agent-capabilities.json'), 'utf8'),
    ) as CapabilitiesJson;
    expect(capabilities.domainTools.map((t) => t.name).sort()).toEqual(domainNames);
    expect(capabilities.uiTools.map((t) => t.name).sort()).toEqual(uiNames);
    expect(
      capabilities.uiTools
        .filter((t) => t.mountedOnHome === true)
        .map((t) => t.name)
        .sort(),
    ).toEqual(homeUiNames);

    // 2. /llms.txt advertises exact full-union and live Home (`/`) counts and tool names (WW-275)
    const llmsTxt = readFileSync(resolve(PUBLIC_DIR, 'llms.txt'), 'utf8');
    expect(llmsTxt).toContain(
      `${domainNames.length} portable domain tools + ${uiNames.length} live React UI/Clock tools (${alwaysNames.length} always-mounted + ${routeScopedNames.length} route-scoped) (${liveHomeCount} mounted on /, ${fullUnionCount} union across all routes)`,
    );
    expect(llmsTxt).toContain(
      `Live Home (\`/\`): **${liveHomeCount} tools** (${domainNames.length} domain + ${homeUiNames.length} UI)`,
    );
    expect(llmsTxt).toContain(
      `Full union (all routes): **${fullUnionCount} tools** (${domainNames.length} domain + ${uiNames.length} UI)`,
    );
    expect(llmsTxt).toContain(`Always-mounted (${alwaysNames.length})`);
    expect(llmsTxt).toContain(`Route/surface-scoped (${routeScopedNames.length}`);
    for (const uiName of uiNames) {
      expect(llmsTxt).toContain(`\`${uiName}\``);
    }

    // 3. /llms-full.txt documents every single domain and UI tool with exact heading and live Home counts
    const llmsFull = readFileSync(resolve(PUBLIC_DIR, 'llms-full.txt'), 'utf8');
    expect(llmsFull).toContain(`Portable Domain Tools (${domainNames.length} tools`);
    expect(llmsFull).toContain(`Live Browser UI Tools (${uiNames.length} tools`);
    expect(llmsFull).toContain(
      `Live Home (\`/\`): **${liveHomeCount} tools** (${domainNames.length} domain + ${homeUiNames.length} UI)`,
    );
    for (const name of [...domainNames, ...uiNames]) {
      expect(llmsFull).toContain(`### \`${name}\``);
    }
  });

  it('registers exact 36 baseline, 40 live Home (/), and 44 full-union tools on navigator.modelContext', async () => {
    const mc = createTrackingModelContext();
    (document as unknown as Record<string, unknown>).modelContext = mc;

    const domainNames = DOMAIN_AGENT_TOOLS.map((t) => t.name);
    const uiSpecs = exportPlaygroundUiToolsManifest();
    const alwaysNames = uiSpecs.filter((t) => t.mountScope.startsWith('always')).map((t) => t.name);
    const homeUiNames = uiSpecs.filter((t) => t.mountedOnHome === true).map((t) => t.name);
    const expectedBaseline = [...domainNames, ...alwaysNames].sort();
    const expectedHomeLive = [...domainNames, ...homeUiNames].sort();
    const expectedFullUnion = [...domainNames, ...uiSpecs.map((t) => t.name)].sort();

    let host: PlaygroundRenderResult | undefined;
    let setClockActive: ((next: boolean) => void) | undefined;
    const cleanups: Array<() => void> = [];
    try {
      host = await renderWithPlaygroundHost(
        <>
          <ClockBridgeMount onController={(fn) => { setClockActive = fn; }} />
          <PlaygroundAgentProvider />
        </>,
        { route: '/' },
      );

      const navMc = (navigator as Navigator & {
        modelContext?: { getTools: () => Promise<Array<{ name: string }>> };
      }).modelContext;
      expect(navMc).toBeDefined();

      // 1. Baseline (no route-scoped bridges mounted): exact 36 tools (29 domain + 7 always-mounted)
      await waitFor(async () => {
        const live = (await navMc!.getTools()).map((t) => t.name).sort();
        expect(live).toEqual(expectedBaseline);
      });
      expect(expectedBaseline).toHaveLength(36);

      // 2. Live Home (`/`) bridges (AppContent peek + HomeTour NoteEditor): exact 40 tools matching llms.txt
      act(() => {
        cleanups.push(
          registerActiveEditorBridge({
            noteId: 'home-tour-note',
            readonly: false,
            getValue: () => '',
            getView: () => null,
            getBlocks: () => [],
            applyEdit: async () => {},
            undoEdit: () => false,
            startLiveWorkout: async () => ({ started: false }),
          }),
          registerActivePeekBridge({
            getTarget: () => null,
            openPeek: () => {},
            closePeek: () => {},
          }),
        );
      });

      await waitFor(async () => {
        const live = (await navMc!.getTools()).map((t) => t.name).sort();
        expect(live).toEqual(expectedHomeLive);
      });
      expect(expectedHomeLive).toHaveLength(40);

      // 3. Mount remaining route/surface bridges simultaneously -> all 8 route-scoped tools appear (44 total)
      act(() => {
        setClockActive?.(true);
        cleanups.push(
          registerActiveStreamBridge({
            route: '/notebooks',
            defaultQuery: ':notebook',
            query: ':notebook',
            loading: false,
            layout: 'cards',
            availableLayouts: ['cards', 'rows'],
            setQuery: () => {},
            setLayout: () => {},
            setGroupBy: () => {},
          }),
          registerActiveExplorerBridge({
            draft: ':session',
            submitted: ':session',
            weeks: 8,
            loading: false,
            saveReady: true,
            setDraft: () => {},
            submit: () => {},
            setWeeks: () => {},
            openSaveDialog: () => {},
            openQuerySettings: () => {},
          }),
          registerActiveResultsBridge({
            resultId: 'parity-res',
            activeTab: 'splits',
            mobileViewMode: 'grid',
            sourceDrawerOpen: false,
            addToDashboardOpen: false,
            setTab: () => {},
            setMobileViewMode: () => {},
            openSourceDrawer: () => {},
            openAddToDashboard: () => {},
            closeModals: () => {},
          }),
        );
      });

      await waitFor(async () => {
        const live = (await navMc!.getTools()).map((t) => t.name).sort();
        expect(live).toEqual(expectedFullUnion);
      });
      expect(expectedFullUnion).toHaveLength(44);

      // Unmount all route bridges -> cleanly returns to exact 36 baseline tools
      act(() => {
        setClockActive?.(false);
        while (cleanups.length > 0) cleanups.pop()!();
      });

      await waitFor(async () => {
        const live = (await navMc!.getTools()).map((t) => t.name).sort();
        expect(live).toEqual(expectedBaseline);
      });
    } finally {
      while (cleanups.length > 0) cleanups.pop()!();
      await host?.cleanup();
    }
  });
});
