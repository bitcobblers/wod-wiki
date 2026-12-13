import React, { useEffect, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useWebMCP } from '@mcp-b/react-webmcp';
import { agentTools, createAgent, registerTools } from '@ui-sdk/react/agent';
import { toNotebookId } from '@bitcobblers/wod-wiki-core';
import {
  DOMAIN_AGENT_TOOLS,
  type AgentDomainContext,
  type AnyAgentToolSpec,
} from '@bitcobblers/wod-wiki-engine/agent';
import { useAnalyticsUnitPreference } from '@bitcobblers/wod-wiki-ui';
import {
  useActiveEditorBridge,
  useActiveExplorerBridge,
  useActivePeekBridge,
  useActiveResultsBridge,
  useActiveSettingsBridge,
  useActiveStreamBridge,
  useSurfaceBusy,
} from '@/agent/surfaceBridges';
import { getClockSnapshot, subscribeClock } from '@/clock/clockCommands';
import { useAudioOptional } from '@/contexts/AudioContext';
import { useDebugMode } from '@/contexts/DebugModeContext';
import { useTheme } from '@/contexts/ThemeProvider';
import {
  getCastBackend,
  setActiveCastTransport,
  sharedCastSessionManager,
} from '@/hooks/useCastSignaling';
import { invalidateSeedContent } from '@/services/content/seedContent';
import { getAppEffortRegistry, hydrateAppEffortRegistry } from '@/services/effortRegistry';
import { getAppEquipmentRegistry, hydrateAppEquipmentRegistry } from '@/services/equipmentRegistry';
import { playgroundFeedCatalogStore } from '@/services/feed/feedCatalog';
import { flushFeedStatePersistence, setFeedSubscribed, setNotebookSubscribed } from '@/services/feed/feedSubscriptions';
import {
  deleteFeedSource,
  subscribeFeed,
  syncFeedSource,
  unsubscribeFeedSource,
} from '@/services/feed/feedSync';
import { useFeedImportPending, useFeedReadiness } from '@/services/feed/feedReadiness';
import { refreshPageSources } from '@/services/queryService';
import { storageService } from '@/services/storage';
import { clearPendingUnloadResult } from '@/hooks/useWorkbenchServices';
import { clearHaltedRun, clearLiveRunCheckpoint } from '@/stores/activeRunStore';
import { useNav } from '../nav/NavContext';
import { notifyScheduleChanged } from '../services/journalSchedule';
import { useStreamResults } from '../views/stream/streamResults';
import { isAgentConfirmHostMounted, requestAgentConfirmation } from './AgentConfirmHost';
import { EditorAgentTools, PeekAgentTools } from './EditorAgentTools';
import { ExplorerAgentTools } from './ExplorerAgentTools';
import { LiveClockAgentTools } from './LiveClockAgentTools';
import { ResultsAgentTools } from './ResultsAgentTools';
import { StreamAgentTools } from './StreamAgentTools';
import { recordWebMcpToolInvocation, trackMountedWebMcpTool } from './toolLogStore';
import { handleAgentStoresMutated } from './agentStoreReactivity';
import { waitForUiCommit } from './uiCommit';
import {
  uiCastControlSchema,
  uiGetViewContextSchema,
  uiNavigateSchema,
  uiPreferencesSchema,
} from './uiToolSpecs';

// ── WW-025: executeTool call-shape normalization ───────────────────────────

export const uiSdkAgent = createAgent({
  allow: (step, options) =>
    step.confirm
      ? requestAgentConfirmation(
          {
            action: `ui.${step.action}`,
            targetId: String(step.ref),
            summary: step.confirm,
          },
          options,
        )
      : true,
});

const WRAPPED_EXECUTE_TOOL = Symbol('wodWrappedExecuteTool');

