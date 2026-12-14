import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface AsyncActionAriaProps {
  disabled: boolean;
  'aria-busy': boolean;
}

export interface UseAsyncActionOptions {
  /** Minimum pending lock duration in ms so fast-failing actions remain visibly busy and block synchronous double-clicks. */
  minPendingMs?: number;
  /** Optional clock override for deterministic tests. */
  now?: () => number;
}

export interface UseAsyncActionResult {
  run: <T>(fn: () => Promise<T> | T) => Promise<T | undefined>;
  pending: boolean;
  isInFlight: () => boolean;
  ariaProps: AsyncActionAriaProps;
}

export interface UseKeyedAsyncActionOptions<TKey extends string = string> {
  /** Block any new key while another key is in flight (single-slot keyed mutex). */
  exclusive?: boolean;
  /** Optional global action key (e.g. 'all') that marks every key busy while pending. */
  allKey?: TKey;
}

export interface UseKeyedAsyncActionResult<TKey extends string = string> {
  run: <T>(key: TKey, fn: () => Promise<T> | T) => Promise<T | undefined>;
  isPending: (key: TKey) => boolean;
  anyPending: boolean;
  isInFlight: (key?: TKey) => boolean;
  ariaPropsFor: (key: TKey) => AsyncActionAriaProps;
}

/**
 * Unmount-safe synchronous mutex + reactive pending state for single async UI actions.
 * Acquires the lock synchronously before invoking `fn` to prevent same-tick double-fires
 * and re-entrant invocations.
 */
export function useAsyncAction(options?: UseAsyncActionOptions): UseAsyncActionResult {
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const releaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const minPendingMsRef = useRef(options?.minPendingMs ?? 0);
  minPendingMsRef.current = options?.minPendingMs ?? 0;
  const nowRef = useRef(options?.now ?? Date.now);
  nowRef.current = options?.now ?? Date.now;
  const [pending, setPending] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (releaseTimerRef.current !== null) {
        clearTimeout(releaseTimerRef.current);
        releaseTimerRef.current = null;
        inFlightRef.current = false;
      }
    };
  }, []);

  const run = useCallback(async <T>(fn: () => Promise<T> | T): Promise<T | undefined> => {
    if (inFlightRef.current) return undefined;
    inFlightRef.current = true;
    const startedAt = nowRef.current();
    if (mountedRef.current) setPending(true);
    try {
      return await fn();
    } finally {
      if (!mountedRef.current) {
        inFlightRef.current = false;
      } else {
        const minPendingMs = minPendingMsRef.current;
        const remaining = minPendingMs > 0 ? Math.max(0, minPendingMs - (nowRef.current() - startedAt)) : 0;
        if (remaining > 0) {
          releaseTimerRef.current = setTimeout(() => {
            releaseTimerRef.current = null;
            inFlightRef.current = false;
            if (mountedRef.current) setPending(false);
          }, remaining);
        } else {
          inFlightRef.current = false;
          setPending(false);
        }
      }
    }
  }, []);

  const isInFlight = useCallback(() => inFlightRef.current, []);

  const ariaProps = useMemo<AsyncActionAriaProps>(
    () => ({ disabled: pending, 'aria-busy': pending }),
    [pending],
  );

  return { run, pending, isInFlight, ariaProps };
}

/**
 * Unmount-safe synchronous keyed mutex + reactive per-key pending state.
 * Pass `{ exclusive: true }` to enforce a single-slot cross-key lock while still
 * tracking which key is currently pending.
 */
export function useKeyedAsyncAction<TKey extends string = string>(
  options?: UseKeyedAsyncActionOptions<TKey>,
): UseKeyedAsyncActionResult<TKey> {
  const exclusive = Boolean(options?.exclusive);
  const allKey = options?.allKey;
  const inFlightRef = useRef<Set<TKey>>(new Set());
  const mountedRef = useRef(true);
  const exclusiveRef = useRef(exclusive);
  exclusiveRef.current = exclusive;
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<TKey>>(() => new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(
    async <T>(key: TKey, fn: () => Promise<T> | T): Promise<T | undefined> => {
      if (exclusiveRef.current ? inFlightRef.current.size > 0 : inFlightRef.current.has(key)) {
        return undefined;
      }
      inFlightRef.current.add(key);
      if (mountedRef.current) {
        setPendingKeys(new Set(inFlightRef.current));
      }
      try {
        return await fn();
      } finally {
        inFlightRef.current.delete(key);
        if (mountedRef.current) {
          setPendingKeys(new Set(inFlightRef.current));
        }
      }
    },
    [],
  );

  const isPending = useCallback((key: TKey) => pendingKeys.has(key), [pendingKeys]);

  const anyPending = pendingKeys.size > 0;

  const isInFlight = useCallback(
    (key?: TKey) =>
      key === undefined ? inFlightRef.current.size > 0 : inFlightRef.current.has(key),
    [],
  );

  const ariaPropsFor = useCallback(
    (key: TKey): AsyncActionAriaProps => {
      const busy = pendingKeys.has(key) || (allKey !== undefined && pendingKeys.has(allKey));
      return { disabled: exclusive ? pendingKeys.size > 0 : busy, 'aria-busy': busy };
    },
    [allKey, exclusive, pendingKeys],
  );

  return { run, isPending, anyPending, isInFlight, ariaPropsFor };
}
