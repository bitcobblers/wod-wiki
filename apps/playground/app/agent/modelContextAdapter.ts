/**
 * Headless WebMCP `modelContext` adapter and `navigator.modelContext` bridge (WW-025, WW-112, WW-130, WW-259).
 *
 * Keeps all WebMCP protocol normalization React-free:
 * - Parses all 6 WebMCP / MCP `executeTool` argument shapes and JSON-string inputs
 * - Adapts both `@mcp-b/global` `BrowserMcpServer` object-mode hosts and native Chromium string-arg hosts
 * - Mirrors `document.modelContext` onto `navigator.modelContext` without touching `Navigator.prototype.modelContext`
 */

import { unwrapNativeToolDescriptor } from './patchNativeModelContext';

const WRAPPED_EXECUTE_TOOL = Symbol('wodWrappedExecuteTool');
const WRAPPED_PARITY_MIRROR = Symbol('wodWrappedParityMirror');
const HOST_CALL_MODE = Symbol('wodModelContextCallMode');

type HostCallMode = 'descriptor-object' | 'descriptor-string' | 'name-string';

/** Structural view of the WebMCP ModelContext pieces the adapter touches. */
interface ExecuteToolHost {
  __isBrowserMcpServer?: boolean;
  [HOST_CALL_MODE]?: HostCallMode;
  [WRAPPED_PARITY_MIRROR]?: boolean;
  getTools?: () => Promise<unknown[]> | unknown[];
  listTools?: () => Promise<unknown[]> | unknown[];
  executeTool(...args: unknown[]): Promise<unknown>;
  callTool?: (...args: unknown[]) => Promise<unknown>;
}

type ExecuteToolFn = ExecuteToolHost['executeTool'];
type WrappedExecuteTool = ExecuteToolFn & { [WRAPPED_EXECUTE_TOOL]?: boolean };
type GetToolsFn = () => Promise<unknown[]>;

/** Normalized representation of any WebMCP/MCP `executeTool` invocation. */
export interface NormalizedToolCall {
  toolName?: string;
  descriptorHint?: unknown;
  input: Record<string, unknown>;
  extraArgs: unknown[];
}

/** Tool entry carrying a non-empty `name` (covers native Chromium descriptors lacking `origin`/`window`). */
interface ToolDescriptorLike {
  name: string;
}

/** Full `@mcp-b/global` `RegisteredTool` descriptor shape. */
interface RegisteredToolLike extends ToolDescriptorLike {
  origin: string;
  window: unknown;
}

/** Single-envelope call shape: `{ name, arguments | input | params | args }`. */
interface ToolCallEnvelope {
  name?: unknown;
  arguments?: unknown;
  input?: unknown;
  params?: unknown;
  args?: unknown;
}

const INVALID_JSON_ERROR_MESSAGE = 'executeTool: invalid JSON in input arguments';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isToolDescriptorLike(value: unknown): value is ToolDescriptorLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    typeof (value as { name?: unknown }).name === 'string' &&
    (value as { name: string }).name.length > 0
  );
}

function isRegisteredToolLike(value: unknown): value is RegisteredToolLike {
  return (
    isToolDescriptorLike(value) &&
    'origin' in value &&
    typeof (value as { origin?: unknown }).origin === 'string' &&
    'window' in value &&
    typeof (value as { window?: unknown }).window === 'object'
  );
}

function isToolCallEnvelope(value: unknown): value is ToolCallEnvelope {
  return typeof value === 'object' && value !== null && 'name' in value;
}

function hasEnvelopePayload(envelope: ToolCallEnvelope): boolean {
  return (
    envelope.arguments !== undefined ||
    envelope.input !== undefined ||
    envelope.params !== undefined ||
    envelope.args !== undefined
  );
}

function parseInputArgument(raw: unknown): Record<string, unknown> {
  if (raw === undefined || raw === null || raw === '') {
    return {};
  }
  if (typeof raw === 'string') {
    if (raw.trim() === '') return {};
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new TypeError(INVALID_JSON_ERROR_MESSAGE);
    }
    if (!isPlainRecord(parsed)) {
      throw new TypeError(INVALID_JSON_ERROR_MESSAGE);
    }
    return parsed;
  }
  if (isPlainRecord(raw)) {
    return raw;
  }
  throw new TypeError(INVALID_JSON_ERROR_MESSAGE);
}

