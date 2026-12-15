import { describe, expect, it, vi } from 'vitest';
import {
  installModelContextBridge,
  installModelContextExecuteToolAdapter,
  parseExecuteToolArgs,
} from './modelContextAdapter';
import { patchNativeModelContext } from './patchNativeModelContext';
import { uiNavigateSchema } from './uiToolSpecs';

interface FakeRegisteredTool {
  name: string;
  title: string;
  description: string;
  origin: string;
  window: unknown;
}

interface NativeToolEntry {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

function makeRegisteredTool(name: string): FakeRegisteredTool {
  return {
    name,
    title: name,
    description: `${name} tool`,
    origin: 'http://localhost/',
    window: {},
  };
}

function makeNativeToolEntry(name: string): NativeToolEntry {
  return {
    name,
    description: `${name} native tool`,
    inputSchema: { type: 'object', properties: {} },
  };
}

function makeBrowserMcpHost(tools: FakeRegisteredTool[]) {
  const calls: Array<{ thisArg: unknown; args: unknown[] }> = [];
  const mc = {
    __isBrowserMcpServer: true,
    getTools: async () => tools,
    listTools: () => tools.map(({ name, title, description }) => ({ name, title, description })),
    executeTool: async function (this: unknown, ...args: unknown[]) {
      calls.push({ thisArg: this, args });
      const [tool, input] = args as [FakeRegisteredTool, Record<string, unknown>];
      return JSON.stringify({ tool: tool.name, input });
    },
  };
  return { mc, calls };
}

function makeNativeChromiumHost(tools: NativeToolEntry[]) {
  const calls: Array<{ thisArg: unknown; args: unknown[] }> = [];
  const mc = {
    getTools: async () => tools,
    executeTool: async function (this: unknown, ...args: unknown[]) {
      const [toolName, inputJson] = args;
      if (typeof toolName !== 'string') {
        throw new TypeError('Native executeTool requires tool name string');
      }
      if (typeof inputJson !== 'string') {
        throw new Error('Failed to parse input arguments');
      }
      const parsed: unknown = JSON.parse(inputJson);
      calls.push({ thisArg: this, args });
      return JSON.stringify({ nativeTool: toolName, parsed });
    },
  };
  return { mc, calls };
}

describe('parseExecuteToolArgs (WW-259)', () => {
  it('normalizes all 6 WebMCP/MCP call shapes including JSON string inputs and ui_navigate href alias', () => {
    const registered = makeRegisteredTool('ui_preferences');
    const nativeEntry = makeNativeToolEntry('ui_navigate');

    expect(parseExecuteToolArgs([registered, { action: 'set', theme: 'dark' }])).toEqual({
      toolName: 'ui_preferences',
      descriptorHint: registered,
      input: { action: 'set', theme: 'dark' },
      extraArgs: [],
    });

    expect(parseExecuteToolArgs([registered, '{"action":"get"}'])).toEqual({
      toolName: 'ui_preferences',
      descriptorHint: registered,
      input: { action: 'get' },
      extraArgs: [],
    });

    const navCall = parseExecuteToolArgs([nativeEntry, { href: 'https://wod.wiki/notebooks?layout=rows#top' }]);
    expect(navCall).toEqual({
      toolName: 'ui_navigate',
      descriptorHint: nativeEntry,
      input: {
        path: '/notebooks?layout=rows#top',
      },
      extraArgs: [],
    });
    expect(uiNavigateSchema.parse(navCall.input)).toEqual({
      path: '/notebooks?layout=rows#top',
    });

    expect(parseExecuteToolArgs(['ui_preferences', { action: 'get' }])).toEqual({
      toolName: 'ui_preferences',
      descriptorHint: undefined,
      input: { action: 'get' },
      extraArgs: [],
    });

    expect(parseExecuteToolArgs(['ui_preferences', '{"action":"set","theme":"light"}'])).toEqual({
      toolName: 'ui_preferences',
      descriptorHint: undefined,
      input: { action: 'set', theme: 'light' },
      extraArgs: [],
    });

    expect(parseExecuteToolArgs([{ name: 'ui_preferences', arguments: '{"action":"get"}' }])).toEqual({
      toolName: 'ui_preferences',
      descriptorHint: { name: 'ui_preferences', arguments: '{"action":"get"}' },
      input: { action: 'get' },
      extraArgs: [],
    });

    expect(parseExecuteToolArgs([{ name: 'ui_preferences', input: { action: 'get' } }]).input).toEqual({
      action: 'get',
    });
    expect(parseExecuteToolArgs([{ name: 'ui_preferences', params: { action: 'get' } }]).input).toEqual({
      action: 'get',
    });
    expect(parseExecuteToolArgs([{ name: 'ui_preferences', args: { action: 'get' } }]).input).toEqual({
      action: 'get',
    });
  });

  it('treats undefined, null, and empty string inputs as {}', () => {
    expect(parseExecuteToolArgs(['ui_preferences', undefined]).input).toEqual({});
    expect(parseExecuteToolArgs(['ui_preferences', null]).input).toEqual({});
    expect(parseExecuteToolArgs(['ui_preferences', '']).input).toEqual({});
    expect(parseExecuteToolArgs([{ name: 'ui_preferences', arguments: '' }]).input).toEqual({});
    expect(parseExecuteToolArgs([{ name: 'ui_preferences', arguments: null }]).input).toEqual({});
  });

  it('throws explicit TypeError for malformed JSON strings instead of coercing to {}', () => {
    expect(() => parseExecuteToolArgs(['ui_preferences', '{not valid json'])).toThrowError(
      new TypeError('executeTool: invalid JSON in input arguments'),
    );
    expect(() => parseExecuteToolArgs([makeRegisteredTool('ui_preferences'), '{bad'])).toThrowError(
      new TypeError('executeTool: invalid JSON in input arguments'),
    );
    expect(() =>
      parseExecuteToolArgs([{ name: 'ui_preferences', arguments: '{malformed' }]),
    ).toThrowError(new TypeError('executeTool: invalid JSON in input arguments'));
    expect(() => parseExecuteToolArgs(['ui_preferences', '123'])).toThrowError(
      new TypeError('executeTool: invalid JSON in input arguments'),
    );
  });
});

describe('installModelContextExecuteToolAdapter (WW-259)', () => {
  it('adapts all 6 call shapes on BrowserMcpServer object-mode hosts', async () => {
    const reg = makeRegisteredTool('ui_preferences');
    const listEntry = makeNativeToolEntry('ui_preferences');
    const { mc, calls } = makeBrowserMcpHost([reg]);
    installModelContextExecuteToolAdapter(mc);

    const r1 = await mc.executeTool(reg, { action: 'set', theme: 'dark' });
    const r2 = await mc.executeTool(reg, JSON.stringify({ action: 'get' }));
    const r3 = await mc.executeTool(listEntry, { action: 'set', theme: 'light' });
    const r4 = await mc.executeTool('ui_preferences', { action: 'get' });
    const r5 = await mc.executeTool('ui_preferences', JSON.stringify({ action: 'set', theme: 'system' }));
    const r6 = await mc.executeTool({ name: 'ui_preferences', arguments: { action: 'get' } });

    expect(r1).toEqual({ tool: 'ui_preferences', input: { action: 'set', theme: 'dark' } });
    expect(r2).toEqual({ tool: 'ui_preferences', input: { action: 'get' } });
    expect(r3).toEqual({ tool: 'ui_preferences', input: { action: 'set', theme: 'light' } });
    expect(r4).toEqual({ tool: 'ui_preferences', input: { action: 'get' } });
    expect(r5).toEqual({ tool: 'ui_preferences', input: { action: 'set', theme: 'system' } });
    expect(r6).toEqual({ tool: 'ui_preferences', input: { action: 'get' } });
    expect(calls).toHaveLength(6);
    for (const c of calls) {
      expect(c.args[0]).toBe(reg);
    }
  });

  it('adapts all 6 call shapes on native Chromium string-arg hosts that reject objects', async () => {
    const nativeEntry = makeNativeToolEntry('ui_preferences');
    const reg = makeRegisteredTool('ui_preferences');
    const { mc, calls } = makeNativeChromiumHost([nativeEntry]);
    installModelContextExecuteToolAdapter(mc);

    const r1 = await mc.executeTool(nativeEntry, { action: 'set', theme: 'dark' });
    const r2 = await mc.executeTool(nativeEntry, JSON.stringify({ action: 'get' }));
    const r3 = await mc.executeTool('ui_preferences', { action: 'set', theme: 'light' });
    const r4 = await mc.executeTool('ui_preferences', JSON.stringify({ action: 'get' }));
    const r5 = await mc.executeTool({ name: 'ui_preferences', arguments: { action: 'set', theme: 'system' } });
    // Even if a caller passes a RegisteredTool-like descriptor to a native host, fallback retries string mode
    const r6 = await mc.executeTool(reg, { action: 'get' });

    expect(r1).toEqual({ nativeTool: 'ui_preferences', parsed: { action: 'set', theme: 'dark' } });
    expect(r2).toEqual({ nativeTool: 'ui_preferences', parsed: { action: 'get' } });
    expect(r3).toEqual({ nativeTool: 'ui_preferences', parsed: { action: 'set', theme: 'light' } });
    expect(r4).toEqual({ nativeTool: 'ui_preferences', parsed: { action: 'get' } });
    expect(r5).toEqual({ nativeTool: 'ui_preferences', parsed: { action: 'set', theme: 'system' } });
    expect(r6).toEqual({ nativeTool: 'ui_preferences', parsed: { action: 'get' } });
    expect(calls).toHaveLength(6);
    for (const c of calls) {
      expect(c.args[0]).toBe('ui_preferences');
      expect(typeof c.args[1]).toBe('string');
    }
  });

  it('auto-retries and caches string mode when a non-BrowserMcpServer host rejects object args', async () => {
    const reg = makeRegisteredTool('ui_preferences');
    const calls: unknown[][] = [];
    const rawExecute = vi.fn(async function (this: unknown, ...args: unknown[]) {
      calls.push(args);
      const [toolName, inputJson] = args;
      if (typeof toolName !== 'string' || typeof inputJson !== 'string') {
        throw new Error('Failed to parse input arguments');
      }
      return JSON.stringify({ nativeTool: toolName, parsed: JSON.parse(inputJson) });
    });
    const mc = {
      getTools: async () => [reg],
      executeTool: rawExecute,
    };
    installModelContextExecuteToolAdapter(mc);

    // First call: descriptor is RegisteredToolLike -> tries object mode -> fails -> retries string mode & caches
    const r1 = await mc.executeTool(reg, { action: 'get' });
    expect(r1).toEqual({ nativeTool: 'ui_preferences', parsed: { action: 'get' } });
    expect(rawExecute).toHaveBeenCalledTimes(2);

    // Second call uses cached string mode directly (only 1 raw call)
    const r2 = await mc.executeTool(reg, { action: 'set', theme: 'dark' });
    expect(r2).toEqual({ nativeTool: 'ui_preferences', parsed: { action: 'set', theme: 'dark' } });
    expect(rawExecute).toHaveBeenCalledTimes(3);
    expect(calls[2]).toEqual(['ui_preferences', JSON.stringify({ action: 'set', theme: 'dark' })]);
  });

  it('rejects malformed JSON strings before dispatching to underlying host', async () => {
    const { mc, calls } = makeBrowserMcpHost([makeRegisteredTool('ui_preferences')]);
    installModelContextExecuteToolAdapter(mc);

    await expect(mc.executeTool('ui_preferences', '{broken')).rejects.toThrowError(
      new TypeError('executeTool: invalid JSON in input arguments'),
    );
    expect(calls).toHaveLength(0);
  });

  it('unwraps patchNativeModelContext descriptors and negotiates (RegisteredToolDeprecated, jsonString) on native Chromium hosts (WW-259)', async () => {
    class FakeRegisteredToolDeprecated {
      readonly #name: string;
      readonly #description: string;
      readonly #inputSchema: string;

      constructor(name: string, description: string, inputSchema: string) {
        this.#name = name;
        this.#description = description;
        this.#inputSchema = inputSchema;
      }

      get name() {
        return this.#name;
      }

      get description() {
        return this.#description;
      }

      get inputSchema() {
        return this.#inputSchema;
      }
    }

    const rawTool = new FakeRegisteredToolDeprecated(
      'ui_navigate',
      'Navigate Playground route',
      '{"type":"object","properties":{"path":{"type":"string"}}}',
    );
    const rawCalls: unknown[][] = [];
    const rawExecute = vi.fn(async function (this: unknown, ...args: unknown[]) {
      rawCalls.push(args);
      const [tool, inputJson] = args;
      if (!(tool instanceof FakeRegisteredToolDeprecated)) {
        throw new TypeError(
          "Failed to execute 'executeTool' on 'ModelContext': parameter 1 is not of type 'RegisteredToolDeprecated'.",
        );
      }
      if (typeof inputJson !== 'string') {
        throw new Error('Failed to parse input arguments');
      }
      const parsed = uiNavigateSchema.parse(JSON.parse(inputJson));
      return JSON.stringify({ navigatedTo: parsed.path, tool: tool.name });
    });

    const nativeMc = {
      getTools: async () => [rawTool],
      executeTool: rawExecute,
    };
    const fakeDoc = { modelContext: nativeMc } as unknown as Document;

    // 1. patchNativeModelContext parses stringified inputSchema and records rawTool WeakMap mapping
    expect(patchNativeModelContext(fakeDoc)).toBe(true);
    // 2. Adapter wraps executeTool
    installModelContextExecuteToolAdapter(nativeMc);

    const [normalizedDescriptor] = await nativeMc.getTools();
    expect(normalizedDescriptor).not.toBe(rawTool);

    // All 6 call shapes + ui_navigate { href } alias succeed via ('descriptor-string') with the authentic WebIDL instance
    const r1 = await nativeMc.executeTool(normalizedDescriptor, { path: '/journal' });
    const r2 = await nativeMc.executeTool(normalizedDescriptor, JSON.stringify({ path: '/notes' }));
    const r3 = await nativeMc.executeTool('ui_navigate', { path: '/notebooks' });
    const r4 = await nativeMc.executeTool('ui_navigate', JSON.stringify({ path: '/dashboards' }));
    const r5 = await nativeMc.executeTool({ name: 'ui_navigate', arguments: { path: '/efforts' } });
    const r6 = await nativeMc.executeTool({
      name: 'ui_navigate',
      arguments: { href: 'https://wod.wiki/sessions?layout=rows#top' },
    });

    expect(r1).toEqual({ navigatedTo: '/journal', tool: 'ui_navigate' });
    expect(r2).toEqual({ navigatedTo: '/notes', tool: 'ui_navigate' });
    expect(r3).toEqual({ navigatedTo: '/notebooks', tool: 'ui_navigate' });
    expect(r4).toEqual({ navigatedTo: '/dashboards', tool: 'ui_navigate' });
    expect(r5).toEqual({ navigatedTo: '/efforts', tool: 'ui_navigate' });
    expect(r6).toEqual({ navigatedTo: '/sessions?layout=rows#top', tool: 'ui_navigate' });

    // Every single call used descriptor-string on try #1 (zero wasted retries) and passed the authentic rawTool
    expect(rawExecute).toHaveBeenCalledTimes(6);
    for (const callArgs of rawCalls) {
      expect(callArgs[0]).toBe(rawTool);
      expect(typeof callArgs[1]).toBe('string');
    }
  });

  it('negotiates (RegisteredToolDeprecated, jsonString) for unpatched native descriptors and does not retry domain/Zod errors (WW-259)', async () => {
    class FakeRegisteredToolDeprecated {
      readonly name: string;
      readonly inputSchema = { type: 'object', properties: { path: { type: 'string' } } };
      constructor(name: string) {
        this.name = name;
      }
    }

    const rawTool = new FakeRegisteredToolDeprecated('ui_navigate');
    const rawExecute = vi.fn(async function (this: unknown, ...args: unknown[]) {
      const [tool, inputJson] = args;
      if (!(tool instanceof FakeRegisteredToolDeprecated)) {
        throw new TypeError(
          "Failed to execute 'executeTool' on 'ModelContext': parameter 1 is not of type 'RegisteredToolDeprecated'.",
        );
      }
      if (typeof inputJson !== 'string') {
        throw new Error('Failed to parse input arguments');
      }
      const parsed = uiNavigateSchema.parse(JSON.parse(inputJson));
      return JSON.stringify({ navigatedTo: parsed.path });
    });

    const nativeMc = {
      getTools: async () => [rawTool],
      executeTool: rawExecute,
    };
    installModelContextExecuteToolAdapter(nativeMc);

    // First call probes name-string (TypeError) -> descriptor-string (succeeds and caches)
    await expect(nativeMc.executeTool('ui_navigate', { path: '/journal' })).resolves.toEqual({
      navigatedTo: '/journal',
    });
    expect(rawExecute).toHaveBeenCalledTimes(2);

    // Second call uses cached descriptor-string directly (1 call)
    await expect(nativeMc.executeTool('ui_navigate', { path: '/notes' })).resolves.toEqual({
      navigatedTo: '/notes',
    });
    expect(rawExecute).toHaveBeenCalledTimes(3);

    // Domain/Zod validation errors rethrow immediately without retrying alternate modes
    const domainErrExecute = vi.fn(async (..._args: unknown[]) => {
      throw new Error('ZodError: path is required');
    });
    const domainMc = {
      getTools: async () => [rawTool],
      executeTool: domainErrExecute,
    };
    installModelContextExecuteToolAdapter(domainMc);
    await expect(domainMc.executeTool('ui_navigate', {})).rejects.toThrow('ZodError: path is required');
    expect(domainErrExecute).toHaveBeenCalledTimes(1);
  });
});

describe('installModelContextBridge (WW-112)', () => {
  it('shadows inherited Navigator.prototype.modelContext with document.modelContext without invoking prototype getter', async () => {
    const protoGetter = vi.fn(() => ({
      getTools: async () => [],
      listTools: () => [],
      executeTool: async () => {
        throw new Error('empty prototype modelContext');
      },
    }));

    const navProto = {};
    Object.defineProperty(navProto, 'modelContext', {
      configurable: true,
      enumerable: true,
      get: protoGetter,
    });
    const fakeNav = Object.create(navProto) as Navigator & {
      modelContext?: {
        getTools: () => Promise<FakeRegisteredTool[]>;
        executeTool: (...args: unknown[]) => Promise<unknown>;
        callTool?: (...args: unknown[]) => Promise<unknown>;
      };
      modelContextTesting?: {
        listTools: () => Promise<unknown[]>;
        getTools: () => Promise<unknown[]>;
        executeTool: (...args: unknown[]) => Promise<unknown>;
        callTool: (...args: unknown[]) => Promise<unknown>;
      };
    };

    const docTools = [makeRegisteredTool('ui_preferences'), makeRegisteredTool('wod_notebook_save')];
    const { mc: docMc, calls } = makeBrowserMcpHost(docTools);
    const fakeDoc = { modelContext: docMc } as unknown as Document;

    installModelContextBridge({ document: fakeDoc, navigator: fakeNav });

    // Prototype getter must NEVER have been invoked (avoids Chrome deprecation warning)
    expect(protoGetter).not.toHaveBeenCalled();
    expect(fakeNav.modelContext).toBe(docMc);
    expect(await fakeNav.modelContext!.getTools()).toEqual(docTools);

    const out = await fakeNav.modelContext!.executeTool('ui_preferences', { action: 'get' });
    expect(out).toEqual({ tool: 'ui_preferences', input: { action: 'get' } });
    expect(calls).toHaveLength(1);

    // modelContextTesting exposes listTools, getTools, executeTool, and callTool against live tools
    expect(fakeNav.modelContextTesting).toBeDefined();
    expect((await fakeNav.modelContextTesting!.getTools()).map((t: unknown) => (t as { name: string }).name)).toEqual([
      'ui_preferences',
      'wod_notebook_save',
    ]);
    expect((await fakeNav.modelContextTesting!.listTools()).map((t: unknown) => (t as { name: string }).name)).toEqual([
      'ui_preferences',
      'wod_notebook_save',
    ]);
    const testingOut = await fakeNav.modelContextTesting!.executeTool('ui_preferences', '{"action":"get"}');
    expect(testingOut).toEqual({ tool: 'ui_preferences', input: { action: 'get' } });
    const testingCallOut = await fakeNav.modelContextTesting!.callTool({
      name: 'wod_notebook_save',
      arguments: { action: 'create', name: 'Test' },
    });
    expect(testingCallOut).toEqual({
      tool: 'wod_notebook_save',
      input: { action: 'create', name: 'Test' },
    });
    expect(protoGetter).not.toHaveBeenCalled();
  });

  it('preserves an explicitly defined own-property navigator.modelContext distinct from document.modelContext', async () => {
    const docTools = [makeRegisteredTool('ui_preferences')];
    const navTools = [makeRegisteredTool('ui_navigate')];
    const docHost = makeBrowserMcpHost(docTools);
    const navHost = makeBrowserMcpHost(navTools);

    const fakeDoc = { modelContext: docHost.mc } as unknown as Document;
    const fakeNav = {} as Navigator & {
      modelContext?: typeof navHost.mc;
      modelContextTesting?: {
        getTools: () => Promise<unknown[]>;
        executeTool: (...args: unknown[]) => Promise<unknown>;
      };
    };
    Object.defineProperty(fakeNav, 'modelContext', {
      configurable: true,
      enumerable: true,
      value: navHost.mc,
    });

    installModelContextBridge({ document: fakeDoc, navigator: fakeNav });

    expect(fakeNav.modelContext).toBe(navHost.mc);
    await expect(docHost.mc.executeTool('ui_preferences', { action: 'get' })).resolves.toEqual({
      tool: 'ui_preferences',
      input: { action: 'get' },
    });
    await expect(navHost.mc.executeTool('ui_navigate', { path: '/notebooks' })).resolves.toEqual({
      tool: 'ui_navigate',
      input: { path: '/notebooks' },
    });
    expect(await fakeNav.modelContextTesting!.getTools()).toEqual(navTools);
  });

  it('mirrors document.modelContext live when navigator already has an own empty modelContext (0 tools) (WW-112)', async () => {
    const docTools = [makeRegisteredTool('ui_preferences'), makeRegisteredTool('wod_notebook_save')];
    const docHost = makeBrowserMcpHost(docTools);
    const emptyNavHost = makeBrowserMcpHost([]);

    const fakeDoc = { modelContext: docHost.mc } as unknown as Document;
    const fakeNav = {} as Navigator & {
      modelContext?: typeof emptyNavHost.mc & { callTool?: (...args: unknown[]) => Promise<unknown> };
      modelContextTesting?: {
        getTools: () => Promise<unknown[]>;
        listTools: () => Promise<unknown[]>;
        executeTool: (...args: unknown[]) => Promise<unknown>;
        callTool: (...args: unknown[]) => Promise<unknown>;
      };
    };
    Object.defineProperty(fakeNav, 'modelContext', {
      configurable: true,
      enumerable: true,
      value: emptyNavHost.mc,
    });

    installModelContextBridge({ document: fakeDoc, navigator: fakeNav });
    // Idempotent re-install
    installModelContextBridge({ document: fakeDoc, navigator: fakeNav });

    expect(await fakeNav.modelContext!.getTools()).toEqual(docTools);
    expect(fakeNav.modelContext!.listTools().map((t) => t.name)).toEqual([
      'ui_preferences',
      'wod_notebook_save',
    ]);
    await expect(fakeNav.modelContext!.executeTool('ui_preferences', { action: 'get' })).resolves.toEqual({
      tool: 'ui_preferences',
      input: { action: 'get' },
    });
    await expect(fakeNav.modelContext!.callTool!('wod_notebook_save', { action: 'create', name: 'A' })).resolves.toEqual({
      tool: 'wod_notebook_save',
      input: { action: 'create', name: 'A' },
    });
    expect(await fakeNav.modelContextTesting!.getTools()).toEqual(docTools);
    expect((await fakeNav.modelContextTesting!.listTools()).map((t) => (t as { name: string }).name)).toEqual([
      'ui_preferences',
      'wod_notebook_save',
    ]);
    // Dynamic additions to document.modelContext are reflected live
    docTools.push(makeRegisteredTool('ui_editor_draft'));
    expect((await fakeNav.modelContext!.getTools()).map((t) => t.name)).toEqual([
      'ui_preferences',
      'wod_notebook_save',
      'ui_editor_draft',
    ]);
  });

  it('mirrors document.modelContext live when navigator.modelContext is non-configurable (0 tools) (WW-112)', async () => {
    const docTools = [makeRegisteredTool('ui_preferences')];
    const docHost = makeBrowserMcpHost(docTools);
    const emptyNavMc = {
      getTools: async () => [] as FakeRegisteredTool[],
      listTools: () => [] as FakeRegisteredTool[],
      executeTool: async (..._args: unknown[]) => {
        throw new Error('empty nav host should not be called');
      },
    };

    const fakeDoc = { modelContext: docHost.mc } as unknown as Document;
    const fakeNav = {} as Navigator & {
      modelContext?: typeof emptyNavMc;
      modelContextTesting?: {
        getTools: () => Promise<unknown[]>;
        executeTool: (...args: unknown[]) => Promise<unknown>;
      };
    };
    Object.defineProperty(fakeNav, 'modelContext', {
      configurable: false,
      enumerable: true,
      get: () => emptyNavMc,
    });

    installModelContextBridge({ document: fakeDoc, navigator: fakeNav });

    expect(await fakeNav.modelContext!.getTools()).toEqual(docTools);
    expect(fakeNav.modelContext!.listTools().map((t) => t.name)).toEqual(['ui_preferences']);
    await expect(fakeNav.modelContext!.executeTool('ui_preferences', { action: 'get' })).resolves.toEqual({
      tool: 'ui_preferences',
      input: { action: 'get' },
    });
    expect(await fakeNav.modelContextTesting!.getTools()).toEqual(docTools);
  });

  it('negotiates string-arg mode on __isBrowserMcpServer hosts backed by Blink DOMException UnknownError across all 5 WW-259 shapes', async () => {
    class BlinkRegisteredToolDeprecated {
      readonly #name: string;
      readonly #inputSchema: string;
      constructor(name: string, inputSchema: string) {
        this.#name = name;
        this.#inputSchema = inputSchema;
      }
      get name() {
        return this.#name;
      }
      get inputSchema() {
        return this.#inputSchema;
      }
    }

    const rawTool = new BlinkRegisteredToolDeprecated(
      'ui_navigate',
      '{"type":"object","properties":{"path":{"type":"string"}}}',
    );
    const nativeCalls: unknown[][] = [];
    const nativeExecute = vi.fn(async function (this: unknown, ...args: unknown[]) {
      nativeCalls.push(args);
      const [tool, inputJson] = args;
      if (!(tool instanceof BlinkRegisteredToolDeprecated)) {
        throw new TypeError(
          "Failed to execute 'executeTool' on 'ModelContext': parameter 1 is not of type 'RegisteredToolDeprecated'.",
        );
      }
      // Simulate Blink WebIDL DOMString coercion: JS object -> "[object Object]" -> JSON.parse fails -> UnknownError
      const coerced = String(inputJson);
      let parsed: unknown;
      try {
        parsed = JSON.parse(coerced);
      } catch {
        throw new DOMException('Failed to parse input arguments', 'UnknownError');
      }
      const validated = uiNavigateSchema.parse(parsed);
      return JSON.stringify({ navigatedTo: validated.path });
    });

    // Simulate @mcp-b/global BrowserMcpServer delegating to native Blink ModelContext (without stringified schema trigger)
    const serverHost = {
      __isBrowserMcpServer: true,
      getTools: async () => [rawTool],
      executeTool: nativeExecute,
    };

    installModelContextExecuteToolAdapter(serverHost);

    // All 5 exact WW-259 shapes must succeed
    await expect(
      serverHost.executeTool('ui_navigate', { href: 'https://wod.wiki/journal' }),
    ).resolves.toEqual({ navigatedTo: '/journal' });
    await expect(serverHost.executeTool('ui_navigate', { path: '/notebooks' })).resolves.toEqual({
      navigatedTo: '/notebooks',
    });
    await expect(
      serverHost.executeTool({ name: 'ui_navigate', arguments: { path: '/dashboards' } }),
    ).resolves.toEqual({ navigatedTo: '/dashboards' });
    await expect(
      serverHost.executeTool('ui_navigate', JSON.stringify({ path: '/efforts' })),
    ).resolves.toEqual({ navigatedTo: '/efforts' });
    await expect(
      serverHost.executeTool({ name: 'ui_navigate', input: { path: '/sessions' } }),
    ).resolves.toEqual({ navigatedTo: '/sessions' });

    // Call 1 tried descriptor-object (DOMException UnknownError) -> retried descriptor-string & cached; calls 2-5 hit cache directly
    expect(nativeExecute).toHaveBeenCalledTimes(6);
    expect(nativeCalls[5]).toEqual([rawTool, JSON.stringify({ path: '/sessions' })]);
  });

  it('classifies cross-realm plain UnknownError/TypeError objects as protocol errors while failing fast on ZodError (WW-259)', async () => {
    const reg = makeRegisteredTool('ui_navigate');
    let calls = 0;
    const crossRealmHost = {
      __isBrowserMcpServer: true,
      getTools: async () => [reg],
      executeTool: async (...args: unknown[]) => {
        calls += 1;
        if (typeof args[1] !== 'string') {
          // Cross-realm DOMException-like object where `err instanceof Error` is false
          throw { name: 'UnknownError', message: 'Failed to parse input arguments' };
        }
        return JSON.stringify({ ok: true, parsed: JSON.parse(args[1]) });
      },
    };

    installModelContextExecuteToolAdapter(crossRealmHost);
    await expect(crossRealmHost.executeTool('ui_navigate', { path: '/journal' })).resolves.toEqual({
      ok: true,
      parsed: { path: '/journal' },
    });
    expect(calls).toBe(2);

    // ZodError whose message mentions "Expected string" must NOT trigger retries
    const zodExecute = vi.fn(async (..._args: unknown[]) => {
      const err = new Error('Expected string, received undefined');
      err.name = 'ZodError';
      throw err;
    });
    const zodHost = {
      __isBrowserMcpServer: true,
      getTools: async () => [reg],
      executeTool: zodExecute,
    };
    installModelContextExecuteToolAdapter(zodHost);
    await expect(zodHost.executeTool('ui_navigate', {})).rejects.toThrow('Expected string');
    expect(zodExecute).toHaveBeenCalledTimes(1);
  });

  it('invalidates cached HOST_CALL_MODE and re-probes when a host later rejects with a protocol error (WW-259)', async () => {
    const reg = makeRegisteredTool('ui_navigate');
    let requireStringArgs = false;
    const rawExecute = vi.fn(async (...args: unknown[]) => {
      if (!requireStringArgs) {
        if (typeof args[1] !== 'object' || args[1] === null) {
          throw new TypeError('expected object');
        }
        return JSON.stringify({ mode: 'object', input: args[1] });
      }
      if (typeof args[1] !== 'string') {
        throw new DOMException('Failed to parse input arguments', 'UnknownError');
      }
      return JSON.stringify({ mode: 'string', input: JSON.parse(args[1]) });
    });
    const host = {
      __isBrowserMcpServer: true,
      getTools: async () => [reg],
      executeTool: rawExecute,
    };

    installModelContextExecuteToolAdapter(host);
    // Call 1 caches 'descriptor-object'
    await expect(host.executeTool('ui_navigate', { path: '/journal' })).resolves.toEqual({
      mode: 'object',
      input: { path: '/journal' },
    });

    // Backing switches to Blink string-arg mode -> cached mode fails -> invalidates & re-probes 'descriptor-string'
    requireStringArgs = true;
    await expect(host.executeTool('ui_navigate', { path: '/notes' })).resolves.toEqual({
      mode: 'string',
      input: { path: '/notes' },
    });
    // Subsequent call uses newly cached 'descriptor-string' directly
    const callsBefore = rawExecute.mock.calls.length;
    await expect(host.executeTool('ui_navigate', { path: '/notebooks' })).resolves.toEqual({
      mode: 'string',
      input: { path: '/notebooks' },
    });
    expect(rawExecute.mock.calls.length).toBe(callsBefore + 1);
  });

  it('adapts native-only Navigator.prototype.modelContext when document.modelContext is absent (WW-259)', async () => {
    const nativeEntry = makeNativeToolEntry('ui_navigate');
    const { mc: protoNativeMc } = makeNativeChromiumHost([nativeEntry]);
    const navProto = {};
    Object.defineProperty(navProto, 'modelContext', {
      configurable: true,
      enumerable: true,
      get: () => protoNativeMc,
    });
    const fakeNav = Object.create(navProto) as Navigator & {
      modelContext?: {
        executeTool: (...args: unknown[]) => Promise<unknown>;
        callTool?: (...args: unknown[]) => Promise<unknown>;
      };
      modelContextTesting?: {
        executeTool: (...args: unknown[]) => Promise<unknown>;
      };
    };
    const fakeDoc = {} as unknown as Document;

    installModelContextBridge({ document: fakeDoc, navigator: fakeNav });

    await expect(fakeNav.modelContext!.executeTool('ui_navigate', { path: '/journal' })).resolves.toEqual({
      nativeTool: 'ui_navigate',
      parsed: { path: '/journal' },
    });
    await expect(
      fakeNav.modelContextTesting!.executeTool({ name: 'ui_navigate', arguments: { path: '/notes' } }),
    ).resolves.toEqual({
      nativeTool: 'ui_navigate',
      parsed: { path: '/notes' },
    });
  });

  it('automatically adapts post-bootstrap replacements of document.modelContext on next navigator.modelContext read (WW-259)', async () => {
    const initialHost = makeBrowserMcpHost([makeRegisteredTool('ui_preferences')]);
    const fakeDoc: { modelContext: unknown } = { modelContext: initialHost.mc };
    const fakeNav = {} as Navigator & {
      modelContext?: { executeTool: (...args: unknown[]) => Promise<unknown> };
    };

    installModelContextBridge({ document: fakeDoc as unknown as Document, navigator: fakeNav });

    // Replace document.modelContext AFTER bootstrap with an unwrapped native Chromium host
    const replacementHost = makeNativeChromiumHost([makeNativeToolEntry('ui_navigate')]);
    fakeDoc.modelContext = replacementHost.mc;

    await expect(
      fakeNav.modelContext!.executeTool({ name: 'ui_navigate', input: { href: 'https://wod.wiki/efforts' } }),
    ).resolves.toEqual({
      nativeTool: 'ui_navigate',
      parsed: { path: '/efforts' },
    });
  });

  it('falls back to a cached Proxy preserving this === rawHost when host.executeTool is non-configurable (WW-259)', async () => {
    const rawHost: Record<string, unknown> = {
      getTools: async function (this: unknown) {
        if (this !== rawHost) throw new TypeError('Illegal invocation');
        return [makeNativeToolEntry('ui_navigate')];
      },
    };
    Object.defineProperty(rawHost, 'executeTool', {
      configurable: false,
      writable: false,
      value: async function (this: unknown, toolName: unknown, inputJson: unknown) {
        if (this !== rawHost) throw new TypeError('Illegal invocation');
        if (typeof toolName !== 'string' || typeof inputJson !== 'string') {
          throw new DOMException('Failed to parse input arguments', 'UnknownError');
        }
        return JSON.stringify({ ok: true, toolName, parsed: JSON.parse(inputJson) });
      },
    });
    Object.seal(rawHost);

    const adapted1 = installModelContextExecuteToolAdapter(rawHost) as {
      getTools: () => Promise<unknown[]>;
      executeTool: (...args: unknown[]) => Promise<unknown>;
      callTool: (...args: unknown[]) => Promise<unknown>;
    };
    const adapted2 = installModelContextExecuteToolAdapter(rawHost);
    expect(adapted1).not.toBe(rawHost);
    expect(adapted2).toBe(adapted1);

    await expect(adapted1.getTools()).resolves.toHaveLength(1);
    await expect(adapted1.executeTool('ui_navigate', { path: '/journal' })).resolves.toEqual({
      ok: true,
      toolName: 'ui_navigate',
      parsed: { path: '/journal' },
    });
    await expect(
      adapted1.callTool({ name: 'ui_navigate', arguments: { href: 'https://wod.wiki/notes' } }),
    ).resolves.toEqual({
      ok: true,
      toolName: 'ui_navigate',
      parsed: { path: '/notes' },
    });
  });

  it('executes @mcp-b/global-wrapped tools on Blink native ModelContext that invokes execute(parsedArgs) with undefined client, including 1-arg descriptor and descriptor+jsonString shapes (WW-279)', async () => {
    interface NativeToolRegistration {
      name: string;
      inputSchema?: unknown;
      execute: (args: Record<string, unknown>, client?: { signal?: AbortSignal }) => Promise<unknown> | unknown;
    }

    class BlinkRegisteredToolDeprecated {
      readonly #name: string;
      readonly #inputSchema: string;
      readonly #execute: NativeToolRegistration['execute'];

      constructor(def: NativeToolRegistration) {
        this.#name = def.name;
        this.#inputSchema =
          typeof def.inputSchema === 'string'
            ? def.inputSchema
            : JSON.stringify(def.inputSchema ?? { type: 'object', properties: {} });
        this.#execute = def.execute;
      }

      get name() {
        return this.#name;
      }

      get inputSchema() {
        return this.#inputSchema;
      }

      invokeOneArg(parsedArgs: Record<string, unknown>) {
        // Blink live Chromium calls registered execute with 1 arg (`client === undefined`)
        return this.#execute(parsedArgs);
      }
    }

    const nativeTools = new Map<string, BlinkRegisteredToolDeprecated>();
    const nativeMc = {
      async registerTool(def: NativeToolRegistration) {
        nativeTools.set(def.name, new BlinkRegisteredToolDeprecated(def));
      },
      async getTools() {
        return Array.from(nativeTools.values());
      },
      async executeTool(...args: unknown[]) {
        if (args.length < 2) {
          throw new TypeError(
            "Failed to execute 'executeTool' on 'ModelContext': 2 arguments required, but only 1 present.",
          );
        }
        const [tool, inputJson] = args;
        if (!(tool instanceof BlinkRegisteredToolDeprecated)) {
          throw new TypeError(
            "Failed to execute 'executeTool' on 'ModelContext': parameter 1 is not of type 'RegisteredToolDeprecated'.",
          );
        }
        const coerced = String(inputJson);
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(coerced) as Record<string, unknown>;
        } catch {
          throw new DOMException('Failed to parse input arguments', 'UnknownError');
        }
        const res = await tool.invokeOneArg(parsed);
        return typeof res === 'string' ? res : JSON.stringify(res);
      },
    };

    // Simulate @mcp-b/global@6.2.0 BrowserMcpServer wrapping nativeMc BEFORE registerTool runs
    const serverHost = {
      __isBrowserMcpServer: true,
      native: nativeMc,
      async registerTool(def: NativeToolRegistration) {
        // Exact @mcp-b/global@6.2.0 wrapper pattern: `c = (e, t) => oy(() => s(e, t), t.signal)`
        const wrappedExecute = (args: Record<string, unknown>, client?: { signal?: AbortSignal }) => {
          const sig = client!.signal!;
          sig.throwIfAborted();
          return def.execute(args, client);
        };
        await nativeMc.registerTool({ ...def, execute: wrappedExecute });
      },
      getTools: () => nativeMc.getTools(),
      executeTool: (...args: unknown[]) => nativeMc.executeTool(...args),
    };

    // installModelContextExecuteToolAdapter must also patch serverHost.native (getTools + registerTool)
    installModelContextExecuteToolAdapter(serverHost);

    await serverHost.registerTool({
      name: 'ui_get_view_context',
      inputSchema: { type: 'object', properties: {} },
      execute: async (args) => ({ route: '/journal', args }),
    });
    await serverHost.registerTool({
      name: 'ui_navigate',
      inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
      execute: async (args) => ({ navigatedTo: args.path }),
    });

    const tools = await serverHost.getTools();
    const viewCtxDesc = tools.find((t) => t.name === 'ui_get_view_context')!;
    const navDesc = tools.find((t) => t.name === 'ui_navigate')!;

    // 1-arg descriptor call: defaults input to {} so Blink never sees 1 argument
    await expect(serverHost.executeTool(viewCtxDesc)).resolves.toEqual({
      route: '/journal',
      args: {},
    });

    // 2-arg descriptor + jsonString call with descriptor from getTools()
    await expect(
      serverHost.executeTool(navDesc, JSON.stringify({ path: '/notebooks' })),
    ).resolves.toEqual({
      navigatedTo: '/notebooks',
    });

    // Cloned descriptor from listTools() still unwraps to authentic RegisteredToolDeprecated via serverHost.native
    const clonedNavDesc = { name: navDesc.name, inputSchema: navDesc.inputSchema };
    await expect(
      serverHost.executeTool(clonedNavDesc, JSON.stringify({ path: '/dashboards' })),
    ).resolves.toEqual({
      navigatedTo: '/dashboards',
    });
  });

  it('resolves descriptor from getTools() even if host.getTools() is stale or empty, while rejecting unknown plain envelopes, and defaults 1-arg nameless descriptors to {} (WW-279)', async () => {
    class NativeRegisteredTool {
      readonly name = 'ui_get_view_context';
    }
    const nativeDesc = new NativeRegisteredTool();
    const listOnlyTool = { name: 'wod_note_list', description: 'List notes' };
    const calls: unknown[][] = [];

    const host = {
      getTools: async () => [] as unknown[],
      listTools: () => [listOnlyTool],
      executeTool: async (...args: unknown[]) => {
        calls.push(args);
        if (args.length < 2) {
          throw new TypeError(
            "Failed to execute 'executeTool' on 'ModelContext': 2 arguments required, but only 1 present.",
          );
        }
        return JSON.stringify({ ok: true, arg0: args[0], arg1: args[1] });
      },
    };

    installModelContextExecuteToolAdapter(host);

    // Authentic native RegisteredTool instance from prior getTools() resolves without throwing "no registered tool named ..."
    await expect(host.executeTool(nativeDesc, '{}')).resolves.toMatchObject({ ok: true });

    // Tool present only in listTools() when getTools() returns [] still resolves
    await expect(host.executeTool('wod_note_list', '{}')).resolves.toMatchObject({ ok: true });

    // Unknown plain call envelope still rejects with "no registered tool named ..."
    await expect(host.executeTool({ name: 'does_not_exist', arguments: {} })).rejects.toThrow(
      'no registered tool named "does_not_exist"',
    );

    // 1-arg nameless descriptor object defaults 2nd arg instead of letting Blink throw "2 arguments required"
    const opaqueDescriptor = { handle: 'opaque-native-tool' };
    await expect(host.executeTool(opaqueDescriptor)).resolves.toMatchObject({ ok: true });
    expect(calls[calls.length - 1]!.length).toBe(2);
  });
});

