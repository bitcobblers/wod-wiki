"use client";

import { OverlayHost, type OverlayHostProps } from '@ui-sdk/react/overlays';
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  createToaster,
  toast as uiToast,
  type ToastActionData,
  type ToastOptions,
} from '@ui-sdk/react/toast';
import type * as React from 'react';

export interface ToastNotificationInput {
  title?: React.ReactNode;
  description?: React.ReactNode;
  variant?: 'default' | 'destructive' | 'success';
  action?: ToastActionData<React.ReactNode>;
  duration?: number;
  /** Optional explicit key for short-window burst deduplication. */
  dedupeKey?: string;
  /** Deduplication window in ms (default 1500; pass 0 to disable). */
  dedupeWindowMs?: number;
}

const DEFAULT_TOAST_DEDUPE_WINDOW_MS = 1500;

interface RecentToastEntry {
  id: string;
  expiresAt: number;
  dismiss: () => void;
}

const recentToasts = new Map<string, RecentToastEntry>();

function primitiveToastText(node: React.ReactNode): string | null {
  if (node === undefined || node === null || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node).trim();
  return null;
}

function resolveToastDedupeKey(input: ToastNotificationInput): string | null {
  if (input.dedupeKey !== undefined) {
    return input.dedupeKey.length > 0 ? `key:${input.dedupeKey}` : null;
  }
  const titleText = primitiveToastText(input.title);
  const descriptionText = primitiveToastText(input.description);
  if (titleText === null || descriptionText === null) return null;
  return `${input.variant ?? 'default'}:${titleText}:${descriptionText}`;
}

function removeRecentToastById(id: string): void {
  for (const [key, entry] of recentToasts) {
    if (entry.id === id) recentToasts.delete(key);
  }
}

export function resetToastDedupeForTests(): void {
  recentToasts.clear();
}

export function notifyToast(input: ToastNotificationInput): { id: string; dismiss: () => void } {
  const now = Date.now();
  for (const [key, entry] of recentToasts) {
    if (entry.expiresAt <= now) recentToasts.delete(key);
  }

  const dedupeWindowMs = input.dedupeWindowMs ?? DEFAULT_TOAST_DEDUPE_WINDOW_MS;
  const dedupeKey = dedupeWindowMs > 0 ? resolveToastDedupeKey(input) : null;
  if (dedupeKey !== null) {
    const existing = recentToasts.get(dedupeKey);
    if (existing && existing.expiresAt > now) {
      return { id: existing.id, dismiss: existing.dismiss };
    }
  }

  const title = input.title ?? '';
  const options: ToastOptions<React.ReactNode> = {
    description: input.description,
    action: input.action,
    duration: input.duration,
  };
  const id =
    input.variant === 'destructive'
      ? uiToast.error(title, options)
      : input.variant === 'success'
        ? uiToast.success(title, options)
        : uiToast(title, options);

  const dismiss = () => {
    removeRecentToastById(id);
    uiToast.dismiss(id);
  };

  if (dedupeKey !== null) {
    recentToasts.set(dedupeKey, { id, expiresAt: now + dedupeWindowMs, dismiss });
  }

  return { id, dismiss };
}

export function useToast(): {
  toast: typeof notifyToast;
  dismiss: (toastId?: string) => void;
} {
  return {
    toast: notifyToast,
    dismiss: (toastId?: string) => {
      if (toastId === undefined) {
        recentToasts.clear();
      } else {
        removeRecentToastById(toastId);
      }
      uiToast.dismiss(toastId);
    },
  };
}

export function WodOverlayHost(props: Omit<OverlayHostProps, 'toast'>): React.JSX.Element {
  return (
    <div className="contents" data-agent-hidden="">
      <OverlayHost
        {...props}
        toast={{
          children: (item) => (
            <Toast className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground shadow-lg data-[type=error]:border-destructive/60">
              <div className="min-w-0 flex-1 space-y-1">
                <ToastTitle className="text-sm font-semibold text-foreground" />
                {item.title && item.description ? <span className="sr-only">: </span> : null}
                <ToastDescription className="text-xs text-muted-foreground whitespace-pre-line" />
              </div>
              <ToastAction data-variant="solid" />
              <ToastClose aria-label="Close notification" className="max-lg:min-h-11 max-lg:min-w-11" />
            </Toast>
          ),
        }}
      />
    </div>
  );
}

export {
  OverlayHost,
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  createToaster,
  uiToast as toast,
};
export type { OverlayHostProps, ToastActionData, ToastOptions };
