import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import CastLibraryPrototypePage, {
    CAST_LIBRARY_DATA_MODE_STORAGE_KEY,
    CAST_LIBRARY_PATH_STORAGE_KEY,
    getStoredCastLibraryDataMode,
    getStoredCastLibraryPath,
    setStoredCastLibraryDataMode,
    setStoredCastLibraryPath,
} from './CastLibraryPrototypePage';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';

vi.mock('@/hooks/useLibraryList', () => ({
    useSubscribedCastLibrary: () => ({ entries: [], getNotesForNotebook: () => [] }),
}));

const LIVE_BADGE = 'Live local library';
const SYNTHETIC_BADGE = 'Synthetic prototype data (340 notes)';

describe('CastLibraryPrototypePage data mode persistence (WW-375)', () => {
    let hosts: PlaygroundRenderResult[] = [];

    const mountAt = async (route: string) => {
        const host = await renderWithPlaygroundHost(<CastLibraryPrototypePage />, {
            route,
            routePath: '/proto/cast-library',
        });
        hosts.push(host);
        return host;
    };

    beforeEach(() => {
        window.localStorage.clear();
    });

    afterEach(async () => {
        cleanup();
        for (const host of hosts.splice(0)) {
            await host.cleanup();
        }
        window.localStorage.clear();
    });

    it('localStorage accessors default safely and round-trip data mode and path', () => {
        expect(getStoredCastLibraryDataMode()).toBe('synthetic');
        setStoredCastLibraryDataMode('live');
        expect(window.localStorage.getItem(CAST_LIBRARY_DATA_MODE_STORAGE_KEY)).toBe('live');
        expect(getStoredCastLibraryDataMode()).toBe('live');

        window.localStorage.setItem(CAST_LIBRARY_DATA_MODE_STORAGE_KEY, 'bogus');
        expect(getStoredCastLibraryDataMode()).toBe('synthetic');

        expect(getStoredCastLibraryPath()).toBe('/');
        setStoredCastLibraryPath('/notebook/girls');
        expect(window.localStorage.getItem(CAST_LIBRARY_PATH_STORAGE_KEY)).toBe('/notebook/girls');
        expect(getStoredCastLibraryPath()).toBe('/notebook/girls');
        window.localStorage.setItem(CAST_LIBRARY_PATH_STORAGE_KEY, 'not-a-path');
        expect(getStoredCastLibraryPath()).toBe('/');
    });

    it('renders the Live local library badge from ?data=live even when localStorage says synthetic', async () => {
        setStoredCastLibraryDataMode('synthetic');
        await mountAt('/proto/cast-library?data=live');
        expect(screen.getByText(LIVE_BADGE)).toBeTruthy();
        expect(screen.queryByText(SYNTHETIC_BADGE)).toBeNull();
    });

    it('writes URL + localStorage on toggle and restores live mode on a fresh mount without query', async () => {
        const first = await mountAt('/proto/cast-library');
        expect(screen.getByText(SYNTHETIC_BADGE)).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Use Live Local' }));
        expect(screen.getByText(LIVE_BADGE)).toBeTruthy();
        expect(window.localStorage.getItem(CAST_LIBRARY_DATA_MODE_STORAGE_KEY)).toBe('live');
        expect(first.getLocation().search).toContain('data=live');

        await first.cleanup();
        hosts = hosts.filter((h) => h !== first);
        cleanup();

        await mountAt('/proto/cast-library');
        expect(screen.getByText(LIVE_BADGE)).toBeTruthy();
    });

    it('presets change only the notebook path and never force synthetic mode', async () => {
        await mountAt('/proto/cast-library?data=live');
        expect(screen.getByText(LIVE_BADGE)).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Connect from Girls (A–Z)' }));
        expect(screen.getByText(LIVE_BADGE)).toBeTruthy();
        expect(screen.getAllByText('/notebook/girls').length).toBeGreaterThan(0);
        expect(getStoredCastLibraryPath()).toBe('/notebook/girls');
    });
});
