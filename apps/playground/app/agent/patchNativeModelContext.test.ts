import { describe, expect, it } from 'vitest';
import {
  patchNativeModelContext,
  patchNativeModelContextHost,
  unwrapNativeToolDescriptor,
} from './patchNativeModelContext';

describe('patchNativeModelContext (WW-241, WW-259)', () => {
  it('parses stringified inputSchema values from native document.modelContext.getTools()', async () => {
    const doc = {
      modelContext: {
        async getTools() {
          return [
            { name: 'tool_json_string', inputSchema: '{"type":"object","properties":{"q":{"type":"string"}}}' },
            { name: 'tool_plain_object', inputSchema: { type: 'object', properties: { id: { type: 'string' } } } },
            { name: 'tool_bad_json', inputSchema: '{not valid json' },
          ];
        },
      },
    } as unknown as Document;

    expect(patchNativeModelContext(doc)).toBe(true);
    // Idempotent on second call
    expect(patchNativeModelContext(doc)).toBe(false);

    const mc = (doc as Document & { modelContext: { getTools: () => Promise<Array<{ name: string; inputSchema: unknown }>> } }).modelContext;
    const tools = await mc.getTools();

    expect(tools[0]!.inputSchema).toEqual({
      type: 'object',
      properties: { q: { type: 'string' } },
    });
    expect(tools[1]!.inputSchema).toEqual({
      type: 'object',
      properties: { id: { type: 'string' } },
    });
    expect(tools[2]!.inputSchema).toEqual({ type: 'object', properties: {} });
  });

  it('preserves WebIDL RegisteredToolDeprecated prototype getters and unwraps normalized entries to the authentic native instance (WW-259)', async () => {
    class FakeRegisteredToolDeprecated {
      readonly #name: string;
      readonly #description: string;
      readonly #inputSchema: string;
      readonly #readOnlyHint: boolean;

      constructor(name: string, description: string, inputSchema: string, readOnlyHint: boolean) {
        this.#name = name;
        this.#description = description;
        this.#inputSchema = inputSchema;
        this.#readOnlyHint = readOnlyHint;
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

      get readOnlyHint() {
        return this.#readOnlyHint;
      }
    }

    const rawNative = new FakeRegisteredToolDeprecated(
      'ui_preferences',
      'Get or set UI preferences',
      '{"type":"object","properties":{"action":{"type":"string"}}}',
      false,
    );

    const doc = {
      modelContext: {
        async getTools() {
          return [rawNative];
        },
      },
    } as unknown as Document;

    expect(patchNativeModelContext(doc)).toBe(true);

    const mc = (
      doc as unknown as {
        modelContext: {
          getTools: () => Promise<
            Array<{
              name: string;
              description: string;
              readOnlyHint: boolean;
              inputSchema: unknown;
            }>
          >;
        };
      }
    ).modelContext;
    const [normalized] = await mc.getTools();

    expect(normalized).toBeDefined();
    expect(normalized!.name).toBe('ui_preferences');
    expect(normalized!.description).toBe('Get or set UI preferences');
    expect(normalized!.readOnlyHint).toBe(false);
    expect(normalized!.inputSchema).toEqual({
      type: 'object',
      properties: { action: { type: 'string' } },
    });

    // Unwrapping returns the authentic WebIDL platform instance so Chromium brand checks succeed
    expect(unwrapNativeToolDescriptor(normalized)).toBe(rawNative);
    // Unmapped objects pass through unchanged
    const plain = { name: 'other' };
    expect(unwrapNativeToolDescriptor(plain)).toBe(plain);
  });

  it('leaves @mcp-b BrowserMcpServer instances untouched', () => {
    const originalGetTools = async () => [];
    const doc = {
      modelContext: {
        __isBrowserMcpServer: true,
        getTools: originalGetTools,
      },
    } as unknown as Document;

    expect(patchNativeModelContext(doc)).toBe(false);
    expect((doc as Document & { modelContext: { getTools: unknown } }).modelContext.getTools).toBe(originalGetTools);
  });

  it('recovers authentic RegisteredToolDeprecated via (descriptor, host, toolName) even for cloned descriptors or object inputSchema (WW-259)', async () => {
    class FakeRegisteredToolDeprecated {
      readonly name: string;
      readonly inputSchema: unknown;
      constructor(name: string, inputSchema: unknown) {
        this.name = name;
        this.inputSchema = inputSchema;
      }
    }

    const rawStringSchemaTool = new FakeRegisteredToolDeprecated(
      'ui_navigate',
      '{"type":"object","properties":{"path":{"type":"string"}}}',
    );
    const rawObjectSchemaTool = new FakeRegisteredToolDeprecated('ui_preferences', {
      type: 'object',
      properties: { action: { type: 'string' } },
    });

    const nativeNavMc = {
      async getTools() {
        return [rawStringSchemaTool, rawObjectSchemaTool];
      },
    };

    expect(patchNativeModelContextHost(nativeNavMc)).toBe(true);
    expect(patchNativeModelContextHost(nativeNavMc)).toBe(false);

    const [normNav, normPrefs] = await nativeNavMc.getTools();
    expect(normNav).not.toBe(rawStringSchemaTool);
    expect(normPrefs).toBe(rawObjectSchemaTool);

    // Shallow-cloned descriptors defeat WeakMap(descriptor) lookup but still recover authentic raw instance via (host, toolName)
    const clonedNav = { ...normNav };
    const clonedPrefs = { ...normPrefs };
    expect(unwrapNativeToolDescriptor(clonedNav, nativeNavMc, 'ui_navigate')).toBe(rawStringSchemaTool);
    expect(unwrapNativeToolDescriptor(clonedPrefs, nativeNavMc, 'ui_preferences')).toBe(rawObjectSchemaTool);
    // Also infers toolName from descriptor.name when omitted
    expect(unwrapNativeToolDescriptor(clonedPrefs, nativeNavMc)).toBe(rawObjectSchemaTool);
  });

  it('patches native registerTool so @mcp-b/global execute(args, client) wrapper succeeds when Blink invokes with undefined or signal-less client (WW-279)', async () => {
    interface RegisteredToolDef {
      name: string;
      inputSchema?: unknown;
      execute: (args: Record<string, unknown>, client?: { signal?: AbortSignal; requestUserInteraction?: () => string }) => Promise<unknown> | unknown;
    }

    // WebIDL-like prototype methods (registerTool and getTools live on prototype)
    class FakeBlinkNativeModelContext {
      readonly #tools = new Map<string, RegisteredToolDef>();

      async registerTool(def: RegisteredToolDef): Promise<void> {
        this.#tools.set(def.name, def);
      }

      async getTools(): Promise<RegisteredToolDef[]> {
        return Array.from(this.#tools.values());
      }

      async invokeOneArg(name: string, parsedArgs: Record<string, unknown>): Promise<unknown> {
        const entry = this.#tools.get(name);
        if (!entry) throw new Error(`Missing tool ${name}`);
        // Live Chromium invokes registered execute callback with 1 arg (client === undefined)
        return entry.execute(parsedArgs);
      }

      async invokeWithClient(
        name: string,
        parsedArgs: Record<string, unknown>,
        client: { signal?: AbortSignal; requestUserInteraction?: () => string },
      ): Promise<unknown> {
        const entry = this.#tools.get(name);
        if (!entry) throw new Error(`Missing tool ${name}`);
        return entry.execute(parsedArgs, client);
      }
    }

    const nativeMc = new FakeBlinkNativeModelContext();
    expect(patchNativeModelContextHost(nativeMc)).toBe(true);
    // Idempotent on second call; prototype untouched
    expect(patchNativeModelContextHost(nativeMc)).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(nativeMc, 'registerTool')).toBe(true);

    // Simulate @mcp-b/global@6.2.0 BrowserMcpServer.registerTool wrapper: `c = (e, t) => oy(() => s(e, t), t.signal)`
    const receivedSignals: Array<AbortSignal | undefined> = [];
    const receivedClients: unknown[] = [];
    const mcpGlobalWrapper = async (
      args: Record<string, unknown>,
      client?: { signal?: AbortSignal; requestUserInteraction?: () => string },
    ) => {
      // Unpatched Blink invocation with client === undefined crashes here with:
      // TypeError: Cannot read properties of undefined (reading 'signal')
      const sig = client!.signal!;
      sig.throwIfAborted();
      receivedSignals.push(sig);
      receivedClients.push(client);
      const interaction = client?.requestUserInteraction?.() ?? 'none';
      return { ok: true, args, interaction };
    };

    await nativeMc.registerTool({
      name: 'ui_get_view_context',
      inputSchema: { type: 'object', properties: {} },
      execute: mcpGlobalWrapper,
    });

    // 1. Live Blink 1-arg invocation (client === undefined) succeeds with a valid AbortSignal
    await expect(nativeMc.invokeOneArg('ui_get_view_context', { verbose: true })).resolves.toEqual({
      ok: true,
      args: { verbose: true },
      interaction: 'none',
    });
    expect(receivedSignals[0]).toBeInstanceOf(AbortSignal);
    expect(receivedSignals[0]!.aborted).toBe(false);

    // 2. Client object lacking .signal gets a fallback AbortSignal while preserving WebIDL `this` brand check
    class FakeModelContextClient {
      readonly #label = 'real-client';
      requestUserInteraction(): string {
        return this.#label;
      }
    }
    const signalLessClient = new FakeModelContextClient();
    await expect(
      nativeMc.invokeWithClient('ui_get_view_context', { a: 1 }, signalLessClient as unknown as { signal?: AbortSignal; requestUserInteraction: () => string }),
    ).resolves.toEqual({
      ok: true,
      args: { a: 1 },
      interaction: 'real-client',
    });
    expect(receivedSignals[1]).toBeInstanceOf(AbortSignal);

    // 3. Client object already providing .signal is passed through untouched
    const existingController = new AbortController();
    const fullClient = {
      signal: existingController.signal,
      requestUserInteraction: () => 'custom',
    };
    await expect(nativeMc.invokeWithClient('ui_get_view_context', { b: 2 }, fullClient)).resolves.toEqual({
      ok: true,
      args: { b: 2 },
      interaction: 'custom',
    });
    expect(receivedClients[2]).toBe(fullClient);
    expect(receivedSignals[2]).toBe(existingController.signal);
  });

  it('handles non-configurable native registerTool without throwing (WW-279)', () => {
    const frozenHost: Record<string, unknown> = {};
    Object.defineProperty(frozenHost, 'registerTool', {
      configurable: false,
      writable: false,
      value: async () => undefined,
    });
    Object.freeze(frozenHost);

    expect(() => patchNativeModelContextHost(frozenHost)).not.toThrow();
    expect(patchNativeModelContextHost(frozenHost)).toBe(false);
  });
});

