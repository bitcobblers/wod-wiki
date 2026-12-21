import React, { useCallback, useEffect, useState } from 'react';
import {
  isFindQuery,
  parseQuery,
  type FindQueryResult,
  type QueryResult,
} from '@bitcobblers/wod-wiki-engine';
import { useWorkspace } from './context';

export interface UseWorkspaceWqlQueryResult {
  result: QueryResult | FindQueryResult | null;
  kind: 'aggregate' | 'find' | null;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

export function useWorkspaceWqlQuery(wql: string): UseWorkspaceWqlQueryResult {
  const { queryService } = useWorkspace();
  const [result, setResult] = useState<QueryResult | FindQueryResult | null>(null);
  const [kind, setKind] = useState<'aggregate' | 'find' | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<Error | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const parsed = parseQuery(wql);
      if (isFindQuery(parsed)) {
        const res = await queryService.runFind(parsed);
        setKind('find');
        setResult(res);
      } else {
        const res = await queryService.run(parsed);
        setKind('aggregate');
        setResult(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err : new Error(String(err)));
      setResult(null);
      setKind(null);
    } finally {
      setLoading(false);
    }
  }, [queryService, wql]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { result, kind, loading, error, refresh };
}

export interface WorkspaceDashboardShellProps {
  title?: string;
  wql: string;
  renderResult?: (payload: {
    kind: 'aggregate' | 'find';
    result: QueryResult | FindQueryResult;
  }) => React.ReactNode;
}

export function WorkspaceDashboardShell({
  title,
  wql,
  renderResult,
}: WorkspaceDashboardShellProps): React.ReactElement {
  const { resolvePrincipalLabel } = useWorkspace();
  const { result, kind, loading, error } = useWorkspaceWqlQuery(wql);

  return (
    <section className="space-y-3 rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
      {title && <h2 className="text-base font-semibold">{title}</h2>}
      {loading && (
        <div className="text-sm text-zinc-500" role="status">
          Running query…
        </div>
      )}
      {error && (
        <div className="text-sm text-red-600" role="alert">
          {error.message}
        </div>
      )}
      {!loading && !error && result && kind && (
        renderResult ? (
          renderResult({ kind, result })
        ) : kind === 'aggregate' ? (
          <ul className="divide-y divide-zinc-200 dark:divide-zinc-800" role="list">
            {(result as QueryResult).series.map((series) => (
              <li key={series.label} className="flex items-center justify-between py-2 text-sm">
                <span className="font-medium">{resolvePrincipalLabel(series.label)}</span>
                <span className="font-mono tabular-nums">
                  {series.points.reduce((acc, p) => acc + p.value, 0)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-sm text-zinc-600 dark:text-zinc-300">
            {((result as FindQueryResult).notes?.length ?? 0)} note(s),{' '}
            {((result as FindQueryResult).runs?.length ?? 0)} session(s)
          </div>
        )
      )}
    </section>
  );
}
