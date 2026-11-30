import React, { useSyncExternalStore } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { AgentConfirmationRequest } from '@bitcobblers/wod-wiki-engine/agent';
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  DialogFooter,
  DialogHeader,
} from '@bitcobblers/wod-wiki-ui/primitives';

interface PendingConfirmation {
  id: number;
  request: AgentConfirmationRequest;
  resolve: (approved: boolean) => void;
}

let activeConfirm: PendingConfirmation | null = null;
let confirmSeq = 1;
const listeners = new Set<() => void>();

function notify(): void {
  for (const l of listeners) l();
}

function promptModal(
  request: AgentConfirmationRequest,
  signal?: AbortSignal,
): Promise<boolean> {
  if (signal?.aborted) {
    return Promise.resolve(false);
  }
  if (activeConfirm) {
    activeConfirm.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    const id = confirmSeq++;
    let settled = false;
    const finish = (approved: boolean) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      if (activeConfirm?.id === id) {
        activeConfirm = null;
        notify();
      }
      resolve(approved);
    };
    const onAbort = () => finish(false);
    signal?.addEventListener('abort', onAbort, { once: true });
    activeConfirm = {
      id,
      request,
      resolve: finish,
    };
    notify();
  });
}

export function isAgentConfirmHostMounted(): boolean {
  return listeners.size > 0;
}

export function usePendingAgentConfirmation(): AgentConfirmationRequest | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => activeConfirm?.request ?? null,
    () => null,
  );
}

export interface WebMcpInteractionClientLike {
  requestUserInteraction?: <T>(cb: () => Promise<T>) => Promise<T>;
}

export interface WebMcpExecuteOptionsLike {
  signal?: AbortSignal;
  client?: WebMcpInteractionClientLike;
  requestUserInteraction?: <T>(cb: () => Promise<T>) => Promise<T>;
}

export async function requestAgentConfirmation(
  request: AgentConfirmationRequest,
  executeOptions?: unknown,
  signal?: AbortSignal,
): Promise<boolean> {
  const opts =
    executeOptions && typeof executeOptions === 'object'
      ? (executeOptions as WebMcpExecuteOptionsLike)
      : undefined;
  const combinedSignal =
    signal && opts?.signal
      ? AbortSignal.any([signal, opts.signal])
      : signal ?? opts?.signal;
  const interactionFn = opts?.client?.requestUserInteraction ?? opts?.requestUserInteraction;
  if (typeof interactionFn === 'function') {
    return interactionFn(() => promptModal(request, combinedSignal));
  }
  return promptModal(request, combinedSignal);
}

export const AgentConfirmHost: React.FC = () => {
  const pending = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => activeConfirm,
    () => null,
  );

  if (!pending) return null;

  return (
    <div data-agent-hidden="">
      <AlertDialog
        open
        onOpenChange={(open) => {
          if (!open) pending.resolve(false);
        }}
      >
        <AlertDialogBackdrop />
        <AlertDialogContent data-testid="agent-confirm-dialog">
          <DialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
              Confirm Agent Action
            </AlertDialogTitle>
            <AlertDialogDescription>
              An AI agent requested a destructive operation (<strong>{pending.request.action}</strong>).
            </AlertDialogDescription>
          </DialogHeader>

          <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs space-y-1">
            <div className="font-medium text-foreground">{pending.request.summary}</div>
            <div className="font-mono text-muted-foreground">
              Target: <span data-testid="agent-confirm-target">{pending.request.targetId}</span>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <AlertDialogClose
              data-testid="agent-confirm-cancel"
              onClick={() => pending.resolve(false)}
            >
              Deny
            </AlertDialogClose>
            <AlertDialogClose
              value="confirm"
              data-variant="destructive"
              data-testid="agent-confirm-approve"
              onClick={() => pending.resolve(true)}
            >
              Approve Action
            </AlertDialogClose>
          </DialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
