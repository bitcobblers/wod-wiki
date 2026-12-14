/**
 * WW-025: `installModelContextExecuteToolAdapter` normalizes the three
 * `modelContext.executeTool` call shapes agents actually use, so arguments
 * reach tool handlers instead of being defaulted to `{}` by the polyfill.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportAgentCapabilitiesManifest, requireDestructiveConfirmation, wodNoteDeleteTool, wodNotebookDeleteTool, wodNotebookSaveTool } from '@bitcobblers/wod-wiki-engine/agent';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { useClockController, type ClockCommand, type ClockSnapshot } from '@/clock/clockCommands';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { SettingsPage } from '../pages/SettingsPage';
import { AgentConfirmHost, requestAgentConfirmation, isAgentConfirmHostMounted } from './AgentConfirmHost';
import {
  PlaygroundAgentProvider,
  installModelContextExecuteToolAdapter,
  uiSdkAgent,
} from './PlaygroundAgentProvider';
import { exportPlaygroundUiToolsManifest } from './uiToolSpecs';

interface FakeRegisteredTool {
  name: string;
  title: string;
  description: string;
  origin: string;
  window: unknown;
}

function makeRegisteredTool(name: string): FakeRegisteredTool {
  return {
    name,
    title: name,
    description: `${name} tool`,
    origin: 'http://localhost/',
    window: globalThis.window,
  };
}

interface FakeModelContext {
  __isBrowserMcpServer: boolean;
  registerTool: () => Promise<{ unregister(): void }>;
  getTools: () => Promise<FakeRegisteredTool[]>;
  executeTool: (...args: unknown[]) => Promise<unknown>;
}

function makeFakeModelContext(tools: FakeRegisteredTool[]) {
  const calls: Array<{ thisArg: unknown; args: unknown[] }> = [];
  const originalExecute = async function (this: unknown, ...args: unknown[]) {
    const [tool, input] = args as [FakeRegisteredTool, object | undefined];
    calls.push({ thisArg: this, args: [tool, input] });
    return JSON.stringify({ tool: tool.name, input: input ?? null });
  };
  const mc: FakeModelContext = {
    __isBrowserMcpServer: true,
    registerTool: async () => ({ unregister() {} }),
    getTools: async () => tools,
    executeTool: originalExecute,
  };
  return { mc, calls };
}

describe('installModelContextExecuteToolAdapter (WW-025)', () => {
  it('passes canonical (descriptor, input) calls straight through and unwraps JSON results (WW-130)', async () => {
    const tools = [makeRegisteredTool('ui_preferences')];
    const { mc, calls } = makeFakeModelContext(tools);
    installModelContextExecuteToolAdapter(mc);

    const result = await mc.executeTool(tools[0], { action: 'set', theme: 'dark' });

    expect(result).toEqual({ tool: 'ui_preferences', input: { action: 'set', theme: 'dark' } });
    expect(calls).toHaveLength(1);
    expect(calls[0].thisArg).toBe(mc);
    expect(calls[0].args[0]).toBe(tools[0]);
    expect(calls[0].args[1]).toEqual({ action: 'set', theme: 'dark' });
  });

  it('resolves (toolName, input) calls against getTools descriptors', async () => {
    const tools = [makeRegisteredTool('ui_navigate')];
    const { mc, calls } = makeFakeModelContext(tools);
    installModelContextExecuteToolAdapter(mc);

    const result = await mc.executeTool('ui_navigate', { path: '/journal' });

    expect(result).toEqual({ tool: 'ui_navigate', input: { path: '/journal' } });
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0]).toBe(tools[0]);
    expect(calls[0].args[1]).toEqual({ path: '/journal' });
  });

  it('delivers single-envelope { name, arguments } inputs to the tool handler', async () => {
    const tools = [makeRegisteredTool('ui_preferences')];
    const { mc, calls } = makeFakeModelContext(tools);
    installModelContextExecuteToolAdapter(mc);

    const result = await mc.executeTool({
      name: 'ui_preferences',
      arguments: { action: 'set', theme: 'dark' },
    });

    expect(result).toEqual({ tool: 'ui_preferences', input: { action: 'set', theme: 'dark' } });
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0]).toBe(tools[0]);
    expect(calls[0].args[1]).toEqual({ action: 'set', theme: 'dark' });
  });

  it('parses stringified envelope inputs and accepts input/params/args aliases', async () => {
    const tools = [makeRegisteredTool('ui_navigate')];
    const { mc, calls } = makeFakeModelContext(tools);
    installModelContextExecuteToolAdapter(mc);

    await mc.executeTool({ name: 'ui_navigate', arguments: JSON.stringify({ path: '/dashboards' }) });
    await mc.executeTool({ name: 'ui_navigate', input: { path: '/a' } });
    await mc.executeTool({ name: 'ui_navigate', params: { path: '/b' } });

    expect(calls.map((c) => c.args[1])).toEqual([
      { path: '/dashboards' },
      { path: '/a' },
      { path: '/b' },
    ]);
  });

  it('is idempotent: StrictMode re-install never double-wraps', async () => {
    const tools = [makeRegisteredTool('ui_preferences')];
    const { mc, calls } = makeFakeModelContext(tools);
    installModelContextExecuteToolAdapter(mc);
    const wrapped = mc.executeTool;
    installModelContextExecuteToolAdapter(mc);
    installModelContextExecuteToolAdapter(mc);

    expect(mc.executeTool).toBe(wrapped);
    await mc.executeTool(tools[0], { action: 'status' });
    expect(calls).toHaveLength(1);
  });

  it('rejects unknown tool names with a helpful error', async () => {
    const { mc } = makeFakeModelContext([makeRegisteredTool('ui_preferences')]);
    installModelContextExecuteToolAdapter(mc);

    await expect(mc.executeTool('no_such_tool', {})).rejects.toThrow('no registered tool named "no_such_tool"');
  });

  it('normalizes ui_navigate { href } alias (relative or full URL) into { path }', async () => {
    const { mc, calls } = makeFakeModelContext([makeRegisteredTool('ui_navigate')]);
    installModelContextExecuteToolAdapter(mc);

    await mc.executeTool({ name: 'ui_navigate', arguments: { href: 'https://wod.wiki/journal?q=test#top' } });
    expect(calls[0].args[1]).toEqual({
      href: 'https://wod.wiki/journal?q=test#top',
      path: '/journal?q=test#top',
    });
  });

  it('installs a callTool alias that normalizes (name, args) and { name, arguments } (WW-112)', async () => {
    const tools = [makeRegisteredTool('ui_navigate')];
    const { mc, calls } = makeFakeModelContext(tools);
    installModelContextExecuteToolAdapter(mc);
    const mcWithCall = mc as typeof mc & { callTool?: (...args: unknown[]) => Promise<unknown> };

    expect(typeof mcWithCall.callTool).toBe('function');
    await mcWithCall.callTool!('ui_navigate', { path: '/notes' });
    await mcWithCall.callTool!({ name: 'ui_navigate', arguments: { path: '/efforts' } });
    expect(calls).toHaveLength(2);
    expect(calls[0].args[1]).toEqual({ path: '/notes' });
    expect(calls[1].args[1]).toEqual({ path: '/efforts' });
  });

  it('unwraps double-encoded MCP CallToolResult strings from webmcp-polyfill on both executeTool and callTool (WW-130)', async () => {
    const tools = [makeRegisteredTool('wod_notebook_list')];
    const mcpEnvelope = {
      content: [{ type: 'text', text: JSON.stringify({ notebooks: [{ slug: 'journal' }] }) }],
      structuredContent: { notebooks: [{ slug: 'journal' }] },
    };
    const mc: FakeModelContext & { callTool?: (...args: unknown[]) => Promise<unknown> } = {
      __isBrowserMcpServer: true,
      registerTool: async () => ({ unregister() {} }),
      getTools: async () => tools,
      executeTool: async () => JSON.stringify(mcpEnvelope),
    };
    installModelContextExecuteToolAdapter(mc);

    const viaExecute = await mc.executeTool('wod_notebook_list', {});
    const viaCall = await mc.callTool!('wod_notebook_list', {});

    expect(typeof viaExecute).toBe('object');
    expect(viaExecute).toEqual(mcpEnvelope);
    expect(typeof viaCall).toBe('object');
    expect(viaCall).toEqual(mcpEnvelope);
  });

  it('WW-187: delivers secondArg input when firstArg is a plain listTools() descriptor without origin/window', async () => {
    const tools = [makeRegisteredTool('ui_clock_control')];
    const { mc, calls } = makeFakeModelContext(tools);
    installModelContextExecuteToolAdapter(mc);

    // listTools() entries expose `{ name, title, description, inputSchema }` without `origin`/`window`.
    const listToolsItem = {
      name: 'ui_clock_control',
      title: 'Control Live Workout Clock',
      description: 'Dispatch clock commands',
    };
    await mc.executeTool(listToolsItem, { command: 'status' });

    expect(calls).toHaveLength(1);
    expect(calls[0].args[0]).toBe(tools[0]);
    expect(calls[0].args[1]).toEqual({ command: 'status' });
  });
});

describe('PlaygroundAgentProvider modelContext wiring (WW-025)', () => {
  afterEach(() => {
    const docAny = document as unknown as Record<string, unknown>;
    const navAny = navigator as unknown as Record<string, unknown>;
    delete docAny.modelContext;
    delete navAny.modelContext;
    delete navAny.modelContextTesting;
  });

  it('wraps document.modelContext (and a distinct navigator.modelContext) and exposes navigator.modelContextTesting on mount (WW-112)', async () => {
    const docTools = [makeRegisteredTool('ui_preferences')];
    const navTools = [makeRegisteredTool('ui_navigate')];
    const docFake = makeFakeModelContext(docTools);
    const navFake = makeFakeModelContext(navTools);
    (document as unknown as Record<string, unknown>).modelContext = docFake.mc;
    Object.defineProperty(navigator, 'modelContext', { configurable: true, value: navFake.mc });

    let host: PlaygroundRenderResult | undefined;
    try {
      host = await renderWithPlaygroundHost(<PlaygroundAgentProvider />, { route: '/' });

      // Both distinct contexts are installed; wrapped executeTool normalizes
      // envelope calls end-to-end through the provider's own effect.
      await expect(docFake.mc.executeTool({ name: 'ui_preferences', arguments: { action: 'status' } })).resolves.toBeTruthy();
      expect(docFake.calls[0].args[0]).toBe(docTools[0]);
      expect(docFake.calls[0].args[1]).toEqual({ action: 'status' });

      await expect(navFake.mc.executeTool('ui_navigate', { path: '/journal' })).resolves.toBeTruthy();
      expect(navFake.calls[0].args[0]).toBe(navTools[0]);
      expect(navFake.calls[0].args[1]).toEqual({ path: '/journal' });

      const testing = (navigator as Navigator & {
        modelContextTesting?: {
          listTools: () => Promise<FakeRegisteredTool[]>;
          executeTool: (...args: unknown[]) => Promise<string>;
          callTool: (...args: unknown[]) => Promise<string>;
        };
      }).modelContextTesting;
      expect(testing).toBeDefined();
      expect(await testing!.listTools()).toEqual(navTools);
      await expect(testing!.callTool('ui_navigate', { path: '/dashboards' })).resolves.toBeTruthy();
      expect(navFake.calls[1].args[1]).toEqual({ path: '/dashboards' });
    } finally {
      await host?.cleanup();
    }
  });

  it('WW-112/WW-259: shadows inherited Navigator.prototype.modelContext with document.modelContext without reading prototype getter', async () => {
    const docTools = [makeRegisteredTool('ui_preferences')];
    const docFake = makeFakeModelContext(docTools);
    (document as unknown as Record<string, unknown>).modelContext = docFake.mc;

    const protoGetter = vi.fn(() => ({
      getTools: async () => [],
      listTools: () => [],
      executeTool: async () => {
        throw new Error('empty prototype modelContext');
      },
    }));
    const navProto = Object.getPrototypeOf(navigator) as Record<string, unknown>;
    const prevProtoDesc = Object.getOwnPropertyDescriptor(navProto, 'modelContext');
    Object.defineProperty(navProto, 'modelContext', {
      configurable: true,
      enumerable: true,
      get: protoGetter,
    });

    let host: PlaygroundRenderResult | undefined;
    try {
      host = await renderWithPlaygroundHost(<PlaygroundAgentProvider />, { route: '/' });

      expect(protoGetter).not.toHaveBeenCalled();
      const navMc = (navigator as Navigator & {
        modelContext?: {
          getTools: () => Promise<FakeRegisteredTool[]>;
          executeTool: (...args: unknown[]) => Promise<unknown>;
        };
      }).modelContext;
      expect(navMc).toBe(docFake.mc);
      expect(await navMc!.getTools()).toEqual(docTools);
      const out = await navMc!.executeTool('ui_preferences', { action: 'set', theme: 'dark' });
      expect(out).toEqual({ tool: 'ui_preferences', input: { action: 'set', theme: 'dark' } });
      expect(docFake.calls[0].args[0]).toBe(docTools[0]);
      expect(protoGetter).not.toHaveBeenCalled();
    } finally {
      await host?.cleanup();
      delete (navigator as unknown as Record<string, unknown>).modelContext;
      delete (navigator as unknown as Record<string, unknown>).modelContextTesting;
      if (prevProtoDesc) {
        Object.defineProperty(navProto, 'modelContext', prevProtoDesc);
      } else {
        delete navProto.modelContext;
      }
    }
  });

  it('registers ui-sdk snapshot/act/query tools and drives Settings controls + AgentConfirmHost gate', async () => {
    const registeredNames: string[] = [];
    const docFake = makeFakeModelContext([]);
    docFake.mc.registerTool = async (tool?: { name?: string }) => {
      if (tool?.name) registeredNames.push(tool.name);
      return { unregister() {} };
    };
    (document as unknown as Record<string, unknown>).modelContext = docFake.mc;
    const onDanger = vi.fn();

    let host: PlaygroundRenderResult | undefined;
    try {
      host = await renderWithPlaygroundHost(
        <>
          <PlaygroundAgentProvider />
          <AgentConfirmHost />
          <SettingsPage />
          <Button
            variant="destructive"
            data-agent-confirm="Permanently deletes the test notebook"
            onClick={onDanger}
          >
            Delete test notebook
          </Button>
        </>,
        { route: '/settings/system' },
      );

      expect(registeredNames).toEqual(expect.arrayContaining(['snapshot', 'act', 'query']));

      const components = uiSdkAgent
        .snapshot()
        .filter((entry) => !entry.offPage && entry.component !== 'more');
      for (const entry of components) {
        expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
      }
      const labels = components.map((entry) => entry.label);
      for (const expected of [
        'Workout Sound Effects',
        'Debug Mode',
        'Share Anonymous Usage Statistics',
        'Reset & Clear Cache',
        'Delete test notebook',
      ]) {
        expect(labels, `${expected} missing from snapshot`).toContain(expected);
      }

      const debugSwitch = screen.getByTestId('debug-mode-toggle');
      const beforeDebug = debugSwitch.getAttribute('aria-checked');
      const toggleResult = await uiSdkAgent.act({
        steps: [{ ref: 'Debug Mode', action: 'toggle' }],
      });
      expect(toggleResult.ok, toggleResult.error?.message).toBe(true);
      expect(debugSwitch.getAttribute('aria-checked')).toBe(
        beforeDebug === 'true' ? 'false' : 'true',
      );

      const deniedPromise = uiSdkAgent.act({
        steps: [{ ref: 'Delete test notebook', action: 'press' }],
      });
      const denyBtn = await screen.findByTestId('agent-confirm-cancel');
      fireEvent.click(denyBtn);
      const deniedResult = await deniedPromise;
      expect(deniedResult.ok).toBe(false);
      expect(onDanger).not.toHaveBeenCalled();

      const approvedPromise = uiSdkAgent.act({
        steps: [{ ref: 'Delete test notebook', action: 'press' }],
      });
      const approveBtn = await screen.findByTestId('agent-confirm-approve');
      fireEvent.click(approveBtn);
      const approvedResult = await approvedPromise;
      expect(approvedResult.ok, approvedResult.error?.message).toBe(true);
      expect(onDanger).toHaveBeenCalledTimes(1);
    } finally {
      await host?.cleanup();
    }
  });

  it('WW-182/WW-179: AgentConfirmHost awaits human Approve beyond 1.5s for wod_note_delete and wod_notebook_delete, and dismisses dialog on timeout abort', async () => {
    expect(isAgentConfirmHostMounted()).toBe(false);
    let host: PlaygroundRenderResult | undefined;
    try {
      host = await renderWithPlaygroundHost(
        <>
          <PlaygroundAgentProvider />
          <AgentConfirmHost />
        </>,
        {
          route: '/journal',
          world: {
            notes: [
              { id: 'qa-del-note', title: 'QA Delete Note', rawContent: '# QA Delete Note' },
            ],
          },
        },
      );

      expect(isAgentConfirmHostMounted()).toBe(true);
      const createdNb = await wodNotebookSaveTool.execute(
        { action: 'create', name: 'QA Delete Nb' },
        { storage: host.storage },
      );

      // 1. Timeout aborts cleanly and closes AgentConfirmHost dialog (no orphaned Approve button)
      await expect(
        requireDestructiveConfirmation(
          {
            storage: host.storage,
            confirmTimeoutMs: 40,
            confirmDestructive: (req, signal) => requestAgentConfirmation(req, undefined, signal),
          },
          { action: 'wod_note_delete', targetId: 'qa-del-note', summary: 'Delete timeout check' },
        ),
      ).rejects.toThrow(/Pass confirmId="qa-del-note"/);
      expect(screen.queryByTestId('agent-confirm-dialog')).toBeNull();

      // 2. Approval on wod_note_delete after slow human pause deletes the note cleanly
      const deleteNotePromise = wodNoteDeleteTool.execute(
        { noteId: 'qa-del-note' },
        {
          storage: host.storage,
          confirmTimeoutMs: 25_000,
          confirmDestructive: (req, signal) => requestAgentConfirmation(req, undefined, signal),
        },
      );
      const approveNoteBtn = await screen.findByTestId('agent-confirm-approve');
      fireEvent.click(approveNoteBtn);
      await expect(deleteNotePromise).resolves.toMatchObject({ noteId: 'qa-del-note', deleted: true });
      expect(await host.storageService.getNote('qa-del-note')).toBeUndefined();

      // 3. Approval on wod_notebook_delete deletes user notebook cleanly and clears pendingConfirmation in AgentStateScript
      const targetNbId = (createdNb as { notebookId: string }).notebookId;
      const deleteNbPromise = wodNotebookDeleteTool.execute(
        { notebookId: targetNbId },
        {
          storage: host.storage,
          confirmTimeoutMs: 25_000,
          confirmDestructive: (req, signal) => requestAgentConfirmation(req, undefined, signal),
        },
      );
      const approveNbBtn = await screen.findByTestId('agent-confirm-approve');
      await waitFor(() => {
        expect((host.readAgentViewState() as { pendingConfirmation?: { targetId: string } | null }).pendingConfirmation).toMatchObject({
          action: 'wod_notebook_delete',
          targetId: targetNbId,
        });
      });
      fireEvent.click(approveNbBtn);
      await expect(deleteNbPromise).resolves.toMatchObject({ notebookId: targetNbId, deleted: true });
      expect((host.readAgentViewState() as { pendingConfirmation?: unknown }).pendingConfirmation).toBeNull();
    } finally {
      await host?.cleanup();
    }
  });

  it('WW-187: ui_clock_control returns non-empty structuredContent + snapshot even when entry has undefined optional fields', async () => {
    const registeredTools = new Map<string, { execute: (args: unknown) => Promise<unknown> }>();
    const docFake = makeFakeModelContext([]);
    docFake.mc.registerTool = async (tool?: { name?: string; execute?: (args: unknown) => Promise<unknown> }) => {
      if (tool?.name && tool.execute) {
        registeredTools.set(tool.name, { execute: tool.execute });
      }
      return { unregister() {} };
    };
    (document as unknown as Record<string, unknown>).modelContext = docFake.mc;

    const commandsReceived: ClockCommand[] = [];
    const baseSnapshot: ClockSnapshot = {
      runId: 'run-ww187-test',
      phase: 'live',
      status: 'running',
      canNext: true,
      canStop: true,
      stopRequested: false,
      reps: [{ occurrenceId: 'occ-1', label: 'Burpees', actual: null, target: 10 }],
      selectedOccurrenceId: 'occ-1',
      entry: {
        fieldId: 'reps-1',
        label: 'Burpees',
        metricType: 'reps',
        domain: 'integer',
        intent: 'actual',
        required: false,
        value: null,
        unit: 'reps',
        index: 0,
        total: 1,
        alternatives: undefined,
        selectedIndex: undefined,
      },
      error: null,
      saving: false,
    };

    const TestClockHarness: React.FC = () => {
      useClockController(baseSnapshot, (cmd) => {
        commandsReceived.push(cmd);
        return true;
      });
      return null;
    };

    let host: PlaygroundRenderResult | undefined;
    try {
      host = await renderWithPlaygroundHost(
        <>
          <TestClockHarness />
          <PlaygroundAgentProvider />
        </>,
        { route: '/journal' },
      );

      await waitFor(() => {
        expect(registeredTools.has('ui_clock_control')).toBe(true);
      });

      const clockTool = registeredTools.get('ui_clock_control')!;
      const statusOut = (await clockTool.execute({ command: 'status' })) as {
        content?: Array<{ text?: string }>;
        structuredContent?: { accepted?: boolean; command?: string; snapshot?: ClockSnapshot };
      };
      expect(statusOut.structuredContent).toMatchObject({
        accepted: true,
        command: 'status',
        snapshot: { runId: 'run-ww187-test', phase: 'live', status: 'running' },
      });
      expect(statusOut.content?.[0]?.text).toContain('run-ww187-test');

      const nextOut = (await clockTool.execute({ command: 'next' })) as {
        structuredContent?: { accepted?: boolean; command?: string; snapshot?: ClockSnapshot };
      };
      expect(commandsReceived).toEqual([{ kind: 'next' }]);
      expect(nextOut.structuredContent).toMatchObject({
        accepted: true,
        command: 'next',
        snapshot: { runId: 'run-ww187-test' },
      });
    } finally {
      await host?.cleanup();
    }
  });

  it('WW-241: exposes plain-object JSON inputSchemas for every domain + UI WebMCP tool and documents document.modelContext in Settings', async () => {
    const manifest = exportAgentCapabilitiesManifest({
      uiTools: exportPlaygroundUiToolsManifest(),
    });
    const allTools = [...manifest.domainTools, ...(manifest.uiTools ?? [])];
    expect(allTools.length).toBeGreaterThanOrEqual(36);
    for (const tool of allTools) {
      const roundTripped = JSON.parse(JSON.stringify(tool.inputSchema)) as Record<string, unknown>;
      expect(typeof roundTripped).toBe('object');
      expect(roundTripped).not.toBeNull();
      expect(Array.isArray(roundTripped)).toBe(false);
      expect(roundTripped['type']).toBe('object');
    }

    const registeredTools = new Map<string, { execute: (input: Record<string, unknown>) => Promise<unknown> }>();
    const docFake = makeFakeModelContext([]);
    docFake.mc.registerTool = async (descriptor?: {
      name: string;
      execute: (input: Record<string, unknown>) => Promise<unknown>;
    }) => {
      if (descriptor) registeredTools.set(descriptor.name, descriptor);
      return { unregister() { if (descriptor) registeredTools.delete(descriptor.name); } };
    };
    const prevModelContext = (document as unknown as Record<string, unknown>).modelContext;
    (document as unknown as Record<string, unknown>).modelContext = docFake.mc;

    const host = await renderWithPlaygroundHost(
      <>
        <PlaygroundAgentProvider />
        <SettingsPage />
      </>,
      { route: '/settings/system' },
    );
    try {
      const debugToggle = screen.getByTestId('debug-mode-toggle');
      if (debugToggle.getAttribute('aria-checked') !== 'true') {
        fireEvent.click(debugToggle);
      }
      const inspector = await screen.findByTestId('webmcp-debug-inspector');
      expect(inspector.textContent).toContain('document.modelContext');
      expect(inspector.textContent).not.toContain('navigator.modelContext');

      await waitFor(() => {
        expect(registeredTools.has('ui_get_view_context')).toBe(true);
      });
      const ctxTool = registeredTools.get('ui_get_view_context')!;
      const ctxResult = (await ctxTool.execute({})) as {
        structuredContent?: { settings?: Record<string, unknown> };
      };
      const payload = ctxResult.structuredContent ?? (ctxResult as unknown as { settings?: Record<string, unknown> });
      expect(payload.settings).toMatchObject({
        section: 'system',
        debugMode: true,
        resetDialogOpen: false,
      });
    } finally {
      await host.cleanup();
      (document as unknown as Record<string, unknown>).modelContext = prevModelContext;
    }
  });
});
