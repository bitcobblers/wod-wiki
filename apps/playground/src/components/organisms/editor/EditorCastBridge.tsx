/**
 * EditorCastBridge — renderless component that sends preview data to the
 * Chromecast receiver when a cast session is active but no runtime is running.
 *
 * Placement: inside NoteEditor, alongside the OverlayTrack.
 *
 * Responsibilities:
 * - When castTransport is connected and no inline runtime is active:
 *   sends 'rpc-workbench-update' with mode='preview' and rich block data.
 * - When sections change (e.g., user navigates to a different workout page):
 *   re-sends the preview with updated block info.
 * - Does NOT send anything when a runtime is active — RuntimeTimerPanel
 *   handles 'active' mode independently.
 */

import { useCallback, useEffect, useRef } from 'react';
import { useCastTransport } from '@/contexts/CastTransportContext';
import { formatCastPreviewLines, sharedCastSessionManager } from '@/hooks/useCastSignaling';
import type { EditorSection } from '@bitcobblers/wod-wiki-ui/extensions';
import type { RpcWorkbenchUpdate, RpcMessage } from '@/services/cast/rpc/RpcMessages';
import type { EditorState } from '@codemirror/state';
import type { ScriptBlock, FenceDialect } from '@/components/Editor/types';

interface EditorCastBridgeProps {
  /** All parsed editor sections */
  sections: EditorSection[];
  /** Whether an inline runtime is currently active */
  isRuntimeActive: boolean;
  /** CodeMirror EditorState — used to extract section content */
  editorState: EditorState | null;
  /** Called when the Chromecast receiver selects a block to start */
  onSelectBlock?: (block: ScriptBlock) => void;
  /** Optional custom resolver to build a full ScriptBlock (with statements/contentId/version) */
  resolveBlock?: (section: EditorSection, state: EditorState) => ScriptBlock | null;
}

export const EditorCastBridge: React.FC<EditorCastBridgeProps> = ({
  sections,
  isRuntimeActive,
  editorState,
  onSelectBlock,
  resolveBlock,
}) => {
  const castTransport = useCastTransport();
  const lastFingerprintRef = useRef('');
  const pushedPreviewRef = useRef(false);
  const isRuntimeActiveRef = useRef(isRuntimeActive);
  isRuntimeActiveRef.current = isRuntimeActive;
  const transportRef = useRef(castTransport);
  transportRef.current = castTransport;

  const pushPreview = useCallback((force = false) => {
    if (!castTransport?.connected || isRuntimeActive || !editorState) return;

    // Cast preview is runnable-only (#891/#894): log sections are excluded
    // from the payload.
    const workoutSections = sections.filter(s => s.type === 'time');

    const blocks = workoutSections.map(section => {
      const content =
        section.contentFrom !== undefined && section.contentTo !== undefined
          ? editorState.doc.sliceString(section.contentFrom, section.contentTo)
          : '';

      const lines = content.split('\n').filter(l => l.trim().length > 0);
      const contentPreview = formatCastPreviewLines(content, 6, 80);

      // Extract a timer hint from the first line that looks like a duration (e.g. "10:00")
      const timerMatch = content.match(/^(\d{1,2}:\d{2}(?::\d{2})?)/m);
      const timerHint = timerMatch?.[1];

      // Derive a title from the first non-empty line or fall back to a generic label
      const title = lines[0]?.substring(0, 60) || 'Workout';
      const dialect: FenceDialect =
        section.type === 'time' || section.type === 'log' ? section.type : 'time';

      return {
        id: section.id,
        title,
        statementCount: lines.length,
        contentPreview,
        timerHint,
        dialect,
      };
    });

    const message: RpcWorkbenchUpdate = {
      type: 'rpc-workbench-update',
      mode: blocks.length > 0 ? 'preview' : 'idle',
      previewData: blocks.length > 0 ? {
        title: blocks[0].title,
        blocks,
      } : undefined,
    };

    // Deduplicate sends unless a resync explicitly forces a re-push
    const fingerprint = JSON.stringify(message);
    if (!force && fingerprint === lastFingerprintRef.current) return;
    lastFingerprintRef.current = fingerprint;

    try {
      castTransport.send(message);
      pushedPreviewRef.current = message.mode === 'preview';
    } catch {
      // Transport may have disconnected between check and send
    }
  }, [castTransport, sections, isRuntimeActive, editorState]);

  useEffect(() => {
    pushPreview(false);
  }, [pushPreview]);

  // Re-push preview on mobile wake/resume even if structural fingerprint matches
  useEffect(() => {
    return sharedCastSessionManager.onResyncRequested(() => {
      lastFingerprintRef.current = '';
      pushPreview(true);
    });
  }, [pushPreview]);

  // Reset fingerprint when transport disconnects so we re-send on reconnect
  useEffect(() => {
    if (!castTransport?.connected) {
      lastFingerprintRef.current = '';
      pushedPreviewRef.current = false;
    }
  }, [castTransport]);

  // On unmount, if this editor pushed a preview and no inline runtime took over,
  // clear the receiver back to idle so the TV returns to the Library instead of
  // staying trapped on a stale preview after routing away.
  useEffect(() => {
    return () => {
      if (!pushedPreviewRef.current || isRuntimeActiveRef.current) return;
      pushedPreviewRef.current = false;
      const transport = transportRef.current;
      if (!transport?.connected) return;
      try {
        transport.send({ type: 'rpc-workbench-update', mode: 'idle' });
      } catch {
        // Ignore transient disconnect during unmount
      }
    };
  }, []);

  // Reset fingerprint when the runtime becomes inactive so the preview
  // is re-sent even if the sections haven't changed. Without this, closing
  // the track screen would leave the Chromecast stuck on idle/review.
  useEffect(() => {
    if (!isRuntimeActive) {
      lastFingerprintRef.current = '';
    }
  }, [isRuntimeActive]);

  // Listen for 'select-block' events from the receiver and resolve them
  // against the current editor sections to start the inline runtime.
  useEffect(() => {
    if (!castTransport?.connected || !onSelectBlock || !editorState) return;

    const unsub = castTransport.onMessage((message: RpcMessage) => {
      if (message.type !== 'rpc-event' || message.name !== 'select-block') return;

      const { index, blockId } = (message.data ?? {}) as { index?: number; blockId?: string };
      // Cast select-block resolves against runnable sections only (#891/#894).
      const workoutSections = sections.filter(s => s.type === 'time');

      const targetSection = blockId
        ? workoutSections.find(s => s.id === blockId)
        : workoutSections[index ?? 0];

      if (!targetSection || !editorState) return;

      const resolved = resolveBlock?.(targetSection, editorState);
      if (resolved) {
        onSelectBlock(resolved);
        return;
      }

      const content =
        targetSection.contentFrom !== undefined && targetSection.contentTo !== undefined
          ? editorState.doc.sliceString(targetSection.contentFrom, targetSection.contentTo)
          : '';

      const block: ScriptBlock = {
        id: targetSection.id,
        contentId: targetSection.contentId,
        dialect: targetSection.type === 'time' || targetSection.type === 'log'
          ? targetSection.type
          : 'time',
        sport: targetSection.sport,
        startLine: targetSection.startLine - 1,
        endLine: targetSection.endLine - 1,
        content,
        state: 'idle',
        version: 1,
        createdAt: Date.now(),
        widgetIds: {},
      };

      onSelectBlock(block);
    });

    return unsub;
  }, [castTransport, sections, editorState, onSelectBlock, resolveBlock, isRuntimeActive]);

  return null;
};