/** Structural view of the WebMCP ModelContext pieces the wrapper touches. */
interface ExecuteToolHost {
  getTools?: () => Promise<unknown[]>;
  listTools?: () => Promise<unknown[]>;
  executeTool(...args: unknown[]): Promise<unknown>;
  callTool?: (...args: unknown[]) => Promise<unknown>;
}

/**
 * WW-130: `@mcp-b/webmcp-polyfill` JSON-stringifies the MCP `CallToolResult`
 * produced by `@mcp-b/react-webmcp`, forcing callers to `JSON.parse` twice.
 * Unwrap one layer whenever the underlying call returns a JSON-serialized
 * object/array (such as `{ content: [...], structuredContent?, isError? }`)
 * so both `executeTool` and `callTool` return structured objects directly.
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

type ExecuteToolFn = ExecuteToolHost['executeTool'];

type WrappedExecuteTool = ExecuteToolFn & { [WRAPPED_EXECUTE_TOOL]?: boolean };

type GetToolsFn = () => Promise<unknown[]>;

/** The pieces of a live `RegisteredTool` the wrapper needs to recognize one. */
interface RegisteredToolLike {
  name: string;
  origin: string;
  window: unknown;
}

function isRegisteredToolLike(value: unknown): value is RegisteredToolLike {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'name' in value && typeof value.name === 'string' &&
    'origin' in value && typeof value.origin === 'string' &&
    'window' in value && typeof value.window === 'object'
  );
}

/** Single-envelope call shape: `{ name, arguments | input | params | args }`. */
interface ToolCallEnvelope {
  name?: unknown;
  arguments?: unknown;
  input?: unknown;
  params?: unknown;
  args?: unknown;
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

function unwrapEnvelopeInput(envelope: ToolCallEnvelope): object {
  const raw = envelope.arguments ?? envelope.input ?? envelope.params ?? envelope.args;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as object;
    } catch {
      return {};
    }
  }
  return (raw ?? {}) as object;
}

function normalizeToolInput(toolName: unknown, input: object | undefined): object {
  const base = (input ?? {}) as Record<string, unknown>;
  if (toolName === 'ui_navigate' && typeof base.path !== 'string' && typeof base.href === 'string') {
    let path = base.href.trim();
    if (/^https?:\/\//i.test(path)) {
      try {
        const parsed = new URL(path);
        path = `${parsed.pathname}${parsed.search}${parsed.hash}` || '/';
      } catch {
        // Keep raw string if URL parse fails
      }
    }
    return { ...base, path };
  }
  return base;
}

async function resolveDescriptor(getTools: GetToolsFn, name: unknown, fallback: unknown): Promise<unknown> {
  if (typeof name === 'string') {
    const tools = await getTools();
    const match = tools.find((t) => isRegisteredToolLike(t) && t.name === name);
    if (match) return match;
  }
  if (isRegisteredToolLike(fallback)) return fallback;
  throw new Error(
    typeof name === 'string'
      ? `executeTool: no registered tool named "${name}"`
      : 'executeTool: expected a registered tool descriptor or a { name, arguments } envelope',
  );
}

