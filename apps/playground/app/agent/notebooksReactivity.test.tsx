/**
 * WW-250: An already-open `/notebooks` view must react immediately to agent-side
 * `wod_notebook_save` (`create` and `update`) and `wod_notebook_delete` tool calls
 * before the WebMCP tool promise resolves — with zero manual reload.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TEST_IDS } from '@/lib/testIds';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { QueriableStreamView } from '../views/stream/QueriableStreamView';
import { NOTEBOOKS_STREAM_PROFILE } from '../views/stream/streamProfile';
import { PlaygroundAgentProvider } from './PlaygroundAgentProvider';

interface LiveRegisteredTool {
  name: string;
  title?: string;
  description?: string;
  origin: string;
  window: unknown;
  execute: (args: Record<string, unknown>, options?: unknown) => Promise<unknown>;
}

function createLiveBrowserModelContext() {
  const tools = new Map<string, LiveRegisteredTool>();
  return {
    __isBrowserMcpServer: true,
    async registerTool(tool: {
      name: string;
      title?: string;
      description?: string;
      execute: (args: Record<string, unknown>, options?: unknown) => Promise<unknown>;
    }) {
      const entry: LiveRegisteredTool = {
        ...tool,
        origin: window.location.origin,
        window,
      };
      tools.set(tool.name, entry);
      return {
        unregister() {
          if (tools.get(tool.name) === entry) {
            tools.delete(tool.name);
          }
        },
      };
    },
    getTools: async () => [...tools.values()],
    listTools: () => [...tools.values()],
    executeTool: async (descriptor: LiveRegisteredTool, input?: Record<string, unknown>) => {
      const live = tools.get(descriptor.name);
      if (!live) throw new Error(`Missing tool ${descriptor.name}`);
      const res = await live.execute(input ?? {});
      return JSON.stringify(res);
    },
  };
}

describe('/notebooks live WebMCP reactivity (WW-250)', () => {
  afterEach(() => {
    const docAny = document as unknown as Record<string, unknown>;
    const navAny = navigator as unknown as Record<string, unknown>;
    delete docAny.modelContext;
    delete navAny.modelContext;
    delete navAny.modelContextTesting;
  });

  it('updates open /notebooks DOM immediately on wod_notebook_save create, update, and wod_notebook_delete resolution without reload', async () => {
    const mc = createLiveBrowserModelContext();
    (document as unknown as Record<string, unknown>).modelContext = mc;

    let host: PlaygroundRenderResult | undefined;
    try {
      host = await renderWithPlaygroundHost(
        <>
          <PlaygroundAgentProvider />
          <QueriableStreamView profile={NOTEBOOKS_STREAM_PROFILE} />
        </>,
        { route: '/notebooks' },
      );

      // Wait for initial /notebooks stream mount to settle and tools to register
      await waitFor(() => {
        const viewState = host!.readAgentViewState();
        expect(viewState.status).toBe('ready');
        expect(viewState.stream?.route).toBe('/notebooks');
      });

      const navMc = (navigator as Navigator & {
        modelContext?: {
          getTools: () => Promise<LiveRegisteredTool[]>;
          executeTool: (...args: unknown[]) => Promise<unknown>;
        };
      }).modelContext;
      expect(navMc).toBeDefined();

      await waitFor(async () => {
        const registered = await navMc!.getTools();
        expect(registered.some((t) => t.name === 'wod_notebook_save')).toBe(true);
        expect(registered.some((t) => t.name === 'wod_notebook_delete')).toBe(true);
      });

      const unwrap = <T,>(raw: unknown): T => {
        const obj = raw as { structuredContent?: T; content?: Array<{ text?: string }> } | null;
        if (obj?.structuredContent !== undefined) return obj.structuredContent;
        if (typeof obj?.content?.[0]?.text === 'string') {
          return JSON.parse(obj.content[0].text) as T;
        }
        return raw as T;
      };

      // 1. Create a notebook via navigator.modelContext.executeTool — DOM must reflect it IMMEDIATELY on resolution
      const createRes = unwrap<{ notebookId?: string }>(
        await navMc!.executeTool('wod_notebook_save', {
          action: 'create',
          name: 'Agent Test NB',
          description: 'Created by WebMCP',
        }),
      );
      const createdId = createRes?.notebookId;
      expect(createdId).toBeTruthy();

      // Immediate synchronous check (NO waitFor, NO reload): unique notebook link must already be in stream view
      const streamView = screen.getByTestId(TEST_IDS.STREAM_VIEW);
      expect(within(streamView).getByRole('link', { name: 'Agent Test NB' })).not.toBeNull();
      const stateAfterCreate = host.readAgentViewState();
      expect(stateAfterCreate.status).toBe('ready');
      expect(stateAfterCreate.stream?.loading).toBe(false);
      const viewCtx = unwrap<{ stream?: { entries?: Array<{ title?: string }> } }>(
        await navMc!.executeTool('ui_get_view_context', {}),
      );
      expect(viewCtx.stream?.entries?.some((e) => e.title === 'Agent Test NB')).toBe(true);

      // 2. Update the notebook name via wod_notebook_save { action: 'update' } — immediate DOM update
      await navMc!.executeTool('wod_notebook_save', {
        action: 'update',
        notebookId: createdId,
        name: 'Agent Renamed NB',
      });

      expect(within(streamView).getByRole('link', { name: 'Agent Renamed NB' })).not.toBeNull();
      expect(within(streamView).queryByRole('link', { name: 'Agent Test NB' })).toBeNull();

      // 3. Delete the notebook via wod_notebook_delete with confirmId — immediate removal from DOM
      await navMc!.executeTool('wod_notebook_delete', {
        notebookId: createdId,
        confirmId: createdId,
      });

      expect(within(streamView).queryByRole('link', { name: 'Agent Renamed NB' })).toBeNull();
    } finally {
      await host?.cleanup();
    }
  });
});
