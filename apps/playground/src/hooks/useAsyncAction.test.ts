import { StrictMode, createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useAsyncAction, useKeyedAsyncAction } from './useAsyncAction';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function StrictWrapper({ children }: { children: ReactNode }) {
  return createElement(StrictMode, null, children);
}

describe('useAsyncAction', () => {
  it('acquires lock synchronously before invoking fn and blocks re-entrant and same-tick duplicate calls', async () => {
    const deferred = Promise.withResolvers<string>();
    const { result } = renderHook(() => useAsyncAction());

    expect(result.current.pending).toBe(false);
    expect(result.current.isInFlight()).toBe(false);
    expect(result.current.ariaProps).toEqual({ disabled: false, 'aria-busy': false });

    let reentrantResult: string | undefined = 'sentinel';
    let inFlightDuringCall = false;
    const work = vi.fn(() => {
      inFlightDuringCall = result.current.isInFlight();
      // Synchronous re-entrant call while inside fn must be blocked immediately
      void result.current.run(() => 'reentrant').then((val) => {
        reentrantResult = val;
      });
      return deferred.promise;
    });

    let firstPromise!: Promise<string | undefined>;
    let secondPromise!: Promise<string | undefined>;
    await act(async () => {
      firstPromise = result.current.run(work);
      secondPromise = result.current.run(work);
    });

    expect(work).toHaveBeenCalledTimes(1);
    expect(inFlightDuringCall).toBe(true);
    expect(await secondPromise).toBeUndefined();
    expect(reentrantResult).toBeUndefined();
    expect(result.current.pending).toBe(true);
    expect(result.current.isInFlight()).toBe(true);
    expect(result.current.ariaProps).toEqual({ disabled: true, 'aria-busy': true });

    let resolved: string | undefined;
    await act(async () => {
      deferred.resolve('ok');
      resolved = await firstPromise;
    });

    expect(resolved).toBe('ok');
    expect(result.current.pending).toBe(false);
    expect(result.current.isInFlight()).toBe(false);
    expect(result.current.ariaProps).toEqual({ disabled: false, 'aria-busy': false });
  });

  it('rethrows errors, releases lock, resets pending state, and allows retry', async () => {
    const { result } = renderHook(() => useAsyncAction());
    const boom = new Error('boom');

    let caught: unknown;
    await act(async () => {
      try {
        await result.current.run(async () => {
          throw boom;
        });
      } catch (err) {
        caught = err;
      }
    });

    expect(caught).toBe(boom);
    expect(result.current.pending).toBe(false);
    expect(result.current.isInFlight()).toBe(false);

    let retryResult: string | undefined;
    await act(async () => {
      retryResult = await result.current.run(async () => 'recovered');
    });

    expect(retryResult).toBe('recovered');
    expect(result.current.pending).toBe(false);
  });

  it('skips setState after unmount while still releasing lock cleanly', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const deferred = Promise.withResolvers<void>();
    const { result, unmount } = renderHook(() => useAsyncAction());

    let runPromise!: Promise<void | undefined>;
    await act(async () => {
      runPromise = result.current.run(() => deferred.promise);
    });

    expect(result.current.pending).toBe(true);
    unmount();

    await act(async () => {
      deferred.resolve();
      await runPromise;
    });

    expect(result.current.isInFlight()).toBe(false);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('preserves mounted state across React StrictMode mount-teardown-remount cycles', async () => {
    const deferred = Promise.withResolvers<string>();
    const { result } = renderHook(() => useAsyncAction(), { wrapper: StrictWrapper });

    let runPromise!: Promise<string | undefined>;
    await act(async () => {
      runPromise = result.current.run(() => deferred.promise);
    });

    expect(result.current.pending).toBe(true);
    expect(result.current.ariaProps).toEqual({ disabled: true, 'aria-busy': true });

    await act(async () => {
      deferred.resolve('strict-ok');
      await runPromise;
    });

    expect(result.current.pending).toBe(false);
    expect(result.current.ariaProps).toEqual({ disabled: false, 'aria-busy': false });
  });
});

describe('useKeyedAsyncAction', () => {
  it('runs independent keys concurrently while blocking duplicate key synchronously', async () => {
    const deferredA = Promise.withResolvers<string>();
    const deferredB = Promise.withResolvers<string>();
    const { result } = renderHook(() => useKeyedAsyncAction<string>());

    const workA = vi.fn(() => deferredA.promise);
    const workB = vi.fn(() => deferredB.promise);

    let pA1!: Promise<string | undefined>;
    let pA2!: Promise<string | undefined>;
    let pB!: Promise<string | undefined>;
    await act(async () => {
      pA1 = result.current.run('a', workA);
      pA2 = result.current.run('a', workA);
      pB = result.current.run('b', workB);
    });

    expect(workA).toHaveBeenCalledTimes(1);
    expect(workB).toHaveBeenCalledTimes(1);
    expect(await pA2).toBeUndefined();
    expect(result.current.isPending('a')).toBe(true);
    expect(result.current.isPending('b')).toBe(true);
    expect(result.current.isPending('c')).toBe(false);
    expect(result.current.anyPending).toBe(true);
    expect(result.current.isInFlight('a')).toBe(true);
    expect(result.current.isInFlight()).toBe(true);
    expect(result.current.ariaPropsFor('a')).toEqual({ disabled: true, 'aria-busy': true });
    expect(result.current.ariaPropsFor('c')).toEqual({ disabled: false, 'aria-busy': false });

    await act(async () => {
      deferredA.resolve('A');
      await pA1;
    });

    expect(result.current.isPending('a')).toBe(false);
    expect(result.current.isPending('b')).toBe(true);
    expect(result.current.anyPending).toBe(true);

    await act(async () => {
      deferredB.resolve('B');
      await pB;
    });

    expect(result.current.isPending('b')).toBe(false);
    expect(result.current.anyPending).toBe(false);
    expect(result.current.isInFlight()).toBe(false);
  });

  it('blocks distinct keys synchronously when exclusive: true', async () => {
    const deferredA = Promise.withResolvers<void>();
    const { result } = renderHook(() => useKeyedAsyncAction<string>({ exclusive: true }));

    const workA = vi.fn(() => deferredA.promise);
    const workB = vi.fn(async () => 'B');

    let pA!: Promise<void | undefined>;
    let pB!: Promise<string | undefined>;
    await act(async () => {
      pA = result.current.run('feed-a', workA);
      pB = result.current.run('feed-b', workB);
    });

    expect(workA).toHaveBeenCalledTimes(1);
    expect(workB).not.toHaveBeenCalled();
    expect(await pB).toBeUndefined();
    expect(result.current.isPending('feed-a')).toBe(true);
    expect(result.current.isPending('feed-b')).toBe(false);
    expect(result.current.anyPending).toBe(true);

    await act(async () => {
      deferredA.resolve();
      await pA;
    });

    expect(result.current.anyPending).toBe(false);

    let afterB: string | undefined;
    await act(async () => {
      afterB = await result.current.run('feed-b', workB);
    });

    expect(workB).toHaveBeenCalledTimes(1);
    expect(afterB).toBe('B');
  });

  it('releases key on error and skips setState after unmount under StrictMode', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result, unmount } = renderHook(() => useKeyedAsyncAction<string>(), {
      wrapper: StrictWrapper,
    });

    let caught: unknown;
    await act(async () => {
      try {
        await result.current.run('k1', async () => {
          throw new Error('fail');
        });
      } catch (err) {
        caught = err;
      }
    });

    expect(caught).toBeInstanceOf(Error);
    expect(result.current.isPending('k1')).toBe(false);
    expect(result.current.anyPending).toBe(false);

    const deferred = Promise.withResolvers<void>();
    let pendingPromise!: Promise<void | undefined>;
    await act(async () => {
      pendingPromise = result.current.run('k2', () => deferred.promise);
    });
    expect(result.current.isPending('k2')).toBe(true);

    unmount();
    await act(async () => {
      deferred.resolve();
      await pendingPromise;
    });

    expect(result.current.isInFlight('k2')).toBe(false);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('WW-145: ariaPropsFor respects exclusive: true and allKey with explicit booleans', async () => {
    const deferredA = Promise.withResolvers<void>();
    const deferredAll = Promise.withResolvers<void>();
    const { result } = renderHook(() =>
      useKeyedAsyncAction<string>({ exclusive: true, allKey: 'all' }),
    );

    expect(result.current.ariaPropsFor('feed-a')).toEqual({ disabled: false, 'aria-busy': false });
    expect(result.current.ariaPropsFor('feed-b')).toEqual({ disabled: false, 'aria-busy': false });

    let pA!: Promise<void | undefined>;
    await act(async () => {
      pA = result.current.run('feed-a', () => deferredA.promise);
    });

    expect(result.current.ariaPropsFor('feed-a')).toEqual({ disabled: true, 'aria-busy': true });
    expect(result.current.ariaPropsFor('feed-b')).toEqual({ disabled: true, 'aria-busy': false });
    expect(result.current.ariaPropsFor('all')).toEqual({ disabled: true, 'aria-busy': false });

    await act(async () => {
      deferredA.resolve();
      await pA;
    });

    expect(result.current.ariaPropsFor('feed-a')).toEqual({ disabled: false, 'aria-busy': false });
    expect(result.current.ariaPropsFor('feed-b')).toEqual({ disabled: false, 'aria-busy': false });

    let pAll!: Promise<void | undefined>;
    await act(async () => {
      pAll = result.current.run('all', () => deferredAll.promise);
    });

    expect(result.current.ariaPropsFor('all')).toEqual({ disabled: true, 'aria-busy': true });
    expect(result.current.ariaPropsFor('feed-a')).toEqual({ disabled: true, 'aria-busy': true });
    expect(result.current.ariaPropsFor('feed-b')).toEqual({ disabled: true, 'aria-busy': true });

    await act(async () => {
      deferredAll.resolve();
      await pAll;
    });

    expect(result.current.ariaPropsFor('feed-a')).toEqual({ disabled: false, 'aria-busy': false });
  });
});

describe('WW-132: useAsyncAction minPendingMs lock window', () => {
  it('holds pending and blocks rapid second call after an immediate rejection until minPendingMs elapses', async () => {
    vi.useFakeTimers();
    try {
      const { result, unmount } = renderHook(() =>
        useAsyncAction({ minPendingMs: 120, now: () => Date.now() }),
      );
      const fastFail = vi.fn(async () => {
        throw new Error('No public notebooks found to publish');
      });

      let caught: unknown;
      await act(async () => {
        try {
          await result.current.run(fastFail);
        } catch (err) {
          caught = err;
        }
      });

      expect(caught).toBeInstanceOf(Error);
      expect(result.current.pending).toBe(true);
      expect(result.current.isInFlight()).toBe(true);
      expect(result.current.ariaProps).toEqual({ disabled: true, 'aria-busy': true });

      // Rapid second call during minPendingMs window is blocked
      let blockedResult: string | undefined = 'sentinel';
      await act(async () => {
        blockedResult = await result.current.run(async () => 'should-not-run');
      });
      expect(blockedResult).toBeUndefined();
      expect(fastFail).toHaveBeenCalledTimes(1);

      await act(async () => {
        vi.advanceTimersByTime(119);
      });
      expect(result.current.pending).toBe(true);

      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(result.current.pending).toBe(false);
      expect(result.current.isInFlight()).toBe(false);
      expect(result.current.ariaProps).toEqual({ disabled: false, 'aria-busy': false });

      // Retry after window succeeds and unmount clears pending timer cleanly
      let retryVal: string | undefined;
      await act(async () => {
        retryVal = await result.current.run(async () => 'ok');
      });
      expect(retryVal).toBe('ok');
      expect(result.current.pending).toBe(true);
      unmount();
      expect(result.current.isInFlight()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
