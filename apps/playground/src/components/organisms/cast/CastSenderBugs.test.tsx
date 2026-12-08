/**
 * CastSenderBugs.test.tsx — sender-side cast routing and timer-start regression suite.
 *
 * Covers two live hardware-dogfood bugs:
 *   A. Casting from the Home page (`/`) mounts the decorative landing-tour NoteEditor
 *      (`proto:landing`), whose EditorCastBridge hijacks the TV into `mode: 'preview'`
 *      and leaves the TV trapped when routing away to `/notebooks` (or other non-note routes).
 *   B. Selecting a workout block on the TV (`select-block`) fails to start a timer on
 *      every page that passes `enableInlineRuntime={false}` (NotebookItemPage, NoteByIdPage,
 *      PlaygroundNotePage) because NoteEditor ignored `onStartWorkout` and `commands` (`play`/`run`).
 */

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { CastTransportProvider } from '@/contexts/CastTransportContext';
import { LibraryCastBridge } from './LibraryCastBridge';
import { NoteEditor } from '@/components/organisms/editor/NoteEditor';
import { FakeRpcTransport } from '@/testing/transport/FakeRpcTransport';
import type { RpcMessage } from '@/services/cast/rpc/RpcMessages';
import type { ScriptCommand } from '@/components/Editor/overlays/ScriptCommand';

const SAMPLE_WOD = '# Fran\n\n```time\n10:00\n21-15-9\nThrusters 95lb\nPull-ups\n```\n';

