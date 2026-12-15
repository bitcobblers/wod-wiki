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
});