function normalizeToolInput(toolName: string | undefined, input: Record<string, unknown>): Record<string, unknown> {
  if (toolName === 'ui_navigate' && typeof input.path !== 'string' && typeof input.href === 'string') {
    let path = input.href.trim();
    if (/^https?:\/\//i.test(path)) {
      try {
        const parsed = new URL(path);
        path = `${parsed.pathname}${parsed.search}${parsed.hash}` || '/';
      } catch {
        // Keep raw string if URL parse fails
      }
    }
    const { href: _href, ...rest } = input;
    return { ...rest, path };
  }
  return input;
}

/**
 * Parse all 6 WebMCP / MCP `executeTool` call shapes, decode JSON-string inputs,
 * reject malformed JSON strings with `TypeError`, and normalize `ui_navigate` `href -> path`.
 */
export function parseExecuteToolArgs(args: unknown[]): NormalizedToolCall {
  const [firstArg, secondArg, ...rest] = args;

  if (typeof firstArg === 'string') {
    const input = normalizeToolInput(firstArg, parseInputArgument(secondArg));
    return {
      toolName: firstArg,
      descriptorHint: undefined,
      input,
      extraArgs: rest,
    };
  }

  if (isToolCallEnvelope(firstArg) && typeof firstArg.name === 'string' && firstArg.name.length > 0) {
    const toolName = firstArg.name;
    const rawInput =
      secondArg !== undefined
        ? secondArg
        : hasEnvelopePayload(firstArg)
          ? (firstArg.arguments ?? firstArg.input ?? firstArg.params ?? firstArg.args)
          : undefined;
    const input = normalizeToolInput(toolName, parseInputArgument(rawInput));
    return {
      toolName,
      descriptorHint: firstArg,
      input,
      extraArgs: rest,
    };
  }

  return {
    toolName: undefined,
    descriptorHint: undefined,
    input: {},
    extraArgs: args,
  };
}

/**
 * WW-130: `@mcp-b/webmcp-polyfill` JSON-stringifies the MCP `CallToolResult`
 * produced by `@mcp-b/react-webmcp`, forcing callers to `JSON.parse` twice.
 * Unwrap one layer whenever the underlying call returns a JSON-serialized
 * object/array so both `executeTool` and `callTool` return structured objects directly.
 */
function normalizeMcpToolResult(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return raw;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return typeof parsed === 'object' && parsed !== null ? parsed : raw;
  } catch {
    return raw;
  }
}

async function resolveDescriptor(
  getTools: GetToolsFn,
  name: string | undefined,
  fallback: unknown,
): Promise<unknown> {
  if (typeof name === 'string') {
    const tools = await getTools();
    const registeredMatch = tools.find((t) => isRegisteredToolLike(t) && t.name === name);
    if (registeredMatch) return registeredMatch;
    const looseMatch = tools.find((t) => isToolDescriptorLike(t) && t.name === name);
    if (looseMatch) return looseMatch;
  }
  if (isRegisteredToolLike(fallback)) return fallback;
  throw new Error(
    typeof name === 'string'
      ? `executeTool: no registered tool named "${name}"`
      : 'executeTool: expected a registered tool descriptor or a { name, arguments } envelope',
  );
}

function isInvocationProtocolError(err: unknown): boolean {
  if (err instanceof TypeError) return true;
  const message = err instanceof Error ? err.message : String(err);
  return (
    /failed to parse input arguments/i.test(message) ||
    /parameter\s+\d+\s+is\s+not\s+of\s+type/i.test(message)
  );
}

function getProbeOrder(descriptor: unknown, nativeDescriptor: unknown): HostCallMode[] {
  if (nativeDescriptor !== descriptor) {
    return ['descriptor-string', 'name-string', 'descriptor-object'];
  }
  if (isRegisteredToolLike(descriptor)) {
    return ['descriptor-object', 'name-string', 'descriptor-string'];
  }
  return ['name-string', 'descriptor-string', 'descriptor-object'];
}

async function dispatchOriginalExecuteTool(
  host: ExecuteToolHost,
  original: ExecuteToolFn,
  toolName: string,
  descriptor: unknown,
  input: Record<string, unknown>,
  extraArgs: unknown[],
): Promise<unknown> {
  const nativeDescriptor = unwrapNativeToolDescriptor(descriptor);

  const invoke = (mode: HostCallMode): Promise<unknown> => {
    switch (mode) {
      case 'descriptor-object':
        return original.call(host, descriptor, input, ...extraArgs);
      case 'descriptor-string':
        return original.call(host, nativeDescriptor, JSON.stringify(input));
      case 'name-string':
        return original.call(host, toolName, JSON.stringify(input));
    }
  };

  if (host.__isBrowserMcpServer === true) {
    return invoke('descriptor-object');
  }

  const cachedMode = host[HOST_CALL_MODE];
  if (cachedMode) {
    return invoke(cachedMode);
  }

  const modes = getProbeOrder(descriptor, nativeDescriptor);
  for (let i = 0; i < modes.length; i += 1) {
    const mode = modes[i]!;
    try {
      const res = await invoke(mode);
      host[HOST_CALL_MODE] = mode;
      return res;
    } catch (err) {
      const isLastMode = i === modes.length - 1;
      if (isLastMode || !isInvocationProtocolError(err)) {
        throw err;
      }
    }
  }

  throw new Error(`executeTool: unable to dispatch tool "${toolName}"`);
}