/**
 * WW-025: the WebMCP `executeTool` signature is `(RegisteredTool, input?)`,
 * but agents routinely call `executeTool('ui_preferences', {...})` or the
 * MCP single envelope `executeTool({ name, arguments })`; the polyfill
 * defaults the missing input to `{}`, silently dropping every argument.
 * Installs a shape-normalizing `executeTool` on `mc` idempotently
 * (StrictMode-safe) so all three call shapes deliver the intended
 * arguments to the tool handler.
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
    const getTools = async (): Promise<unknown[]> => {
      if (typeof host.getTools === 'function') return host.getTools();
      if (typeof host.listTools === 'function') return host.listTools();
      return [];
    };
    const wrapped: ExecuteToolFn = async (...args: unknown[]): Promise<unknown> => {
      const [firstArg, secondArg] = args;
      if (args.length >= 2 && isRegisteredToolLike(firstArg)) {
        return normalizeMcpToolResult(
          await original.call(
            host,
            firstArg,
            normalizeToolInput(firstArg.name, secondArg as object | undefined),
            args[2],
          ),
        );
      }
      if (typeof firstArg === 'string') {
        const descriptor = await resolveDescriptor(getTools, firstArg, undefined);
        return normalizeMcpToolResult(
          await original.call(host, descriptor, normalizeToolInput(firstArg, (secondArg ?? {}) as object), args[2]),
        );
      }
      if (isToolCallEnvelope(firstArg)) {
        // Support `(listToolsEntry, input)` where `firstArg` is a descriptor-like object
        // without `origin`/`window` and without embedded `arguments`/`input`/`params`/`args`.
        const rawInput =
          !hasEnvelopePayload(firstArg) && typeof secondArg === 'object' && secondArg !== null
            ? (secondArg as object)
            : unwrapEnvelopeInput(firstArg);
        const input = normalizeToolInput(firstArg.name, rawInput);
        const descriptor = await resolveDescriptor(getTools, firstArg.name, firstArg);
        return normalizeMcpToolResult(await original.call(host, descriptor, input, args[2]));
      }
      return normalizeMcpToolResult(await original.apply(host, args));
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

const DomainWebMcpToolRegistration: React.FC<{ spec: AnyAgentToolSpec }> = ({ spec }) => {
  useEffect(() => {
    return trackMountedWebMcpTool({
      name: spec.name,
      title: spec.title,
      description: spec.description,
      tier: spec.tier,
      scope: 'domain',
    });
  }, [spec]);

  useWebMCP({
    name: spec.name,
    title: spec.title,
    description: spec.description,
    inputSchema: spec.inputSchema,
    annotations: spec.annotations,
    async execute(args, options) {
      const started = performance.now();
      const ctx: AgentDomainContext = {
        storage: storageService.storage,
        baseUrl: typeof window !== 'undefined' ? window.location.origin : '',
        feedLifecycle: {
          subscribe: async (sourceId, opts) => {
            if (opts?.notebookIds?.length) {
              setFeedSubscribed(sourceId, true);
              for (const nbId of opts.notebookIds) {
                setNotebookSubscribed(sourceId, nbId, true);
              }
              await flushFeedStatePersistence();
            }
            const outcome = opts?.notebookIds?.length
              ? await syncFeedSource(sourceId, { notebookIds: opts.notebookIds, preserveSubscriptionState: true })
              : await subscribeFeed(sourceId, { offlinePolicy: sourceId === 'core' ? 'offline-full' : 'index-only' });
            return {
              sourceId,
              subscribed: true,
              notebookIds: opts?.notebookIds ?? null,
              synced: outcome !== 'error',
            };
          },
          unsubscribe: async (sourceId) => {
            const { deleted } = await unsubscribeFeedSource(sourceId);
            return { sourceId, unsubscribed: true, deletedNotes: deleted };
          },
          delete: async (sourceId) => {
            const { deleted } = await deleteFeedSource(sourceId);
            return { sourceId, deleted: true, deletedNotes: deleted };
          },
          listNotebooks: async () => {
            const rows = await playgroundFeedCatalogStore.getAllNotebooks();
            return rows.map((row) => ({
              notebookId: toNotebookId(row.slug),
              slug: row.slug,
              name: row.label,
              description: row.description,
              icon: row.icon,
              origin: row.origin,
              writable: row.origin === 'user',
              public: row.public === true,
              noteCount: row.count,
              subscribed: row.subscribed,
              feedId: row.feedId,
            }));
          },
        },
        confirmDestructive: (req, signal) => requestAgentConfirmation(req, options, signal),
        confirmTimeoutMs: isAgentConfirmHostMounted() ? 25_000 : 1_500,
        onMutated: async (stores) => {
          invalidateSeedContent();
          await refreshPageSources().catch(() => {});
          await handleAgentStoresMutated(stores);
          if (
            stores.some((s) =>
              s === 'property_overrides' || s === 'efforts' || s === 'equipment' || s === 'tags' || s === 'tag_types',
            )
          ) {
            await Promise.allSettled([
              hydrateAppEffortRegistry(getAppEffortRegistry()),
              hydrateAppEquipmentRegistry(getAppEquipmentRegistry()),
            ]);
          }
        },
      };
      try {
        const output = await spec.execute(args, ctx);
        if (spec.name === 'wod_session_delete') {
          const deletedId = (args as { sessionId?: unknown } | undefined)?.sessionId;
          if (typeof deletedId === 'string' && deletedId) {
            clearHaltedRun(deletedId);
            clearLiveRunCheckpoint(deletedId);
            clearPendingUnloadResult(deletedId);
          }
        }
        if (spec.name === 'wod_note_delete') {
          notifyScheduleChanged();
        }
        await waitForUiCommit();
        recordWebMcpToolInvocation({
          toolName: spec.name,
          timestamp: Date.now(),
          durationMs: Math.round(performance.now() - started),
          ok: true,
          argsPreview: JSON.stringify(args ?? {}).slice(0, 120),
        });
        return output;
      } catch (err) {
        recordWebMcpToolInvocation({
          toolName: spec.name,
          timestamp: Date.now(),
          durationMs: Math.round(performance.now() - started),
          ok: false,
          argsPreview: JSON.stringify(args ?? {}).slice(0, 120),
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    },
  });

  return null;
};

/**
 * PlaygroundAgentProvider — mounts the W3C / MCP-B WebMCP bridge inside the
 * Playground router shell:
 * - Mirrors `document.modelContext` onto `navigator.modelContext` when absent
 * - Registers all 29 portable domain tools against live IndexedDB/ApiStorage
 * - Registers global UI tools (`ui_get_view_context`, `ui_navigate`, `ui_cast_control`)
 * - Dynamically mounts/unmounts `StreamAgentTools`, `EditorAgentTools`, and
 *   `LiveClockAgentTools` strictly when those UI surfaces are mounted.
 */
