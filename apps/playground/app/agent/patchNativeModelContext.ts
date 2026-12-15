const PATCHED_HOSTS = new WeakSet<object>();
const RAW_NATIVE_TOOL_DESCRIPTOR = new WeakMap<object, unknown>();
const HOST_NATIVE_TOOLS = new WeakMap<object, Map<string, unknown>>();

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
 * Unwrap a schema-normalized (or shallow-cloned) native tool entry back to its
 * authentic WebIDL `RegisteredToolDeprecated` platform object so Chromium's
 * native `executeTool` brand check passes (WW-259).
 */
export function unwrapNativeToolDescriptor<T>(
  descriptor: T,
  host?: unknown,
  toolName?: string,
): T {
  let resolvedName = toolName;
  if (typeof descriptor === 'object' && descriptor !== null) {
    const raw = RAW_NATIVE_TOOL_DESCRIPTOR.get(descriptor);
    if (raw !== undefined) {
      return raw as T;
    }
    if (resolvedName === undefined) {
      const candidateName = (descriptor as { name?: unknown }).name;
      if (typeof candidateName === 'string' && candidateName.length > 0) {
        resolvedName = candidateName;
      }
    }
  }
  if (typeof host === 'object' && host !== null && resolvedName) {
    const byName = HOST_NATIVE_TOOLS.get(host)?.get(resolvedName);
    if (byName !== undefined) {
      return byName as T;
    }
  }
  return descriptor;
}

/**
 * Idempotently wrap any native (non-`BrowserMcpServer`) `ModelContext` host's
 * `getTools()` so stringified `inputSchema` values parse to plain objects while
 * recording every authentic raw native tool entry (even when `inputSchema` is
 * already an object) for `unwrapNativeToolDescriptor` recovery (WW-241, WW-259).
 */
export function patchNativeModelContextHost(mc: unknown): boolean {
  if (typeof mc !== 'object' || mc === null) return false;
  const host = mc as ModelContextWithGetTools;
  if (host.__isBrowserMcpServer === true) return false;
  if (typeof host.getTools !== 'function') return false;
  if (PATCHED_HOSTS.has(host)) return false;

  const originalGetTools = host.getTools.bind(host);
  const wrappedGetTools = async (): Promise<NativeToolEntry[]> => {
    const tools = await originalGetTools();
    if (!Array.isArray(tools)) return [];
    let hostMap = HOST_NATIVE_TOOLS.get(host);
    if (!hostMap) {
      hostMap = new Map<string, unknown>();
      HOST_NATIVE_TOOLS.set(host, hostMap);
    } else {
      hostMap.clear();
    }
    return tools.map((tool) => {
      if (!tool || typeof tool !== 'object') return tool;
      const toolName = tool.name;
      if (typeof toolName === 'string' && toolName.length > 0) {
        hostMap.set(toolName, tool);
      }
      if (
        typeof tool.inputSchema !== 'string' &&
        typeof tool.inputSchema === 'object' &&
        tool.inputSchema !== null &&
        !Array.isArray(tool.inputSchema)
      ) {
        return tool;
      }
      return normalizeNativeToolEntry(tool);
    });
  };

  try {
    Object.defineProperty(host, 'getTools', {
      configurable: true,
      writable: true,
      value: wrappedGetTools,
    });
  } catch {
    try {
      host.getTools = wrappedGetTools;
    } catch {
      return false;
    }
  }

  if (host.getTools !== wrappedGetTools) {
    return false;
  }

  PATCHED_HOSTS.add(host);
  return true;
}

/**
 * Chrome's native `document.modelContext.getTools()` can return `inputSchema`
 * serialized as a JSON string, causing `@mcp-b/global`'s `BrowserMcpServer`
 * backfill loop to warn `[BrowserMcpServer] Native tool "..." was not exposed
 * over MCP because its input schema is malformed.` on every route mount (WW-241).
 *
 * Wrap a native `document.modelContext.getTools()` before `@mcp-b/global` runs
 * so stringified schemas are parsed into plain objects while preserving WebIDL
 * prototype getters and back-references to the authentic native tool.
 */
export function patchNativeModelContext(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): boolean {
  if (!doc) return false;
  const mc = (doc as Document & { modelContext?: ModelContextWithGetTools }).modelContext;
  return patchNativeModelContextHost(mc);
}

if (typeof document !== 'undefined') {
  patchNativeModelContext(document);
}