/**
 * Idempotently adapt `host.executeTool` and `host.callTool` for
 * `BrowserMcpServer` (`(descriptor, object)`), native Chromium WebIDL
 * `ModelContext` (`(RegisteredToolDeprecated, jsonString)`), and string-name
 * hosts (`(toolName: string, jsonString)`).
 */
export function installModelContextExecuteToolAdapter(mc: unknown): void {
  if (typeof mc !== 'object' || mc === null) return;
  const host = mc as ExecuteToolHost;
  const original = host.executeTool;
  if (typeof original !== 'function') return;

  let dispatchExecute: ExecuteToolFn;
  if ((original as WrappedExecuteTool)[WRAPPED_EXECUTE_TOOL]) {
    dispatchExecute = original;
  } else {
    const getTools: GetToolsFn = async (): Promise<unknown[]> => {
      if (typeof host.getTools === 'function') return await host.getTools();
      if (typeof host.listTools === 'function') return await host.listTools();
      return [];
    };

    const wrapped: ExecuteToolFn = async (...args: unknown[]): Promise<unknown> => {
      const normalized = parseExecuteToolArgs(args);
      if (!normalized.toolName) {
        return normalizeMcpToolResult(await original.apply(host, args));
      }
      const descriptor = await resolveDescriptor(
        getTools,
        normalized.toolName,
        normalized.descriptorHint,
      );
      const rawResult = await dispatchOriginalExecuteTool(
        host,
        original,
        normalized.toolName,
        descriptor,
        normalized.input,
        normalized.extraArgs,
      );
      return normalizeMcpToolResult(rawResult);
    };

    (wrapped as WrappedExecuteTool)[WRAPPED_EXECUTE_TOOL] = true;
    Object.defineProperty(host, 'executeTool', { configurable: true, writable: true, value: wrapped });
    dispatchExecute = wrapped;
  }

  // WW-112: expose MCP `callTool` alias alongside `executeTool` so clients using either verb interoperate.
  if (typeof host.callTool !== 'function' || !(host.callTool as WrappedExecuteTool)[WRAPPED_EXECUTE_TOOL]) {
    const wrappedCallTool: WrappedExecuteTool = async (...args: unknown[]): Promise<unknown> =>
      dispatchExecute.apply(host, args);
    wrappedCallTool[WRAPPED_EXECUTE_TOOL] = true;
    Object.defineProperty(host, 'callTool', { configurable: true, writable: true, value: wrappedCallTool });
  }
}

function isThenable<T>(value: unknown): value is PromiseLike<T> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as PromiseLike<T>).then === 'function'
  );
}

function defineHostMethod(host: ExecuteToolHost, key: keyof ExecuteToolHost, fn: unknown): void {
  try {
    Object.defineProperty(host, key, {
      configurable: true,
      writable: true,
      value: fn,
    });
  } catch {
    // Ignore non-configurable WebIDL host methods
  }
}

/**
 * WW-112: When `navigator.modelContext` is already defined as a distinct object (e.g. an own
 * empty host or non-configurable Chromium realm), wrap its methods so an empty `navMc` (0 tools)
 * mirrors `document.modelContext` live while preserving any explicitly populated distinct `navMc`.
 */
