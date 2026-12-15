const PATCHED_GET_TOOLS = new WeakSet<object>();
const PATCHED_REGISTER_TOOL = new WeakSet<object>();
const WRAPPED_NATIVE_EXECUTE = new WeakSet<(...args: unknown[]) => unknown>();
const KNOWN_NATIVE_TOOL_DESCRIPTORS = new WeakSet<object>();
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
  execute?: (...args: unknown[]) => unknown;
  [key: string]: unknown;
}

interface NativeModelContextHost {
  __isBrowserMcpServer?: boolean;
  getTools?: () => Promise<NativeToolEntry[]> | NativeToolEntry[];
  registerTool?: (tool: unknown, ...rest: unknown[]) => unknown;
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
  KNOWN_NATIVE_TOOL_DESCRIPTORS.add(normalized);
  return normalized;
}

function ensureExecutionClient(client: unknown): unknown {
  if (client !== null && typeof client === 'object') {
    if ((client as { signal?: unknown }).signal != null) {
      return client;
    }
    const fallbackSignal = new AbortController().signal;
    try {
      return new Proxy(client as Record<string | symbol, unknown>, {
        get(target, prop) {
          if (prop === 'signal') return fallbackSignal;
          const value = Reflect.get(target, prop, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
        has(target, prop) {
          return prop === 'signal' || Reflect.has(target, prop);
        },
        getOwnPropertyDescriptor(target, prop) {
          if (prop === 'signal') {
            return {
              configurable: true,
              enumerable: true,
              writable: true,
              value: fallbackSignal,
            };
          }
          return Reflect.getOwnPropertyDescriptor(target, prop);
        },
      });
    } catch {
      return { ...(client as Record<string, unknown>), signal: fallbackSignal };
    }
  }
  return { signal: new AbortController().signal };
}

function wrapNativeToolRegistration(tool: NativeToolEntry): NativeToolEntry {
  const originalExecute = tool.execute;
  if (typeof originalExecute !== 'function' || WRAPPED_NATIVE_EXECUTE.has(originalExecute)) {
    return tool;
  }
  const wrappedExecute = function (
    this: unknown,
    args: unknown,
    client?: unknown,
    ...rest: unknown[]
  ): unknown {
    return originalExecute.call(this, args, ensureExecutionClient(client), ...rest);
  };
  WRAPPED_NATIVE_EXECUTE.add(wrappedExecute);

  const wrappedTool: NativeToolEntry = { ...tool, execute: wrappedExecute };
  for (const key of WEBIDL_TOOL_KEYS) {
    if (wrappedTool[key] === undefined && tool[key] !== undefined) {
      wrappedTool[key] = tool[key];
    }
  }
  if (wrappedTool.inputSchema === undefined && tool.inputSchema !== undefined) {
    wrappedTool.inputSchema = tool.inputSchema;
  }
  return wrappedTool;
}

function tryDefinePatchMethod<K extends 'getTools' | 'registerTool'>(
  host: NativeModelContextHost,
  key: K,
  fn: NonNullable<NativeModelContextHost[K]>,
): boolean {
  try {
    Object.defineProperty(host, key, {
      configurable: true,
      writable: true,
      value: fn,
    });
  } catch {
    try {
      host[key] = fn;
    } catch {
      return false;
    }
  }
  return host[key] === fn;
}

/**
 * Returns true if `value` is a known native (raw or normalized) tool descriptor
 * returned by a patched `ModelContext.getTools()` call (WW-259, WW-279).
 */
export function isKnownNativeToolDescriptor(value: unknown): boolean {
  return typeof value === 'object' && value !== null && KNOWN_NATIVE_TOOL_DESCRIPTORS.has(value);
}

/**
 * Unwrap a schema-normalized (or shallow-cloned) native tool entry back to its
 * authentic WebIDL `RegisteredToolDeprecated` platform object so Chromium's
 * native `executeTool` brand check passes (WW-259, WW-279).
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
    const byHost = HOST_NATIVE_TOOLS.get(host)?.get(resolvedName);
    if (byHost !== undefined) {
      return byHost as T;
    }
    const underlyingNative = (host as { native?: unknown }).native;
    if (typeof underlyingNative === 'object' && underlyingNative !== null) {
      const byNativeHost = HOST_NATIVE_TOOLS.get(underlyingNative)?.get(resolvedName);
      if (byNativeHost !== undefined) {
        return byNativeHost as T;
      }
    }
  }
  return descriptor;
}

/**
 * Idempotently wrap any native (non-`BrowserMcpServer`) `ModelContext` host:
 * 1. `getTools()`: parse stringified `inputSchema` into plain objects while
 *    recording every authentic raw native tool entry for `unwrapNativeToolDescriptor`
 *    recovery (WW-241, WW-259).
 * 2. `registerTool()`: wrap `tool.execute` so Blink's 1-arg (`client === undefined`)
 *    or signal-less client invocation always supplies a valid `AbortSignal` on
 *    `client.signal` before `@mcp-b/global`'s wrapper reads `t.signal` (WW-279).
 */
export function patchNativeModelContextHost(mc: unknown): boolean {
  if (typeof mc !== 'object' || mc === null) return false;
  const host = mc as NativeModelContextHost;
  if (host.__isBrowserMcpServer === true) return false;

  let patchedAny = false;

  if (typeof host.getTools === 'function' && !PATCHED_GET_TOOLS.has(host)) {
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
        KNOWN_NATIVE_TOOL_DESCRIPTORS.add(tool);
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

    if (tryDefinePatchMethod(host, 'getTools', wrappedGetTools)) {
      PATCHED_GET_TOOLS.add(host);
      patchedAny = true;
    }
  }

  if (typeof host.registerTool === 'function' && !PATCHED_REGISTER_TOOL.has(host)) {
    const originalRegisterTool = host.registerTool.bind(host);
    const wrappedRegisterTool = (tool: unknown, ...rest: unknown[]): unknown => {
      if (tool !== null && typeof tool === 'object') {
        return originalRegisterTool(wrapNativeToolRegistration(tool as NativeToolEntry), ...rest);
      }
      return originalRegisterTool(tool, ...rest);
    };

    if (tryDefinePatchMethod(host, 'registerTool', wrappedRegisterTool)) {
      PATCHED_REGISTER_TOOL.add(host);
      patchedAny = true;
    }
  }

  return patchedAny;
}

/**
 * Chrome's native `document.modelContext.getTools()` can return `inputSchema`
 * serialized as a JSON string, causing `@mcp-b/global`'s `BrowserMcpServer`
 * backfill loop to warn `[BrowserMcpServer] Native tool "..." was not exposed
 * over MCP because its input schema is malformed.` on every route mount (WW-241),
 * and Chrome's native `executeTool` can invoke registered `execute` callbacks
 * with `client === undefined` crashing `@mcp-b/global`'s `t.signal` read (WW-279).
 *
 * Wrap a native `document.modelContext`'s `getTools()` and `registerTool()`
 * before `@mcp-b/global` runs so schemas are parsed, WebIDL prototype getters
 * and back-references are preserved, and `client.signal` is always defined.
 */
export function patchNativeModelContext(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): boolean {
  if (!doc) return false;
  const mc = (doc as Document & { modelContext?: NativeModelContextHost }).modelContext;
  return patchNativeModelContextHost(mc);
}

if (typeof document !== 'undefined') {
  patchNativeModelContext(document);
}
