/**
 * Headless WebMCP `modelContext` adapter and `navigator.modelContext` bridge (WW-025, WW-112, WW-130, WW-259).
 *
 * Keeps all WebMCP protocol normalization React-free:
 * - Parses all 6 WebMCP / MCP `executeTool` argument shapes and JSON-string inputs
 * - Adapts both `@mcp-b/global` `BrowserMcpServer` object-mode hosts and native Chromium string-arg hosts
 * - Mirrors `document.modelContext` onto `navigator.modelContext` without touching `Navigator.prototype.modelContext`
 */

import {
  isKnownNativeToolDescriptor,
  patchNativeModelContextHost,
  unwrapNativeToolDescriptor,
} from './patchNativeModelContext';

const WRAPPED_EXECUTE_TOOL = Symbol('wodWrappedExecuteTool');
const HOST_CALL_MODES = new WeakMap<object, HostCallMode>();
const ADAPTED_HOST_PROXIES = new WeakMap<object, ExecuteToolHost>();
const ADAPTED_PROXY_SET = new WeakSet<object>();
const WRAPPED_PARITY_MIRRORS = new WeakSet<object>();
const PARITY_MIRROR_PROXIES = new WeakMap<object, ExecuteToolHost>();
const BRIDGE_NAV_GETTERS = new WeakSet<() => unknown>();
const BRIDGE_TESTING_MIRRORS = new WeakSet<object>();

type HostCallMode = 'descriptor-object' | 'descriptor-string' | 'name-string' | 'name-object';

/** Structural view of the WebMCP ModelContext pieces the adapter touches. */
interface ExecuteToolHost {
  __isBrowserMcpServer?: boolean;
  native?: unknown;
  getTools?: () => Promise<unknown[]> | unknown[];
  listTools?: () => Promise<unknown[]> | unknown[];
  executeTool(...args: unknown[]): Promise<unknown>;
  callTool?: (...args: unknown[]) => Promise<unknown>;
}

type ExecuteToolFn = ExecuteToolHost['executeTool'];
type WrappedExecuteTool = ExecuteToolFn & { [WRAPPED_EXECUTE_TOOL]?: boolean };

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