describe('Cast sender routing & TV timer start regressions', () => {
    afterEach(() => {
        cleanup();
    });

    it('Bug A: casting from Home page (/) lets user optionally preview/run demo and cleanly Back-route to Library', async () => {
        const transport = new FakeRpcTransport();
        await transport.connect();
        const onStartDemo = vi.fn();

        render(
            <MemoryRouter initialEntries={['/']}>
                <CastTransportProvider transport={transport}>
                    <LibraryCastBridge />
                    <Routes>
                        <Route
                            path="/"
                            element={
                                <div>
                                    <span>home-page</span>
                                    {/* Mirrors HomeView -> LandingShowcase -> LandingMarkdownPane */}
                                    <NoteEditor
                                        noteId="proto:landing"
                                        value={SAMPLE_WOD}
                                        onChange={() => {}}
                                        readonly={true}
                                        enableOverlay={false}
                                        enableInlineRuntime={false}
                                        enableCastPreview={true}
                                        onStartWorkout={onStartDemo}
                                        hideDefaultCommands={true}
                                        commands={[]}
                                    />
                                </div>
                            }
                        />
                        <Route path="/notebooks" element={<div>notebooks-page</div>} />
                    </Routes>
                </CastTransportProvider>
            </MemoryRouter>,
        );

        await waitFor(() => expect(transport.filter('rpc-library-state').length).toBeGreaterThan(0));
        // Home demo workout optionally previews on the TV when casting from `/`
        await waitFor(() =>
            expect(transport.filter('rpc-workbench-update').some((m) => m.mode === 'preview')).toBe(true),
        );

        // Selecting the demo block on TV starts the Home showcase timer
        const previewBlock = transport
            .filter('rpc-workbench-update')
            .find((m) => m.mode === 'preview')!
            .previewData!.blocks[0];
        act(() => {
            transport.receive({
                type: 'rpc-event',
                name: 'select-block',
                timestamp: Date.now(),
                data: { blockId: previewBlock.id, index: 0 },
            } as unknown as RpcMessage);
        });
        await waitFor(() => expect(onStartDemo).toHaveBeenCalledTimes(1));

        // Pressing Back on TV cleanly routes `/` -> `/notebooks` and clears preview back to `idle`!
        act(() => {
            transport.receive({
                type: 'rpc-event',
                name: 'library-browse',
                timestamp: Date.now(),
                data: { action: 'back' },
            } as unknown as RpcMessage);
        });

        await waitFor(() => expect(screen.getByText('notebooks-page')).toBeTruthy());
        expect(transport.filter('rpc-workbench-update').at(-1)?.mode).toBe('idle');
    });

    it('Bug A2: unmounting an active EditorCastBridge on route change clears TV preview back to idle', async () => {
        const transport = new FakeRpcTransport();
        await transport.connect();

        render(
            <MemoryRouter initialEntries={['/guide/example']}>
                <CastTransportProvider transport={transport}>
                    <LibraryCastBridge />
                    <Routes>
                        <Route
                            path="/guide/example"
                            element={
                                <NoteEditor
                                    noteId="guide:example"
                                    value={SAMPLE_WOD}
                                    onChange={() => {}}
                                    readonly={true}
                                    enableInlineRuntime={false}
                                    onStartWorkout={() => {}}
                                />
                            }
                        />
                        <Route path="/notebooks" element={<div>notebooks-page</div>} />
                    </Routes>
                </CastTransportProvider>
            </MemoryRouter>,
        );

        await waitFor(() =>
            expect(transport.filter('rpc-workbench-update').some((m) => m.mode === 'preview')).toBe(true),
        );

        act(() => {
            transport.receive({
                type: 'rpc-event',
                name: 'library-browse',
                timestamp: Date.now(),
                data: { action: 'list-notebooks' },
            } as unknown as RpcMessage);
        });

        await waitFor(() => expect(screen.getByText('notebooks-page')).toBeTruthy());
        expect(transport.filter('rpc-workbench-update').at(-1)?.mode).toBe('idle');
    });

    it('Bug B1: TV select-block starts workout on NotebookItemPage/PlaygroundNotePage (enableInlineRuntime=false + commands play)', async () => {
        const transport = new FakeRpcTransport();
        await transport.connect();
        const onPlay = vi.fn();
        const commands: ScriptCommand[] = [
            {
                id: 'play',
                label: 'Play',
                icon: <span />,
                primary: true,
                onClick: onPlay,
            },
        ];

        render(
            <CastTransportProvider transport={transport}>
                <NoteEditor
                    noteId="notebook/girls/2026-01-01/fran"
                    value={SAMPLE_WOD}
                    onChange={() => {}}
                    readonly={true}
                    enableInlineRuntime={false}
                    commands={commands}
                />
            </CastTransportProvider>,
        );

        // Wait for EditorCastBridge to advertise preview blocks to TV
        await waitFor(() => {
            const updates = transport.filter('rpc-workbench-update');
            expect(updates.some((m) => m.mode === 'preview' && (m.previewData?.blocks.length ?? 0) > 0)).toBe(true);
        });

        const previewBlock = transport
            .filter('rpc-workbench-update')
            .find((m) => m.mode === 'preview')!
            .previewData!.blocks[0];

        // TV sends select-block when user presses Select / Enter on the block card
        act(() => {
            transport.receive({
                type: 'rpc-event',
                name: 'select-block',
                timestamp: Date.now(),
                data: { blockId: previewBlock.id, index: 0 },
            } as unknown as RpcMessage);
        });

        await waitFor(() => expect(onPlay).toHaveBeenCalledTimes(1));
        expect(onPlay.mock.calls[0][0].content).toContain('Thrusters 95lb');
    });

    it('Bug B2: TV select-block starts workout on NoteByIdPage (enableInlineRuntime=false + onStartWorkout)', async () => {
        const transport = new FakeRpcTransport();
        await transport.connect();
        const onStartWorkout = vi.fn();

        render(
            <CastTransportProvider transport={transport}>
                <NoteEditor
                    noteId="note-123"
                    value={SAMPLE_WOD}
                    onChange={() => {}}
                    readonly={false}
                    enableInlineRuntime={false}
                    onStartWorkout={onStartWorkout}
                />
            </CastTransportProvider>,
        );

        await waitFor(() => {
            const updates = transport.filter('rpc-workbench-update');
            expect(updates.some((m) => m.mode === 'preview' && (m.previewData?.blocks.length ?? 0) > 0)).toBe(true);
        });

        const previewBlock = transport
            .filter('rpc-workbench-update')
            .find((m) => m.mode === 'preview')!
            .previewData!.blocks[0];

        act(() => {
            transport.receive({
                type: 'rpc-event',
                name: 'select-block',
                timestamp: Date.now(),
                data: { blockId: previewBlock.id, index: 0 },
            } as unknown as RpcMessage);
        });

        await waitFor(() => expect(onStartWorkout).toHaveBeenCalledTimes(1));
        expect(onStartWorkout.mock.calls[0][0].content).toContain('Thrusters 95lb');
    });
});