function installParityMirror(navMc: ExecuteToolHost, getDocMc: () => ExecuteToolHost | undefined): void {
  if (navMc[WRAPPED_PARITY_MIRROR]) return;

  const ownGetTools = typeof navMc.getTools === 'function' ? navMc.getTools.bind(navMc) : undefined;
  const ownListTools = typeof navMc.listTools === 'function' ? navMc.listTools.bind(navMc) : undefined;
  const ownExecuteTool = typeof navMc.executeTool === 'function' ? navMc.executeTool.bind(navMc) : undefined;
  const ownCallTool = typeof navMc.callTool === 'function' ? navMc.callTool.bind(navMc) : undefined;

  const getFallbackDocMc = (): ExecuteToolHost | undefined => {
    const liveDoc = getDocMc();
    if (!liveDoc || liveDoc === navMc) return undefined;
    installModelContextExecuteToolAdapter(liveDoc);
    return liveDoc;
  };

  const readOwnToolsAsync = async (): Promise<unknown[]> => {
    if (ownGetTools) {
      const tools = await ownGetTools();
      if (Array.isArray(tools)) return tools;
    }
    if (ownListTools) {
      const tools = await ownListTools();
      if (Array.isArray(tools)) return tools;
    }
    return [];
  };

  const readFallbackListTools = (): Promise<unknown[]> | unknown[] => {
    const docMc = getFallbackDocMc();
    if (!docMc) return [];
    if (typeof docMc.listTools === 'function') return docMc.listTools();
    if (typeof docMc.getTools === 'function') return docMc.getTools();
    return [];
  };

  const mirroredGetTools = async (): Promise<unknown[]> => {
    const own = await readOwnToolsAsync();
    if (own.length > 0) return own;
    const docMc = getFallbackDocMc();
    if (!docMc) return own;
    if (typeof docMc.getTools === 'function') return await docMc.getTools();
    if (typeof docMc.listTools === 'function') return await docMc.listTools();
    return [];
  };

  const mirroredListTools = (): Promise<unknown[]> | unknown[] => {
    if (ownListTools) {
      const raw = ownListTools();
      if (isThenable<unknown[]>(raw)) {
        return Promise.resolve(raw).then((items) =>
          Array.isArray(items) && items.length > 0 ? items : readFallbackListTools(),
        );
      }
      if (Array.isArray(raw) && raw.length > 0) return raw;
      return readFallbackListTools();
    }
    if (ownGetTools) {
      const raw = ownGetTools();
      if (isThenable<unknown[]>(raw)) {
        return Promise.resolve(raw).then((items) =>
          Array.isArray(items) && items.length > 0 ? items : readFallbackListTools(),
        );
      }
      if (Array.isArray(raw) && raw.length > 0) return raw;
    }
    return readFallbackListTools();
  };

  const mirroredExecuteTool: WrappedExecuteTool = async (...args: unknown[]): Promise<unknown> => {
    const own = await readOwnToolsAsync();
    if (own.length === 0) {
      const docMc = getFallbackDocMc();
      if (docMc && typeof docMc.executeTool === 'function') {
        return docMc.executeTool(...args);
      }
    }
    if (ownExecuteTool) {
      return ownExecuteTool(...args);
    }
    const docMc = getFallbackDocMc();
    if (docMc && typeof docMc.executeTool === 'function') {
      return docMc.executeTool(...args);
    }
    throw new Error('navigator.modelContext.executeTool is unavailable');
  };
  mirroredExecuteTool[WRAPPED_EXECUTE_TOOL] = true;

  const mirroredCallTool: WrappedExecuteTool = async (...args: unknown[]): Promise<unknown> => {
    const own = await readOwnToolsAsync();
    if (own.length === 0) {
      const docMc = getFallbackDocMc();
      if (docMc && typeof docMc.callTool === 'function') {
        return docMc.callTool(...args);
      }
      if (docMc && typeof docMc.executeTool === 'function') {
        return docMc.executeTool(...args);
      }
    }
    if (ownCallTool) {
      return ownCallTool(...args);
    }
    return mirroredExecuteTool(...args);
  };
  mirroredCallTool[WRAPPED_EXECUTE_TOOL] = true;

  defineHostMethod(navMc, 'getTools', mirroredGetTools);
  defineHostMethod(navMc, 'listTools', mirroredListTools);
  defineHostMethod(navMc, 'executeTool', mirroredExecuteTool);
  defineHostMethod(navMc, 'callTool', mirroredCallTool);
  navMc[WRAPPED_PARITY_MIRROR] = true;
}

async function readToolsFromHost(mc: ExecuteToolHost | undefined, preferList: boolean): Promise<unknown[]> {
  if (!mc) return [];
  if (preferList) {
    if (typeof mc.listTools === 'function') {
      const res = await mc.listTools();
      if (Array.isArray(res)) return res;
    }
    if (typeof mc.getTools === 'function') {
      const res = await mc.getTools();
      if (Array.isArray(res)) return res;
    }
    return [];
  }
  if (typeof mc.getTools === 'function') {
    const res = await mc.getTools();
    if (Array.isArray(res)) return res;
  }
  if (typeof mc.listTools === 'function') {
    const res = await mc.listTools();
    if (Array.isArray(res)) return res;
  }
  return [];
}

