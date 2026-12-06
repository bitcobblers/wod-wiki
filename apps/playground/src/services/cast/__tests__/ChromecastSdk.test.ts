import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

import { ChromecastSdk, ChromecastSdkClass } from '../ChromecastSdk';

function fireSdkCallback(available: boolean): void {
    window.__onGCastApiAvailable?.(available, available ? undefined : new Error('no cast'));
}

function installFrameworkMock(options: {
    setOptions?: (opts: { receiverApplicationId: string; autoJoinPolicy: string; resumeSavedSession: boolean }) => void;
    requestSession?: () => Promise<unknown>;
} = {}) {
    const setOptionsSpy = options.setOptions ?? vi.fn();
    const requestSessionSpy = options.requestSession ?? vi.fn(async () => undefined);
    window.cast = {
        framework: {
            CastContextEventType: { SESSION_STATE_CHANGED: 'sessionstatechanged' },
            SessionState: {
                SESSION_STARTED: 'SESSION_STARTED',
                SESSION_RESUMED: 'SESSION_RESUMED',
                SESSION_ENDED: 'SESSION_ENDED',
                NO_SESSION: 'NO_SESSION',
            },
            CastContext: {
                getInstance: () => ({
                    setOptions: setOptionsSpy,
                    addEventListener: () => {},
                    getCurrentSession: () => null,
                    requestSession: requestSessionSpy,
                }),
            },
        },
    };
    return { setOptionsSpy, requestSessionSpy };
}

function clearCastGlobals() {
    delete window.cast;
    delete window.chrome;
    delete window.__onGCastApiAvailable;
    delete window.__wodCastApiAvailableResult;
    delete window.__wodCastApiAvailableListener;
    delete window.__wodCastScriptError;
    document
        .querySelectorAll('script[src*="cast_sender.js"]')
        .forEach((node) => node.remove());
}

describe('ChromecastSdk.load retry semantics', () => {
    beforeEach(() => {
        clearCastGlobals();
    });

    afterEach(() => {
        clearCastGlobals();
    });

    it('a failed load does not poison later load() calls', async () => {
        // First attempt: SDK reports itself unavailable.
        const first = ChromecastSdk.load('TESTAPP01');
        fireSdkCallback(false);
        await expect(first).rejects.toThrow();

        // Second attempt must create a fresh promise (pending until the SDK
        // callback fires), not hand back the already-rejected memo. Flush a
        // few microtask ticks so an immediate rejection would have landed.
        const retry = ChromecastSdk.load('TESTAPP01');
        let settled: 'resolved' | 'rejected' | undefined;
        void retry.then(
            () => {
                settled = 'resolved';
            },
            () => {
                settled = 'rejected';
            },
        );
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        expect(settled).toBeUndefined();

        // Success path needs the framework stubs _initFramework touches.
        installFrameworkMock();
        window.chrome = { cast: { AutoJoinPolicy: { ORIGIN_SCOPED: 'origin_scoped' } } };

        fireSdkCallback(true);
        await expect(retry).resolves.toBeUndefined();
        expect(settled).toBe('resolved');
    });
});

describe('ChromecastSdk hardening', () => {
    beforeEach(() => {
        clearCastGlobals();
    });

    afterEach(() => {
        clearCastGlobals();
    });

    it('guards missing window.chrome.cast.AutoJoinPolicy with origin_scoped fallback', async () => {
        const sdk = new ChromecastSdkClass();
        const { setOptionsSpy } = installFrameworkMock();
        // Deliberately leave window.chrome undefined (e.g. Android Chrome before chrome.cast initializes)

        await sdk.load('APP_GUARD_1');

        expect(setOptionsSpy).toHaveBeenCalledWith({
            receiverApplicationId: 'APP_GUARD_1',
            autoJoinPolicy: 'origin_scoped',
            resumeSavedSession: true,
        });
        expect(sdk.getState()).toBe('ready');
    });

    it('initialises immediately when window.cast.framework is already present before load()', async () => {
        const sdk = new ChromecastSdkClass();
        const { setOptionsSpy } = installFrameworkMock();

        const loadPromise = sdk.load('APP_PRELOADED');
        // Synchronously transitions to ready without entering loading or waiting on __onGCastApiAvailable
        expect(sdk.getState()).toBe('ready');
        await expect(loadPromise).resolves.toBeUndefined();
        expect(setOptionsSpy).toHaveBeenCalledTimes(1);
    });

    it('consumes early __wodCastApiAvailableResult(false) from index.html without hanging', async () => {
        const sdk = new ChromecastSdkClass();
        window.__wodCastApiAvailableResult = { isAvailable: false, error: 'unsupported' };

        await expect(sdk.load('APP_EARLY_FALSE')).rejects.toThrow('Cast SDK unavailable');
        expect(sdk.getState()).toBe('unavailable');
        expect(window.__wodCastApiAvailableResult).toBeUndefined();
    });

    it('invokes ctx.requestSession() synchronously with zero extra microtask overhead when ready', async () => {
        const sdk = new ChromecastSdkClass();
        const callOrder: string[] = [];
        installFrameworkMock({
            requestSession: () => {
                callOrder.push('ctx.requestSession');
                return Promise.resolve(undefined);
            },
        });

        await sdk.load('APP_SYNC_REQ');
        expect(sdk.getState()).toBe('ready');

        const promise = sdk.requestSession();
        callOrder.push('after-requestSession-call');

        // ctx.requestSession MUST have been invoked synchronously before returning
        expect(callOrder).toEqual(['ctx.requestSession', 'after-requestSession-call']);
        await promise;
    });
});
