import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface AsyncActionAriaProps {
  disabled: boolean;
  'aria-busy': boolean;
}

export interface UseAsyncActionResult {
  run: <T>(fn: () => Promise<T> | T) => Promise<T | undefined>;
  pending: boolean;
  isInFlight: () => boolean;
  ariaProps: AsyncActionAriaProps;
}

export interface UseKeyedAsyncActionOptions {
  /** Block any new key while another key is in flight (single-slot keyed mutex). */
  exclusive?: boolean;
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
export function useAsyncAction(): UseAsyncActionResult {
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(async <T>(fn: () => Promise<T> | T): Promise<T | undefined> => {
    if (inFlightRef.current) return undefined;
    inFlightRef.current = true;
    if (mountedRef.current) setPending(true);
    try {
      return await fn();
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setPending(false);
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
  options?: UseKeyedAsyncActionOptions,
): UseKeyedAsyncActionResult<TKey> {
  const inFlightRef = useRef<Set<TKey>>(new Set());
  const mountedRef = useRef(true);
  const exclusiveRef = useRef(Boolean(options?.exclusive));
  exclusiveRef.current = Boolean(options?.exclusive);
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
      const busy = pendingKeys.has(key);
      return { disabled: busy, 'aria-busy': busy };
    },
    [pendingKeys],
  );

  return { run, isPending, anyPending, isInFlight, ariaPropsFor };
}