/**
 * Mirror `document.modelContext` onto `navigator.modelContext` (shadowing any inherited
 * `Navigator.prototype.modelContext` getter without invoking it, or installing a live
 * method-level parity fallback on own/non-configurable hosts), adapt both hosts, and
 * wire `navigator.modelContextTesting` (`listTools`, `getTools`, `executeTool`, `callTool`).
 */
export function installModelContextBridge(env: { document?: Document; navigator?: Navigator }): void {
  const { document: doc, navigator: nav } = env;
  if (!doc || !nav) return;

  const docWithMc = doc as Document & { modelContext?: ExecuteToolHost };
  const docMc = docWithMc.modelContext;
  const ownNavDescriptor = Object.getOwnPropertyDescriptor(nav, 'modelContext');
  const hasOwnNavMc = Boolean(ownNavDescriptor);
  let definedNavGetter = false;

  // Shadow Navigator.prototype.modelContext via an own-property getter without ever reading
  // the prototype getter (avoids Chrome's deprecation warning and empty prototype object).
  if (docMc && !hasOwnNavMc) {
    try {
      Object.defineProperty(nav, 'modelContext', {
        configurable: true,
        enumerable: true,
        get: () => docWithMc.modelContext,
      });
      definedNavGetter = true;
    } catch {
      // Fall through to method-level parity mirror for non-configurable realms
    }
  }

  const shouldInspectNavMc = hasOwnNavMc || (Boolean(docMc) && !definedNavGetter);
  const navMc = shouldInspectNavMc
    ? (nav as Navigator & { modelContext?: ExecuteToolHost }).modelContext
    : undefined;

  installModelContextExecuteToolAdapter(docMc);
  if (navMc && navMc !== docMc) {
    installModelContextExecuteToolAdapter(navMc);
    installParityMirror(navMc, () => docWithMc.modelContext);
  }

  const hasOwnNavTesting = Boolean(Object.getOwnPropertyDescriptor(nav, 'modelContextTesting'));
  if ((navMc || docMc) && !hasOwnNavTesting) {
    const getLiveModelContext = (): ExecuteToolHost | undefined => {
      const currentOwnDesc = Object.getOwnPropertyDescriptor(nav, 'modelContext');
      const fromNav = currentOwnDesc
        ? (nav as Navigator & { modelContext?: ExecuteToolHost }).modelContext
        : undefined;
      return fromNav ?? docWithMc.modelContext;
    };

    try {
      Object.defineProperty(nav, 'modelContextTesting', {
        configurable: true,
        enumerable: true,
        value: {
          listTools: async () => {
            const mc = getLiveModelContext();
            const tools = await readToolsFromHost(mc, true);
            if (tools.length > 0) return tools;
            const liveDoc = docWithMc.modelContext;
            if (liveDoc && liveDoc !== mc) {
              return readToolsFromHost(liveDoc, true);
            }
            return tools;
          },
          getTools: async () => {
            const mc = getLiveModelContext();
            const tools = await readToolsFromHost(mc, false);
            if (tools.length > 0) return tools;
            const liveDoc = docWithMc.modelContext;
            if (liveDoc && liveDoc !== mc) {
              return readToolsFromHost(liveDoc, false);
            }
            return tools;
          },
          executeTool: async (...args: unknown[]) => {
            const mc = getLiveModelContext();
            if (mc && typeof mc.executeTool === 'function') {
              return mc.executeTool(...args);
            }
            const liveDoc = docWithMc.modelContext;
            if (liveDoc && typeof liveDoc.executeTool === 'function') {
              return liveDoc.executeTool(...args);
            }
            throw new Error('navigator.modelContext.executeTool is unavailable');
          },
          callTool: async (...args: unknown[]) => {
            const mc = getLiveModelContext();
            if (mc && typeof mc.callTool === 'function') return mc.callTool(...args);
            if (mc && typeof mc.executeTool === 'function') return mc.executeTool(...args);
            const liveDoc = docWithMc.modelContext;
            if (liveDoc && typeof liveDoc.callTool === 'function') return liveDoc.callTool(...args);
            if (liveDoc && typeof liveDoc.executeTool === 'function') return liveDoc.executeTool(...args);
            throw new Error('navigator.modelContext.callTool is unavailable');
          },
        },
      });
    } catch {
      // Ignore non-configurable navigator realms
    }
  }
}
