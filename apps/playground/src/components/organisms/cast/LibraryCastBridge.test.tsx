/**
 * LibraryCastBridge.test.tsx — the cast-and-walk-away round trip, headless.
 *
 * Sender side: the bridge pushes the library list when a session connects and
 * routes the browser when the receiver picks an entry. Hostile payloads
 * (absolute URLs) must be dropped at the bridge, never handed to the router.
 */

import { describe, expect, it, spyOn } from 'bun:test';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { LibraryCastBridge } from './LibraryCastBridge';
import { ThemeProvider, useTheme } from '@/contexts/ThemeProvider';
import { toLibraryEntries } from '@/hooks/useLibraryList';
import { storageService } from '@/hooks/useBrowserServices';
import { FakeRpcTransport } from '@/testing/transport/FakeRpcTransport';
import { CastTransportProvider } from '@/contexts/CastTransportContext';
import { sharedCastSessionManager } from '@/hooks/useCastSignaling';
import type { RpcMessage } from '@/services/cast/rpc/RpcMessages';

function openNotebookEvent(data: unknown): RpcMessage {
    // Wire data is untrusted — cast through unknown exactly as the
    // transport does before the bridge validates it.
    return { type: 'rpc-event', name: 'open-notebook', timestamp: Date.now(), data } as unknown as RpcMessage;
}

function libraryBrowseEvent(data: unknown): RpcMessage {
    return { type: 'rpc-event', name: 'library-browse', timestamp: Date.now(), data } as unknown as RpcMessage;
}

async function connectedBridge(initialPath = '/home'): Promise<FakeRpcTransport> {
    const transport = new FakeRpcTransport();
    // Production mounts the bridge only after CastButtonRpc has a connected
    // session (the transport enters context post-connect) — mirror that.
    await transport.connect();
    render(
        <MemoryRouter initialEntries={[initialPath]}>
            <Routes>
                <Route path="/collections/girls" element={<div>girls-page</div>} />
                <Route path="/notebooks" element={<><LibraryCastBridge /><div>notebooks-page</div></>} />
                <Route path="/notebook/crossfit-girls" element={<><LibraryCastBridge /><div>notebook-girls-page</div></>} />
                <Route path="/notebook/crossfit-girls/fran" element={<><LibraryCastBridge /><div>note-fran-page</div></>} />
                <Route path="*" element={
                    <CastTransportProvider transport={transport}>
                        <LibraryCastBridge />
                        <div>still-home</div>
                    </CastTransportProvider>
                } />
            </Routes>
        </MemoryRouter>,
    );
    await waitFor(() => expect(transport.filter('rpc-library-state').length).toBeGreaterThan(0));
    return transport;
}