function isPlatformToolDescriptor(value: unknown): boolean {
  if (!isToolDescriptorLike(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto !== Object.prototype && proto !== null;
}

function findMatchingTool(tools: unknown[], name: string): unknown {
  const registeredMatch = tools.find((t) => isRegisteredToolLike(t) && t.name === name);
  if (registeredMatch) return registeredMatch;
  return tools.find((t) => isToolDescriptorLike(t) && t.name === name);
}

async function resolveDescriptor(
  host: ExecuteToolHost,
  name: string | undefined,
  fallback: unknown,
): Promise<unknown> {
  if (typeof name === 'string') {
    if (typeof host.getTools === 'function') {
      const tools = await host.getTools();
      if (Array.isArray(tools)) {
        const match = findMatchingTool(tools, name);
        if (match) return match;
      }
    }
    if (typeof host.listTools === 'function') {
      const tools = await host.listTools();
      if (Array.isArray(tools)) {
        const match = findMatchingTool(tools, name);
        if (match) return match;
      }
    }
  }
  if (
    isRegisteredToolLike(fallback) ||
    isKnownNativeToolDescriptor(fallback) ||
    isPlatformToolDescriptor(fallback)
  ) {
    return fallback;
  }
  throw new Error(
    typeof name === 'string'
      ? `executeTool: no registered tool named "${name}"`
      : 'executeTool: expected a registered tool descriptor or a { name, arguments } envelope',
  );
}

function getErrorNameAndMessage(err: unknown): { name: string; message: string } {
  if (typeof err === 'object' && err !== null) {
    const record = err as { name?: unknown; message?: unknown };
    const name = typeof record.name === 'string' ? record.name : '';
    const message = typeof record.message === 'string' ? record.message : String(err);
    return { name, message };
  }
  return { name: '', message: String(err) };
}

function isDomainValidationError(name: string, message: string): boolean {
  return (
    name === 'ZodError' ||
    /\bZodError\b/i.test(message) ||
    /unrecognized key/i.test(message) ||
    /no registered tool named/i.test(message)
  );
}

function isInvocationProtocolError(err: unknown): boolean {
  const { name, message } = getErrorNameAndMessage(err);
  if (isDomainValidationError(name, message)) {
    return false;
  }
  if (err instanceof TypeError || name === 'TypeError') {
    return true;
  }
  return (
    /failed to parse input arguments/i.test(message) ||
    /parameter\s+\d+\s+is\s+not\s+of\s+type/i.test(message) ||
    /arguments required/i.test(message) ||
    /invalid input arguments/i.test(message) ||
    /expected.*string/i.test(message) ||
    /inputObject must be an object/i.test(message)
  );
}

function getProbeOrder(
  host: ExecuteToolHost,
  descriptor: unknown,
  nativeDescriptor: unknown,
): HostCallMode[] {
  if (nativeDescriptor !== descriptor) {
    return ['descriptor-string', 'name-string', 'descriptor-object', 'name-object'];
  }
  if (host.__isBrowserMcpServer === true) {
    return ['descriptor-object', 'descriptor-string', 'name-string', 'name-object'];
  }
  if (isRegisteredToolLike(descriptor)) {
    return ['descriptor-object', 'name-string', 'descriptor-string', 'name-object'];
  }
  return ['name-string', 'descriptor-string', 'descriptor-object', 'name-object'];
}

async function dispatchOriginalExecuteTool(
  host: ExecuteToolHost,
  original: ExecuteToolFn,
  toolName: string,
  descriptor: unknown,
  input: Record<string, unknown>,
  extraArgs: unknown[],
): Promise<unknown> {
  const nativeDescriptor = unwrapNativeToolDescriptor(descriptor, host, toolName);

  const invoke = (mode: HostCallMode): Promise<unknown> => {
    switch (mode) {
      case 'descriptor-object':
        return original.call(host, descriptor, input, ...extraArgs);
      case 'descriptor-string':
        return original.call(host, nativeDescriptor, JSON.stringify(input));
      case 'name-string':
        return original.call(host, toolName, JSON.stringify(input));
      case 'name-object':
        return original.call(host, toolName, input, ...extraArgs);
    }
  };

  const cachedMode = HOST_CALL_MODES.get(host);
  const probeOrder = getProbeOrder(host, descriptor, nativeDescriptor);
  const modes = cachedMode
    ? [cachedMode, ...probeOrder.filter((mode) => mode !== cachedMode)]
    : probeOrder;

  for (let i = 0; i < modes.length; i += 1) {
    const mode = modes[i]!;
    try {
      const res = await invoke(mode);
      HOST_CALL_MODES.set(host, mode);
      return res;
    } catch (err) {
      const isProtocolErr = isInvocationProtocolError(err);
      if (mode === cachedMode && isProtocolErr) {
        HOST_CALL_MODES.delete(host);
      }
      const isLastMode = i === modes.length - 1;
      if (isLastMode || !isProtocolErr) {
        throw err;
      }
    }
  }

  throw new Error(`executeTool: unable to dispatch tool "${toolName}"`);
}

function tryDefineHostMethod(
  host: ExecuteToolHost,
  key: 'executeTool' | 'callTool' | 'getTools' | 'listTools',
  fn: unknown,
): boolean {
  try {
    Object.defineProperty(host, key, {
      configurable: true,
      writable: true,
      value: fn,
    });
    return host[key] === fn;
  } catch {
    return false;
  }
}

function createHostMethodProxy(
  host: ExecuteToolHost,
  overrides: Partial<Record<'executeTool' | 'callTool' | 'getTools' | 'listTools', unknown>>,
): ExecuteToolHost {
  const proxyTarget: ExecuteToolHost = {} as ExecuteToolHost;
  const proxy = new Proxy(proxyTarget, {
    get(_target, prop) {
      if (typeof prop === 'string' && prop in overrides) {
        return overrides[prop as keyof typeof overrides];
      }
      const value = Reflect.get(host, prop, host);
      return typeof value === 'function' ? value.bind(host) : value;
    },
    set(_target, prop, value) {
      return Reflect.set(host, prop, value, host);
    },
    has(_target, prop) {
      return (typeof prop === 'string' && prop in overrides) || Reflect.has(host, prop);
    },
    ownKeys() {
      const keys = new Set<string | symbol>(Reflect.ownKeys(host));
      for (const key of Object.keys(overrides)) {
        keys.add(key);
      }
      return Array.from(keys);
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop === 'string' && prop in overrides) {
        return {
          configurable: true,
          enumerable: true,
          writable: true,
          value: overrides[prop as keyof typeof overrides],
        };
      }
      const desc = Reflect.getOwnPropertyDescriptor(host, prop);
      if (!desc) return undefined;
      return {
        configurable: true,
        enumerable: desc.enumerable ?? true,
        writable: true,
        value: Reflect.get(host, prop, host),
      };
    },
    getPrototypeOf() {
      return Reflect.getPrototypeOf(host);
    },
  });
  ADAPTED_PROXY_SET.add(proxy);
  return proxy;
}

async function dispatchNamelessDescriptor(
  host: ExecuteToolHost,
  original: ExecuteToolFn,
  descriptor: unknown,
): Promise<unknown> {
  const nativeDescriptor = unwrapNativeToolDescriptor(descriptor, host);
  const cachedMode = HOST_CALL_MODES.get(host);
  const modes: Array<'descriptor-string' | 'descriptor-object'> =
    cachedMode === 'descriptor-object'
      ? ['descriptor-object', 'descriptor-string']
      : ['descriptor-string', 'descriptor-object'];

  for (let i = 0; i < modes.length; i += 1) {
    const mode = modes[i]!;
    try {
      const res =
        mode === 'descriptor-string'
          ? await original.call(host, nativeDescriptor, '{}')
          : await original.call(host, descriptor, {});
      HOST_CALL_MODES.set(host, mode);
      return res;
    } catch (err) {
      const isProtocolErr = isInvocationProtocolError(err);
      if (mode === cachedMode && isProtocolErr) {
        HOST_CALL_MODES.delete(host);
      }
      if (i === modes.length - 1 || !isProtocolErr) {
        throw err;
      }
    }
  }

  return original.call(host, descriptor, {});
}

/**
 * Idempotently adapt `host.executeTool` and `host.callTool` for
 * `BrowserMcpServer` (`(descriptor, object)` or Blink-backed string args),
 * native Chromium WebIDL `ModelContext` (`(RegisteredToolDeprecated, jsonString)`),
 * and string-name hosts (`(toolName: string, jsonString)`).
 *
 * Returns `mc` itself when direct property wrapping succeeds, or a cached
 * `Proxy` preserving `this === rawHost` when `mc.executeTool` is non-configurable.
 */
export function installModelContextExecuteToolAdapter<T>(mc: T): T {
  if (typeof mc !== 'object' || mc === null) return mc;
  if (ADAPTED_PROXY_SET.has(mc) || BRIDGE_TESTING_MIRRORS.has(mc)) return mc;
  const host = mc as unknown as ExecuteToolHost;
  const existingProxy = ADAPTED_HOST_PROXIES.get(host);
  if (existingProxy) return existingProxy as unknown as T;

  if (!WRAPPED_PARITY_MIRRORS.has(host)) {
    patchNativeModelContextHost(host);
    if (host.native) {
      patchNativeModelContextHost(host.native);
    }
  }

  const original = host.executeTool;
  if (typeof original !== 'function') return mc;

  let dispatchExecute: ExecuteToolFn;
  let executeDefined: boolean;

  if ((original as WrappedExecuteTool)[WRAPPED_EXECUTE_TOOL]) {
    dispatchExecute = original;
    executeDefined = true;
  } else {
    const wrapped: ExecuteToolFn = async (...args: unknown[]): Promise<unknown> => {
      const normalized = parseExecuteToolArgs(args);
      if (!normalized.toolName) {
        if (args.length === 1 && typeof args[0] === 'object' && args[0] !== null) {
          return normalizeMcpToolResult(await dispatchNamelessDescriptor(host, original, args[0]));
        }
        return normalizeMcpToolResult(await original.apply(host, args));
      }
      const descriptor = await resolveDescriptor(
        host,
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
    executeDefined = tryDefineHostMethod(host, 'executeTool', wrapped);
    dispatchExecute = wrapped;
  }

  // WW-112: expose MCP `callTool` alias alongside `executeTool` so clients using either verb interoperate.
  let callToolFn: WrappedExecuteTool;
  let callDefined: boolean;
  if (typeof host.callTool === 'function' && (host.callTool as WrappedExecuteTool)[WRAPPED_EXECUTE_TOOL]) {
    callToolFn = host.callTool as WrappedExecuteTool;
    callDefined = true;
  } else {
    const wrappedCallTool: WrappedExecuteTool = async (...args: unknown[]): Promise<unknown> =>
      dispatchExecute.apply(host, args);
    wrappedCallTool[WRAPPED_EXECUTE_TOOL] = true;
    callToolFn = wrappedCallTool;
    callDefined = tryDefineHostMethod(host, 'callTool', wrappedCallTool);
  }

  if (executeDefined && callDefined) {
    return mc;
  }

  const proxy = createHostMethodProxy(host, {
    executeTool: dispatchExecute,
    callTool: callToolFn,
  });
  ADAPTED_HOST_PROXIES.set(host, proxy);
  return proxy as unknown as T;
}

function isThenable<T>(value: unknown): value is PromiseLike<T> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as PromiseLike<T>).then === 'function'
  );
}

