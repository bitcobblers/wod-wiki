import { getSurfaceBusy } from '@/agent/surfaceBridges';

/**
 * Wait for React commit + browser layout/paint (double requestAnimationFrame).
 * Falls back cleanly in non-browser / headless timer environments.
 */
export async function waitForUiCommit(): Promise<void> {
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    return;
  }
  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });
}

/**
 * Wait until async stream/explorer execution settles (`getSurfaceBusy() === false`)
 * up to `timeoutMs`, then flush a UI commit frame.
 */
export async function waitForStreamSettle(timeoutMs = 2000, initialDelayMs = 200): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  if (initialDelayMs > 0) {
    // Allow React effect & query debounce to kick off first
    await new Promise<void>((resolve) => setTimeout(resolve, initialDelayMs));
  } else {
    // Store-mutation refetches bypass the 150ms debounce; flush commit so busy state & query start
    await waitForUiCommit();
  }
  while (getSurfaceBusy() && Date.now() < deadline) {
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
  }
  await waitForUiCommit();
}
