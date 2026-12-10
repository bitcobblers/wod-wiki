import { describe, expect, it } from 'bun:test';
import { patchNativeModelContext } from './patchNativeModelContext';

describe('patchNativeModelContext (WW-241)', () => {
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
});
