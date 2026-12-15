const PATCHED_MODEL_CONTEXT = Symbol('wodPatchedNativeModelContext');
const RAW_NATIVE_TOOL_DESCRIPTOR = new WeakMap<object, unknown>();

const WEBIDL_TOOL_KEYS = [
  'name',
  'title',
  'description',
  'annotations',
  'readOnlyHint',
  'origin',
  'window',
] as const;

interface NativeToolEntry {
  name?: unknown;
  title?: unknown;
  description?: unknown;
  annotations?: unknown;
  readOnlyHint?: unknown;
  origin?: unknown;
  window?: unknown;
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

function normalizeNativeToolEntry(rawTool: NativeToolEntry): NativeToolEntry {
  const normalized: NativeToolEntry = { ...rawTool };
  for (const key of WEBIDL_TOOL_KEYS) {
    if (normalized[key] === undefined && rawTool[key] !== undefined) {
      normalized[key] = rawTool[key];
    }
  }
  normalized.inputSchema = normalizeToolInputSchema(rawTool.inputSchema);
  RAW_NATIVE_TOOL_DESCRIPTOR.set(normalized, rawTool);
  return normalized;
}

/**
 * Unwrap a schema-normalized native tool entry back to its authentic WebIDL
 * `RegisteredToolDeprecated` platform object so Chromium's native `executeTool`
 * brand check passes (WW-259).
 */
export function unwrapNativeToolDescriptor<T>(descriptor: T): T {
  if (typeof descriptor === 'object' && descriptor !== null) {
    const raw = RAW_NATIVE_TOOL_DESCRIPTOR.get(descriptor);
    if (raw !== undefined) {
      return raw as T;
    }
  }
  return descriptor;
}

/**
 * Chrome's native `document.modelContext.getTools()` can return `inputSchema`
 * serialized as a JSON string, causing `@mcp-b/global`'s `BrowserMcpServer`
 * backfill loop to warn `[BrowserMcpServer] Native tool "..." was not exposed
 * over MCP because its input schema is malformed.` on every route mount (WW-241).
 *
 * Wrap a native `document.modelContext.getTools()` before `@mcp-b/global` runs
 * so stringified schemas are parsed into plain objects while preserving WebIDL
 * prototype getters and a WeakMap back-reference to the authentic native tool.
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
      return normalizeNativeToolEntry(tool);
    });
  };
  mc[PATCHED_MODEL_CONTEXT] = true;
  return true;
}

if (typeof document !== 'undefined') {
  patchNativeModelContext(document);
}
