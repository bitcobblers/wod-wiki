import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { IndexedDBStorage } from '@bitcobblers/wod-wiki-storage/idb';
import { buildQueryServiceStoresFromStorage } from '@bitcobblers/wod-wiki-engine';
import { QueryService } from '@bitcobblers/wod-wiki-wql';
import type { QueryExecutor } from '@bitcobblers/wod-wiki-ui';
import { WidgetComposerDialog } from './WidgetComposerDialog';

if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(Date.now()), 0)) as unknown as typeof requestAnimationFrame;
  globalThis.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as unknown as typeof cancelAnimationFrame;
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

afterEach(() => {
  cleanup();
});

describe('WidgetComposerDialog — empty date window guard (WW-274)', () => {
  it('renders live preview cleanly for "last 0w" against real IndexedDB QueryService without leaking IDBKeyRange DataError', async () => {
    const dbName = `ww-274-widget-preview-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const storage = new IndexedDBStorage({ dbName });
    const qs = new QueryService(buildQueryServiceStoresFromStorage(storage));

    let executedQueries = 0;
    const executor: QueryExecutor = {
      runQuery: async (raw, opts) => {
        executedQueries += 1;
        return qs.runQuery(raw, opts);
      },
      runFind: async (parsed, opts) => {
        executedQueries += 1;
        return qs.runFind(parsed, opts);
      },
      runRows: async (parsed, opts) => {
        executedQueries += 1;
        return qs.runRows(parsed, opts);
      },
      run: async (parsed, opts) => {
        executedQueries += 1;
        return qs.run(parsed, opts);
      },
      runPipeline: async (raw, opts) => {
        executedQueries += 1;
        return qs.runPipeline(raw, opts);
      },
      runPipelineFromFind: async (sourceFind, pipeTail, opts) => {
        executedQueries += 1;
        return qs.runPipelineFromFind(sourceFind, pipeTail, opts);
      },
    };

    try {
      render(
        <MemoryRouter>
          <WidgetComposerDialog
            open
            onClose={() => {}}
            mode="add"
            initialWql="count:session{} last 0w"
            initial={{ title: 'Zero Window Test', type: 'kpi' }}
            executor={executor}
          />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(executedQueries).toBeGreaterThan(0);
      });

      // Wait briefly for preview state to settle after query resolution
      await new Promise((resolve) => setTimeout(resolve, 100));

      const bodyText = document.body.textContent ?? '';
      expect(bodyText).not.toMatch(/IDBKeyRange/i);
      expect(bodyText).not.toMatch(/DataError/i);
      expect(bodyText).not.toMatch(/Failed to execute 'bound'/i);
      expect(screen.queryByText(/Failed to execute/i)).toBeNull();
    } finally {
      await storage.close();
    }
  });
});