/**
 * WW-112: When `navigator.modelContext` is already defined as a distinct object (e.g. an own
 * empty host or non-configurable Chromium realm), wrap its methods so an empty `navMc` (0 tools)
 * mirrors `document.modelContext` live while preserving any explicitly populated distinct `navMc`.
 */
function installParityMirror(
  navMc: ExecuteToolHost,
  getDocMc: () => ExecuteToolHost | undefined,
): ExecuteToolHost {
  if (WRAPPED_PARITY_MIRRORS.has(navMc)) return navMc;
  const cachedProxy = PARITY_MIRROR_PROXIES.get(navMc);
  if (cachedProxy) return cachedProxy;

  const ownGetTools = typeof navMc.getTools === 'function' ? navMc.getTools.bind(navMc) : undefined;
  const ownListTools = typeof navMc.listTools === 'function' ? navMc.listTools.bind(navMc) : undefined;
  const ownExecuteTool = typeof navMc.executeTool === 'function' ? navMc.executeTool.bind(navMc) : undefined;
  const ownCallTool = typeof navMc.callTool === 'function' ? navMc.callTool.bind(navMc) : undefined;

  const getFallbackDocMc = (): ExecuteToolHost | undefined => {
    const liveDoc = getDocMc();
    if (!liveDoc || liveDoc === navMc) return undefined;
    return installModelContextExecuteToolAdapter(liveDoc);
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

  const getOk = tryDefineHostMethod(navMc, 'getTools', mirroredGetTools);
  const listOk = tryDefineHostMethod(navMc, 'listTools', mirroredListTools);
  const execOk = tryDefineHostMethod(navMc, 'executeTool', mirroredExecuteTool);
  const callOk = tryDefineHostMethod(navMc, 'callTool', mirroredCallTool);

  if (getOk && listOk && execOk && callOk) {
    WRAPPED_PARITY_MIRRORS.add(navMc);
    return navMc;
  }

  const proxy = createHostMethodProxy(navMc, {
    getTools: mirroredGetTools,
    listTools: mirroredListTools,
    executeTool: mirroredExecuteTool,
    callTool: mirroredCallTool,
  });
  WRAPPED_PARITY_MIRRORS.add(proxy);
  PARITY_MIRROR_PROXIES.set(navMc, proxy);
  return proxy;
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
 * `Navigator.prototype.modelContext` getter without invoking it, or adapting native-only
 * `Navigator.prototype.modelContext` when `document.modelContext` is absent), adapt both hosts
 * including post-bootstrap replacements, and wire `navigator.modelContextTesting`.
 */
export function installModelContextBridge(env: { document?: Document; navigator?: Navigator }): void {
  const { document: doc, navigator: nav } = env;
  if (!doc || !nav) return;

  const docWithMc = doc as Document & { modelContext?: ExecuteToolHost };
  const navWithMc = nav as Navigator & {
    modelContext?: ExecuteToolHost;
    modelContextTesting?: ExecuteToolHost;
  };
  const docMc = docWithMc.modelContext;
  const ownNavDescriptor = Object.getOwnPropertyDescriptor(nav, 'modelContext');
  const hasBridgeNavGetter = Boolean(
    ownNavDescriptor?.get && BRIDGE_NAV_GETTERS.has(ownNavDescriptor.get),
  );
  const hasOwnNavMc = Boolean(ownNavDescriptor) && !hasBridgeNavGetter;
  let definedNavGetter = hasBridgeNavGetter;

  // Shadow Navigator.prototype.modelContext via a live-adapting own-property getter without ever
  // reading the prototype getter (avoids Chrome's deprecation warning and empty prototype object).
  if (docMc && !hasOwnNavMc && !hasBridgeNavGetter) {
    const bridgeGetter = (): ExecuteToolHost | undefined => {
      const liveDocMc = docWithMc.modelContext;
      return liveDocMc ? installModelContextExecuteToolAdapter(liveDocMc) : liveDocMc;
    };
    try {
      Object.defineProperty(nav, 'modelContext', {
        configurable: true,
        enumerable: true,
        get: bridgeGetter,
      });
      BRIDGE_NAV_GETTERS.add(bridgeGetter);
      definedNavGetter = true;
    } catch {
      // Fall through to method-level parity mirror for non-configurable realms
    }
  }

  // Only inspect navigator.modelContext when:
  // - it is an own property (non-bridge),
  // - shadowing failed for a non-configurable realm, or
  // - document.modelContext is absent (native-only Navigator.prototype.modelContext).
  const shouldInspectNavMc = hasOwnNavMc || !definedNavGetter;
  const navMc = shouldInspectNavMc ? navWithMc.modelContext : undefined;

  if (docMc) {
    installModelContextExecuteToolAdapter(docMc);
  }

  if (navMc && navMc !== docMc) {
    const adaptedNavMc = installModelContextExecuteToolAdapter(navMc);
    const finalNavMc = docMc
      ? installParityMirror(adaptedNavMc, () => docWithMc.modelContext)
      : adaptedNavMc;
    if (finalNavMc !== navMc && (!ownNavDescriptor || ownNavDescriptor.configurable)) {
      const proxyGetter = (): ExecuteToolHost => finalNavMc;
      try {
        Object.defineProperty(nav, 'modelContext', {
          configurable: true,
          enumerable: true,
          get: proxyGetter,
        });
        BRIDGE_NAV_GETTERS.add(proxyGetter);
      } catch {
        // Ignore non-configurable navigator realms
      }
    }
  }

  const ownNavTestingDesc = Object.getOwnPropertyDescriptor(nav, 'modelContextTesting');
  if (ownNavTestingDesc) {
    const existingTesting = navWithMc.modelContextTesting;
    if (existingTesting && !BRIDGE_TESTING_MIRRORS.has(existingTesting)) {
      const adaptedTesting = installModelContextExecuteToolAdapter(existingTesting);
      if (adaptedTesting !== existingTesting && ownNavTestingDesc.configurable) {
        try {
          Object.defineProperty(nav, 'modelContextTesting', {
            configurable: true,
            enumerable: true,
            value: adaptedTesting,
          });
        } catch {
          // Ignore non-configurable navigator realms
        }
      }
    }
    return;
  }

  if (navMc || docMc) {
    const getLiveModelContext = (): ExecuteToolHost | undefined => {
      const currentOwnDesc = Object.getOwnPropertyDescriptor(nav, 'modelContext');
      const fromNav = currentOwnDesc
        ? navWithMc.modelContext
        : !docWithMc.modelContext
          ? navWithMc.modelContext
          : undefined;
      const live = fromNav ?? docWithMc.modelContext;
      return live ? installModelContextExecuteToolAdapter(live) : undefined;
    };

    const getAdaptedLiveDoc = (): ExecuteToolHost | undefined => {
      const liveDoc = docWithMc.modelContext;
      return liveDoc ? installModelContextExecuteToolAdapter(liveDoc) : undefined;
    };

    const testingMirror = {
      listTools: async () => {
        const mc = getLiveModelContext();
        const tools = await readToolsFromHost(mc, true);
        if (tools.length > 0) return tools;
        const liveDoc = getAdaptedLiveDoc();
        if (liveDoc && liveDoc !== mc) {
          return readToolsFromHost(liveDoc, true);
        }
        return tools;
      },
      getTools: async () => {
        const mc = getLiveModelContext();
        const tools = await readToolsFromHost(mc, false);
        if (tools.length > 0) return tools;
        const liveDoc = getAdaptedLiveDoc();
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
        const liveDoc = getAdaptedLiveDoc();
        if (liveDoc && typeof liveDoc.executeTool === 'function') {
          return liveDoc.executeTool(...args);
        }
        throw new Error('navigator.modelContext.executeTool is unavailable');
      },
      callTool: async (...args: unknown[]) => {
        const mc = getLiveModelContext();
        if (mc && typeof mc.callTool === 'function') return mc.callTool(...args);
        if (mc && typeof mc.executeTool === 'function') return mc.executeTool(...args);
        const liveDoc = getAdaptedLiveDoc();
        if (liveDoc && typeof liveDoc.callTool === 'function') return liveDoc.callTool(...args);
        if (liveDoc && typeof liveDoc.executeTool === 'function') return liveDoc.executeTool(...args);
        throw new Error('navigator.modelContext.callTool is unavailable');
      },
    };
    BRIDGE_TESTING_MIRRORS.add(testingMirror);

    try {
      Object.defineProperty(nav, 'modelContextTesting', {
        configurable: true,
        enumerable: true,
        value: testingMirror,
      });
    } catch {
      // Ignore non-configurable navigator realms
    }
  }
}
