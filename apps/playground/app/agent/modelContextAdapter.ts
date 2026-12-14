/**
 * Headless WebMCP `modelContext` adapter and `navigator.modelContext` bridge (WW-025, WW-112, WW-130, WW-259).
 *
 * Keeps all WebMCP protocol normalization React-free:
 * - Parses all 6 WebMCP / MCP `executeTool` argument shapes and JSON-string inputs
 * - Adapts both `@mcp-b/global` `BrowserMcpServer` object-mode hosts and native Chromium string-arg hosts
 * - Mirrors `document.modelContext` onto `navigator.modelContext` without touching `Navigator.prototype.modelContext`
 */

const WRAPPED_EXECUTE_TOOL = Symbol('wodWrappedExecuteTool');
const HOST_CALL_MODE = Symbol('wodModelContextCallMode');

type HostCallMode = 'object' | 'string';

/** Structural view of the WebMCP ModelContext pieces the adapter touches. */
interface ExecuteToolHost {
  __isBrowserMcpServer?: boolean;
  [HOST_CALL_MODE]?: HostCallMode;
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
    return { ...input, path };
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
  return /failed to parse input arguments/i.test(message);
}

async function dispatchOriginalExecuteTool(
  host: ExecuteToolHost,
  original: ExecuteToolFn,
  toolName: string,
  descriptor: unknown,
  input: Record<string, unknown>,
  extraArgs: unknown[],
): Promise<unknown> {
  const invoke = (mode: HostCallMode): Promise<unknown> =>
    mode === 'string'
      ? original.call(host, toolName, JSON.stringify(input))
      : original.call(host, descriptor, input, ...extraArgs);

  if (host.__isBrowserMcpServer === true) {
    return invoke('object');
  }

  const cachedMode = host[HOST_CALL_MODE];
  if (cachedMode) {
    return invoke(cachedMode);
  }

  const preferredMode: HostCallMode = isRegisteredToolLike(descriptor) ? 'object' : 'string';
  const alternateMode: HostCallMode = preferredMode === 'object' ? 'string' : 'object';

  try {
    const res = await invoke(preferredMode);
    host[HOST_CALL_MODE] = preferredMode;
    return res;
  } catch (err) {
    if (!isInvocationProtocolError(err)) {
      throw err;
    }
    const res = await invoke(alternateMode);
    host[HOST_CALL_MODE] = alternateMode;
    return res;
  }
}

/**
 * Idempotently adapt `host.executeTool` and `host.callTool` for both
 * `BrowserMcpServer` (`(descriptor, object)`) and native Chromium `ModelContext`
 * (`(toolName: string, inputJson: string)`) hosts.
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

/**
 * Mirror `document.modelContext` onto `navigator.modelContext` (shadowing any inherited
 * `Navigator.prototype.modelContext` getter without invoking it), adapt both hosts, and
 * wire `navigator.modelContextTesting` (`listTools`, `getTools`, `executeTool`, `callTool`).
 */
export function installModelContextBridge(env: { document?: Document; navigator?: Navigator }): void {
  const { document: doc, navigator: nav } = env;
  if (!doc || !nav) return;

  const docWithMc = doc as Document & { modelContext?: ExecuteToolHost };
  const docMc = docWithMc.modelContext;
  const ownNavDescriptor = Object.getOwnPropertyDescriptor(nav, 'modelContext');
  const hasOwnNavMc = Boolean(ownNavDescriptor);

  // Shadow Navigator.prototype.modelContext via an own-property getter without ever reading
  // the prototype getter (avoids Chrome's deprecation warning and empty prototype object).
  if (docMc && !hasOwnNavMc) {
    try {
      Object.defineProperty(nav, 'modelContext', {
        configurable: true,
        enumerable: true,
        get: () => docWithMc.modelContext,
      });
    } catch {
      // Ignore non-configurable navigator realms
    }
  }

  const navMc = hasOwnNavMc
    ? (nav as Navigator & { modelContext?: ExecuteToolHost }).modelContext
    : undefined;
  installModelContextExecuteToolAdapter(docMc);
  if (navMc && navMc !== docMc) {
    installModelContextExecuteToolAdapter(navMc);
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
            if (mc && typeof mc.listTools === 'function') return await mc.listTools();
            if (mc && typeof mc.getTools === 'function') return await mc.getTools();
            return [];
          },
          getTools: async () => {
            const mc = getLiveModelContext();
            if (mc && typeof mc.getTools === 'function') return await mc.getTools();
            if (mc && typeof mc.listTools === 'function') return await mc.listTools();
            return [];
          },
          executeTool: async (...args: unknown[]) => {
            const mc = getLiveModelContext();
            if (!mc || typeof mc.executeTool !== 'function') {
              throw new Error('navigator.modelContext.executeTool is unavailable');
            }
            return mc.executeTool(...args);
          },
          callTool: async (...args: unknown[]) => {
            const mc = getLiveModelContext();
            if (mc && typeof mc.callTool === 'function') return mc.callTool(...args);
            if (mc && typeof mc.executeTool === 'function') return mc.executeTool(...args);
            throw new Error('navigator.modelContext.callTool is unavailable');
          },
        },
      });
    } catch {
      // Ignore non-configurable navigator realms
    }
  }
}
