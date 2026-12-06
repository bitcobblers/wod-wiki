import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { EditorState } from '@codemirror/state';
import type { EditorSection } from '@bitcobblers/wod-wiki-ui/extensions';
import { EditorCastBridge } from '../EditorCastBridge';
import { CastTransportProvider } from '@/contexts/CastTransportContext';
import { sharedCastSessionManager } from '@/hooks/useCastSignaling';
import { FakeRpcTransport } from '@/testing/transport/FakeRpcTransport';

function makeEditorFixture() {
    const doc = '```wod\n10:00 AMRAP\n10 Pushups\n15 Air Squats\n```';
    const editorState = EditorState.create({ doc });
    const contentFrom = doc.indexOf('10:00');
    const contentTo = doc.lastIndexOf('\n```');
    const sections: EditorSection[] = [
        {
            id: 'sec-1',
            type: 'time',
            startLine: 1,
            endLine: 5,
            from: 0,
            to: doc.length,
            contentFrom,
            contentTo,
        } as unknown as EditorSection,
    ];
    return { editorState, sections };
}

describe('EditorCastBridge', () => {
    afterEach(() => {
        cleanup();
    });

    it('pushes preview on connect, deduplicates, and re-pushes on session resync', async () => {
        const transport = new FakeRpcTransport();
        await transport.connect();
        const { editorState, sections } = makeEditorFixture();

        render(
            <CastTransportProvider transport={transport}>
                <EditorCastBridge
                    sections={sections}
                    isRuntimeActive={false}
                    editorState={editorState}
                />
            </CastTransportProvider>,
        );

        await waitFor(() => expect(transport.filter('rpc-workbench-update')).toHaveLength(1));
        expect(transport.filter('rpc-workbench-update')[0].mode).toBe('preview');

        // Trigger mobile wake resync — must re-send even though sections did not change
        act(() => {
            sharedCastSessionManager.requestResync();
        });

        await waitFor(() => expect(transport.filter('rpc-workbench-update')).toHaveLength(2));
        expect(transport.filter('rpc-workbench-update')[1].mode).toBe('preview');
    });

    it('does not push preview on resync while runtime is active', async () => {
        const transport = new FakeRpcTransport();
        await transport.connect();
        const { editorState, sections } = makeEditorFixture();

        render(
            <CastTransportProvider transport={transport}>
                <EditorCastBridge
                    sections={sections}
                    isRuntimeActive={true}
                    editorState={editorState}
                />
            </CastTransportProvider>,
        );

        act(() => {
            sharedCastSessionManager.requestResync();
        });

        expect(transport.filter('rpc-workbench-update')).toHaveLength(0);
    });
});
