/**
 * useCastSignaling — Public hook boundary for sender-side cast services.
 *
 * Components in `src/components/` must import cast services through this
 * module rather than directly from `src/services/cast/`.
 */

import { useMemo } from 'react';
import type { ICastBackend } from '@/services/cast/ICastBackend';
import { getCastBackend } from '@/services/cast/getCastBackend';

// ── Cast backend factory and transport registry ─────────────────────────────
export { getCastBackend };
export {
  getActiveCastTransport,
  setActiveCastTransport,
  onCastTransportChange,
} from '@/services/cast/castTransportRegistry';

// ── RPC session manager and runtime subscription ────────────────────────────
export { CastSessionManager, sharedCastSessionManager } from '@/services/cast/rpc/CastSessionManager';
export { ChromecastRuntimeSubscription } from '@/services/cast/rpc/ChromecastRuntimeSubscription';
export {
  attachSessionCastProjector,
  type SessionCastProjectorOptions,
} from '@/services/cast/rpc/SessionCastProjector';

// ── Cast boundary validators (payload gates components dispatch through) ───
export {
  isRpcHeartbeat,
  parseClockCommandPayload,
  parseLibraryBrowsePayload,
  parseOpenNotebookPayload,
} from '@/services/cast/rpc/RpcMessages';
export { clockCommandForLegacyEvent } from '@/services/cast/rpc/eventRouter';

// ── Library browse model (pure sender-side sorting/filtering/jump buckets) ───
export {
  buildNotebookBrowseState,
  defaultLibrarySortForNotes,
  formatCastPreviewLines,
  librarySortLabel,
  nextLibrarySort,
  resolveRouteNotebookSlug,
  resolveRouteParentNotebookSlug,
  type CastLibraryQuery,
} from '@/services/cast/rpc/castLibraryModel';

// ── Types ─────────────────────────────────────────────────────────────────
export type { CastSessionHandle } from '@/services/cast/rpc/CastSessionManager';
export type { ICastBackend, ICastBackendState } from '@/services/cast/ICastBackend';
export type { IRpcTransport } from '@/services/cast/rpc/IRpcTransport';
export type {
  LibraryBrowseEventPayload,
  RpcHeartbeat,
  RpcLibraryFilter,
  RpcLibrarySort,
} from '@/services/cast/rpc/RpcMessages';

// ── Editor preview services ────────────────────────────────────────────────
export { queryService } from '@/services/queryService';
export { onResultSaved, notifyResultSaved } from '@/services/resultRecorder';

// ── React hook ─────────────────────────────────────────────────────────────

export interface UseCastSignalingReturn {
  /** Resolved cast backend for the current build. */
  backend: ICastBackend;
}

/**
 * Hook that exposes the active cast backend.
 */
export function useCastSignaling(): UseCastSignalingReturn {
  return useMemo(() => ({ backend: getCastBackend() }), []);
}