export const PlaygroundAgentProvider: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const feedReadiness = useFeedReadiness();
  const importPending = useFeedImportPending();
  const surfaceBusy = useSurfaceBusy();
  const activeStream = useActiveStreamBridge();
  const activeExplorer = useActiveExplorerBridge();
  const streamResults = useStreamResults();
  const activeEditor = useActiveEditorBridge();
  const activePeek = useActivePeekBridge();
  const activeResults = useActiveResultsBridge();
  const activeSettings = useActiveSettingsBridge();
  const activeClock = useSyncExternalStore(subscribeClock, getClockSnapshot, () => null);
  const { theme, setTheme } = useTheme();
  const audio = useAudioOptional();
  const { isDebugMode, toggleDebugMode } = useDebugMode();
  const { unit: analyticsUnit, setUnit: setAnalyticsUnit } = useAnalyticsUnitPreference(
    typeof window !== 'undefined' ? window.localStorage : undefined,
  );
  const { navState, dispatch: navDispatch } = useNav();

  useEffect(() => {
    if (typeof navigator !== 'undefined' && typeof document !== 'undefined') {
      const docWithMc = document as Document & { modelContext?: unknown };
      const navDescriptor = Object.getOwnPropertyDescriptor(navigator, 'modelContext');
      const hasOwnNavMc = Boolean(navDescriptor);
      // Avoid touching Navigator.prototype.modelContext directly on mount (Chrome deprecates
      // reading navigator.modelContext in favor of document.modelContext).
      if (docWithMc.modelContext && !('modelContext' in navigator)) {
        try {
          Object.defineProperty(navigator, 'modelContext', {
            configurable: true,
            enumerable: true,
            get: () => docWithMc.modelContext,
          });
        } catch {
          // Ignore non-configurable navigator realms
        }
      }
      // WW-025: normalize executeTool call shapes on document.modelContext (and any
      // explicitly provided own-property navigator.modelContext in test/host realms).
      const docMc = docWithMc.modelContext;
      const navMc = hasOwnNavMc ? (navigator as Navigator & { modelContext?: unknown }).modelContext : undefined;
      installModelContextExecuteToolAdapter(docMc);
      if (navMc && navMc !== docMc) installModelContextExecuteToolAdapter(navMc);

      // WW-112: expose navigator.modelContextTesting bridge delegating to live navigator.modelContext.
      const navTestingHolder = navigator as Navigator & {
        modelContext?: ExecuteToolHost;
        modelContextTesting?: unknown;
      };
      if ((navMc || docMc) && !navTestingHolder.modelContextTesting) {
        try {
          Object.defineProperty(navigator, 'modelContextTesting', {
            configurable: true,
            enumerable: true,
            value: {
              listTools: async () => {
                const mc = navTestingHolder.modelContext;
                if (mc && typeof mc.listTools === 'function') return mc.listTools();
                if (mc && typeof mc.getTools === 'function') return mc.getTools();
                return [];
              },
              executeTool: async (...args: unknown[]) => {
                const mc = navTestingHolder.modelContext;
                if (!mc || typeof mc.executeTool !== 'function') {
                  throw new Error('navigator.modelContext.executeTool is unavailable');
                }
                return mc.executeTool(...args);
              },
              callTool: async (...args: unknown[]) => {
                const mc = navTestingHolder.modelContext;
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
      const unregisterUiSdk = registerTools(uiSdkAgent, { allow: () => true });
      return () => {
        unregisterUiSdk();
      };
    }
  }, []);

  useEffect(() => {
    const c1 = trackMountedWebMcpTool({
      name: 'ui_get_view_context',
      title: 'Get Active UI View Context',
      description: 'Read current browser route, readiness, stream results, editor, settings, and clock.',
      tier: 0,
      scope: 'global-ui',
    });
    const c2 = trackMountedWebMcpTool({
      name: 'ui_navigate',
      title: 'Navigate Playground Route',
      description: 'Navigate the SPA router to any internal WOD Wiki path.',
      tier: 1,
      scope: 'global-ui',
    });
    const c3 = trackMountedWebMcpTool({
      name: 'ui_cast_control',
      title: 'Inspect or Disconnect Cast Session',
      description: 'Inspect or disconnect Chromecast / receiver display session.',
      tier: 1,
      scope: 'global-ui',
    });
    const c4 = trackMountedWebMcpTool({
      name: 'ui_preferences',
      title: 'Get or Set Playground UI Preferences',
      description: 'Read or update theme, audio cues, debug mode, analytics units, and mobile drawers.',
      tier: 1,
      scope: 'global-ui',
    });
    const uiSdkCleanups = agentTools.map((tool) =>
      trackMountedWebMcpTool({
        name: tool.name,
        title: `UI-SDK ${tool.name[0]!.toUpperCase()}${tool.name.slice(1)}`,
        description: tool.description,
        tier: tool.name === 'act' ? 1 : 0,
        scope: 'global-ui',
      }),
    );
    return () => {
      c1();
      c2();
      c3();
      c4();
      for (const cleanup of uiSdkCleanups) cleanup();
    };
  }, []);

  useWebMCP({
    name: 'ui_get_view_context',
    title: 'Get Active UI View Context',
    description:
      'Read the current browser route, hydration/loading state, unbatched stream results, active editor metadata, active settings snapshot (when on `/settings/*`), and live workout clock snapshot.',
    inputSchema: uiGetViewContextSchema,
    annotations: {
      title: 'Get Active UI View Context',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    async execute(args) {
      const started = performance.now();
      const includeSamples = args.includeSampleEntries !== false;
      const matchedStream =
        activeStream && streamResults && streamResults.pathname === location.pathname
          ? streamResults
          : null;
      const out = {
        hydrated: document.body.dataset.appHydrated === 'true',
        status: surfaceBusy || feedReadiness === 'preparing' || importPending ? 'loading' : 'ready',
        feedReadiness,
        importPending,
        route: {
          pathname: location.pathname,
          search: location.search,
          hash: location.hash,
          href: window.location.href,
        },
        stream: activeStream
          ? {
              route: activeStream.route,
              query: activeStream.query,
              ...(activeStream.draftQuery !== undefined ? { draftQuery: activeStream.draftQuery } : {}),
              ...(activeStream.queryError ? { queryError: activeStream.queryError } : {}),
              defaultQuery: activeStream.defaultQuery,
              layout: activeStream.layout,
              availableLayouts: activeStream.availableLayouts,
              groupBy: activeStream.groupBy ?? null,
              loading: activeStream.loading,
              totalUnbatchedCount: matchedStream ? matchedStream.entries.length : null,
              ...(matchedStream?.excludedCatalogCount
                ? { excludedCatalogCount: matchedStream.excludedCatalogCount }
                : {}),
              ...(matchedStream?.excludedPlaygroundCount
                ? { excludedPlaygroundCount: matchedStream.excludedPlaygroundCount }
                : {}),
              ...(includeSamples && matchedStream
                ? {
                    entries: matchedStream.entries.slice(0, 50).map((e) => ({
                      id: e.id,
                      title: e.title,
                      date: e.date ?? null,
                      notebookId: e.notebookId ?? null,
                    })),
                  }
                : {}),
            }
          : null,
        editor: activeEditor
          ? {
              noteId: activeEditor.noteId ?? null,
              readonly: activeEditor.readonly,
              sourceRevision: activeEditor.sourceRevision ?? null,
              workoutBlockIds: activeEditor.getBlocks().map((b) => b.id),
            }
          : null,
        explorer: activeExplorer
          ? {
              draft: activeExplorer.draft,
              submitted: activeExplorer.submitted,
              weeks: activeExplorer.weeks,
              loading: activeExplorer.loading,
              saveReady: activeExplorer.saveReady,
            }
          : null,
        settings: activeSettings ? activeSettings.getSnapshot() : null,
        preferences: {
          theme,
          audioEnabled: audio?.isEnabled ?? false,
          debugMode: isDebugMode,
          analyticsUnit,
          leftDrawerOpen: navState.leftDrawerOpen,
          rightDrawerOpen: navState.rightDrawerOpen,
        },
        clock: activeClock,
      };
      recordWebMcpToolInvocation({
        toolName: 'ui_get_view_context',
        timestamp: Date.now(),
        durationMs: Math.round(performance.now() - started),
        ok: true,
        argsPreview: JSON.stringify(args).slice(0, 120),
      });
      return out;
    },
  });

  useWebMCP({
    name: 'ui_navigate',
    title: 'Navigate Playground Route',
    description:
      'Navigate the React Router SPA to any WOD Wiki route (`/journal`, `/day/:date`, `/note/:id`, `/notebooks`, `/dashboards`, `/run/:id?note=:noteId`) and wait for UI commit.',
    inputSchema: uiNavigateSchema,
    annotations: {
      title: 'Navigate Route',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    async execute(args) {
      const started = performance.now();
      const normalized = args.path.startsWith('/') ? args.path : `/${args.path}`;
      void navigate(normalized, { replace: args.replace === true });
      await waitForUiCommit();
      const out = {
        navigatedTo: normalized,
        href: window.location.href,
      };
      recordWebMcpToolInvocation({
        toolName: 'ui_navigate',
        timestamp: Date.now(),
        durationMs: Math.round(performance.now() - started),
        ok: true,
        argsPreview: JSON.stringify(args).slice(0, 120),
      });
      return out;
    },
  });

  useWebMCP({
    name: 'ui_cast_control',
    title: 'Inspect or Disconnect Cast Session',
    description:
      'Check active Chromecast / receiver display session state or cleanly disconnect an active Cast session.',
    inputSchema: uiCastControlSchema,
    annotations: {
      title: 'Cast Session Control',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    async execute(args) {
      const started = performance.now();
      const backend = getCastBackend();
      const activeHandle = sharedCastSessionManager.getActiveHandle();
      if (args.action === 'disconnect' && activeHandle) {
        sharedCastSessionManager.dispose(true);
        setActiveCastTransport(null);
        await waitForUiCommit();
      }
      const out = {
        action: args.action,
        backendState: backend.state,
        connected: Boolean(sharedCastSessionManager.getActiveHandle()),
      };
      recordWebMcpToolInvocation({
        toolName: 'ui_cast_control',
        timestamp: Date.now(),
        durationMs: Math.round(performance.now() - started),
        ok: true,
        argsPreview: JSON.stringify(args).slice(0, 120),
      });
      return out;
    },
  });

  useWebMCP({
    name: 'ui_preferences',
    title: 'Get or Set Playground UI Preferences',
    description:
      'Read or update global Playground UI preferences (`theme`, `audioEnabled`, `debugMode`, `analyticsUnit`, and mobile navigation drawers).',
    inputSchema: uiPreferencesSchema,
    annotations: {
      title: 'Playground UI Preferences',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    async execute(args) {
      const started = performance.now();
      let nextTheme = theme;
      let nextAudio = audio?.isEnabled ?? false;
      let nextDebug = isDebugMode;
      let nextUnit = analyticsUnit;
      let nextLeftDrawer = navState.leftDrawerOpen;
      let nextRightDrawer = navState.rightDrawerOpen;

      if (args.action === 'set') {
        if (args.theme !== undefined && args.theme !== theme) {
          setTheme(args.theme);
          nextTheme = args.theme;
        }
        if (args.audioEnabled !== undefined && audio && args.audioEnabled !== audio.isEnabled) {
          audio.toggleAudio();
          nextAudio = args.audioEnabled;
        }
        if (args.debugMode !== undefined && args.debugMode !== isDebugMode) {
          toggleDebugMode();
          nextDebug = args.debugMode;
        }
        if (args.analyticsUnit !== undefined && args.analyticsUnit !== analyticsUnit) {
          setAnalyticsUnit(args.analyticsUnit);
          nextUnit = args.analyticsUnit;
        }
        if (args.leftDrawerOpen !== undefined) {
          navDispatch({ type: 'SET_LEFT_DRAWER', open: args.leftDrawerOpen });
          nextLeftDrawer = args.leftDrawerOpen;
        }
        if (args.rightDrawerOpen !== undefined) {
          navDispatch({ type: 'SET_RIGHT_DRAWER', open: args.rightDrawerOpen });
          nextRightDrawer = args.rightDrawerOpen;
        }
        await waitForUiCommit();
      }

      const out = {
        theme: nextTheme,
        audioEnabled: nextAudio,
        debugMode: nextDebug,
        analyticsUnit: nextUnit,
        leftDrawerOpen: nextLeftDrawer,
        rightDrawerOpen: nextRightDrawer,
      };
      recordWebMcpToolInvocation({
        toolName: 'ui_preferences',
        timestamp: Date.now(),
        durationMs: Math.round(performance.now() - started),
        ok: true,
        argsPreview: JSON.stringify(args).slice(0, 120),
      });
      return out;
    },
  });

  return (
    <>
      {DOMAIN_AGENT_TOOLS.map((spec) => (
        <DomainWebMcpToolRegistration key={spec.name} spec={spec} />
      ))}
      {activeStream && <StreamAgentTools stream={activeStream} />}
      {activeExplorer && <ExplorerAgentTools explorer={activeExplorer} />}
      {activeEditor && <EditorAgentTools editor={activeEditor} />}
      {(activePeek || activeEditor) && <PeekAgentTools />}
      {activeResults && <ResultsAgentTools results={activeResults} />}
      {Boolean(activeClock) && <LiveClockAgentTools />}
    </>
  );
};
