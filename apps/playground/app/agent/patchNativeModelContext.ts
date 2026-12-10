const PATCHED_MODEL_CONTEXT = Symbol('wodPatchedNativeModelContext');

interface NativeToolEntry {
  name?: unknown;
  inputSchema?: unknown;
  [key: string]: unknown;
}

interface ModelContextWithGetTools {
  __isBrowserMcpServer?: boolean;
  getTools?: () => Promise<NativeToolEntry[]> | NativeToolEntry[];
  [PATCHED_MODEL_CONTEXT]?: boolean;
}

const FALLBACK_INPUT_SCHEMA = { type: 'object', properties: {} };

function normalizeToolInputSchema(raw: unknown): object {
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    return raw;
  }
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      // Fall through to safe default object schema
    }
  }
  return { ...FALLBACK_INPUT_SCHEMA };
}

/**
 * Chrome's native `document.modelContext.getTools()` can return `inputSchema`
 * serialized as a JSON string, causing `@mcp-b/global`'s `BrowserMcpServer`
 * backfill loop to warn `[BrowserMcpServer] Native tool "..." was not exposed
 * over MCP because its input schema is malformed.` on every route mount (WW-241).
 *
 * Wrap a native `document.modelContext.getTools()` before `@mcp-b/global` runs
 * so stringified schemas are parsed into plain objects.
 */
export function patchNativeModelContext(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): boolean {
  if (!doc) return false;
  const mc = (doc as Document & { modelContext?: ModelContextWithGetTools }).modelContext;
  if (!mc || mc.__isBrowserMcpServer === true) return false;
  if (typeof mc.getTools !== 'function') return false;
  if (mc[PATCHED_MODEL_CONTEXT]) return false;

  const originalGetTools = mc.getTools.bind(mc);
  mc.getTools = async () => {
    const tools = await originalGetTools();
    if (!Array.isArray(tools)) return [];
    return tools.map((tool) => {
      if (!tool || typeof tool !== 'object') return tool;
      if (typeof tool.inputSchema !== 'string' && typeof tool.inputSchema === 'object' && tool.inputSchema !== null && !Array.isArray(tool.inputSchema)) {
        return tool;
      }
      return {
        ...tool,
        inputSchema: normalizeToolInputSchema(tool.inputSchema),
      };
    });
  };
  mc[PATCHED_MODEL_CONTEXT] = true;
  return true;
}

if (typeof document !== 'undefined') {
  patchNativeModelContext(document);
}