describe('LibraryCastBridge', () => {
    it('pushes the library list when the session connects', async () => {
        const transport = await connectedBridge();
        const push = transport.filter('rpc-library-state')[0];
        expect(Array.isArray(push.entries)).toBe(true);
    });

    it('navigates the browser on a valid open-notebook event', async () => {
        const transport = await connectedBridge();
        act(() => transport.receive(openNotebookEvent({ href: '/collections/girls' })));
        await waitFor(() => expect(screen.getByText('girls-page')).toBeTruthy());
    });

    it('drops an absolute-URL payload without navigating', async () => {
        const transport = await connectedBridge();
        act(() => {
            transport.receive(openNotebookEvent({ href: 'https://evil.example' }));
            transport.receive(openNotebookEvent({ href: '//evil.example' }));
        });
        expect(screen.getByText('still-home')).toBeTruthy();
    });

    it('re-pushes library state when sharedCastSessionManager requests resync', async () => {
        const transport = await connectedBridge();
        const before = transport.filter('rpc-library-state').length;
        expect(before).toBeGreaterThan(0);

        act(() => {
            sharedCastSessionManager.requestResync();
        });

        await waitFor(() =>
            expect(transport.filter('rpc-library-state').length).toBe(before + 1),
        );
    });

    it('pushes drilled-in notebook state when connected on a notebook route and responds to set-query, open-note, and back', async () => {
        const transport = new FakeRpcTransport();
        await transport.connect();
        render(
            <MemoryRouter initialEntries={['/notebook/crossfit-girls']}>
                <CastTransportProvider transport={transport}>
                    <Routes>
                        <Route path="/notebooks" element={<><LibraryCastBridge /><div>notebooks-page</div></>} />
                        <Route path="/notebook/crossfit-girls" element={<><LibraryCastBridge /><div>notebook-girls-page</div></>} />
                        <Route path="/notebook/crossfit-girls/fran" element={<><LibraryCastBridge /><div>note-fran-page</div></>} />
                    </Routes>
                </CastTransportProvider>
            </MemoryRouter>,
        );

        await waitFor(() => {
            const pushes = transport.filter('rpc-library-state');
            expect(pushes.some((p) => p.view === 'notebook' && p.activeNotebook?.notebookId === 'crossfit-girls')).toBe(true);
        });

        // set-query stays on the notebook route and updates activeNotebook sort/filter
        act(() => {
            transport.receive(libraryBrowseEvent({
                action: 'set-query',
                notebookId: 'crossfit-girls',
                sort: 'title-asc',
                filter: { runnableOnly: true },
                offset: 0,
            }));
        });
        await waitFor(() => {
            const last = transport.filter('rpc-library-state').at(-1);
            expect(last?.activeNotebook?.sort).toBe('title-asc');
            expect(last?.activeNotebook?.filter.runnableOnly).toBe(true);
        });
        expect(screen.getByText('notebook-girls-page')).toBeTruthy();

        // open-note navigates browser to the selected note and preserves parent notebook context
        // so Level 3 Preview's back button displays the notebook title rather than "Library".
        act(() => {
            transport.receive(libraryBrowseEvent({
                action: 'open-note',
                notebookId: 'crossfit-girls',
                href: '/notebook/crossfit-girls/fran',
            }));
        });
        await waitFor(() => expect(screen.getByText('note-fran-page')).toBeTruthy());
        expect(transport.filter('rpc-library-state').at(-1)?.activeNotebook?.notebookId).toBe('crossfit-girls');

        // back returns to the parent notebook and clears preview mode back to idle
        act(() => {
            transport.receive(libraryBrowseEvent({ action: 'back' }));
        });
        await waitFor(() => expect(screen.getByText('notebook-girls-page')).toBeTruthy());
        expect(transport.filter('rpc-workbench-update').some((m) => m.mode === 'idle')).toBe(true);

        // back again returns to /notebooks and clears activeNotebook back to null
        act(() => {
            transport.receive(libraryBrowseEvent({ action: 'back' }));
        });
        await waitFor(() => expect(screen.getByText('notebooks-page')).toBeTruthy());
        await waitFor(() => {
            const last = transport.filter('rpc-library-state').at(-1);
            expect(last?.view).toBe('notebooks');
            expect(last?.activeNotebook).toBeNull();
        });
    });

    it('recovers from a 404/bad route via list-notebooks when mounted at router root and syncs phone theme to TV', async () => {
        const transport = new FakeRpcTransport();
        await transport.connect();
        let switchTheme!: (next: 'light' | 'dark' | 'system') => void;
        const ThemeSwitcher = () => {
            const { setTheme } = useTheme();
            switchTheme = setTheme;
            return null;
        };

        render(
            <ThemeProvider defaultTheme="light" storageKey="test-cast-theme-sync">
                <MemoryRouter initialEntries={['/non-existent-remote-route']}>
                    <CastTransportProvider transport={transport}>
                        <ThemeSwitcher />
                        <LibraryCastBridge />
                        <Routes>
                            <Route path="/notebooks" element={<div>notebooks-home</div>} />
                            <Route path="*" element={<div>not-found-404</div>} />
                        </Routes>
                    </CastTransportProvider>
                </MemoryRouter>
            </ThemeProvider>,
        );

        expect(screen.getByText('not-found-404')).toBeTruthy();

        // Phone theme is pushed to the TV on connect and when changed
        await waitFor(() => {
            const settings = transport.filter('rpc-receiver-settings');
            expect(settings.some((m) => m.theme === 'light')).toBe(true);
        });
        act(() => {
            switchTheme('dark');
        });
        await waitFor(() => {
            const settings = transport.filter('rpc-receiver-settings');
            expect(settings.at(-1)?.theme).toBe('dark');
        });

        // TV "Back to Library" (list-notebooks) escapes the 404 route cleanly
        act(() => {
            transport.receive(libraryBrowseEvent({ action: 'list-notebooks' }));
        });
        await waitFor(() => expect(screen.getByText('notebooks-home')).toBeTruthy());
        expect(transport.filter('rpc-workbench-update').some((m) => m.mode === 'idle')).toBe(true);
        const lastLib = transport.filter('rpc-library-state').at(-1);
        expect(lastLib?.view).toBe('notebooks');
        expect(lastLib?.activeNotebook).toBeNull();
    });
});

describe('toLibraryEntries', () => {
    it('yields well-formed, sender-relative entries from the live catalog', () => {
        const entries = toLibraryEntries(null);
        for (const entry of entries) {
            expect(entry.notebookId.length).toBeGreaterThan(0);
            expect(entry.title.length).toBeGreaterThan(0);
            expect(entry.href.startsWith('/')).toBe(true);
            expect(entry.itemCount).toBeGreaterThan(0);
        }
    });
});

describe('WW-289/WW-282 cold-boot scan gating', () => {
    it('does not scan notes or seed content when no Cast transport is connected', async () => {
        const getAllSpy = spyOn(storageService, 'getAllNotes').mockResolvedValue([]);
        const getSeedSpy = spyOn(storageService, 'getSeedContent').mockResolvedValue([]);
        try {
            render(
                <MemoryRouter initialEntries={['/dashboards']}>
                    <LibraryCastBridge />
                </MemoryRouter>,
            );
            await new Promise((resolve) => setTimeout(resolve, 25));
            expect(getAllSpy).toHaveBeenCalledTimes(0);
            expect(getSeedSpy).toHaveBeenCalledTimes(0);
        } finally {
            getAllSpy.mockRestore();
            getSeedSpy.mockRestore();
        }
    });
});
