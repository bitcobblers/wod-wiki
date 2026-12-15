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
const toastAnnounceMeta = new Map<string, { priority: 'assertive' | 'polite'; text: string }>();
const announceGeneration: Record<'assertive' | 'polite', number> = {
  assertive: 0,
  polite: 0,
};
const pendingAnnouncerClears: Partial<Record<'assertive' | 'polite', ReturnType<typeof setTimeout>>> = {};

function clearAnnouncerRegion(priority: 'assertive' | 'polite', expectedText?: string): void {
  if (typeof document === 'undefined') return;
  const selector =
    priority === 'assertive'
      ? '[data-ui-sdk-announcer="assertive"]'
      : '[data-ui-sdk-announcer=""]';
  const clearIfMatching = () => {
    const region = document.querySelector<HTMLElement>(selector);
    if (!region) return;
    const current = region.textContent?.trim() ?? '';
    if (!current) return;
    if (!expectedText || current === expectedText || current.includes(expectedText)) {
      region.textContent = '';
    }
  };

  clearIfMatching();

  // `@ui-sdk/core` batches toast announcements (~100ms) and schedules live-region
  // injection (~100ms). Re-clear after that window if no newer toast of the same
  // priority has been emitted since dismissal.
  const gen = announceGeneration[priority];
  if (pendingAnnouncerClears[priority] !== undefined) {
    clearTimeout(pendingAnnouncerClears[priority]);
  }
  pendingAnnouncerClears[priority] = setTimeout(() => {
    pendingAnnouncerClears[priority] = undefined;
    if (announceGeneration[priority] === gen) {
      clearIfMatching();
    }
  }, 250);
}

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
  toastAnnounceMeta.clear();
  for (const priority of ['assertive', 'polite'] as const) {
    if (pendingAnnouncerClears[priority] !== undefined) {
      clearTimeout(pendingAnnouncerClears[priority]);
      pendingAnnouncerClears[priority] = undefined;
    }
  }
}

export function dismissToast(toastId?: string): void {
  if (toastId === undefined) {
    recentToasts.clear();
    toastAnnounceMeta.clear();
    uiToast.dismiss();
    clearAnnouncerRegion('assertive');
    clearAnnouncerRegion('polite');
    return;
  }
  removeRecentToastById(toastId);
  const meta = toastAnnounceMeta.get(toastId);
  toastAnnounceMeta.delete(toastId);
  uiToast.dismiss(toastId);
  if (meta) {
    clearAnnouncerRegion(meta.priority, meta.text || undefined);
  }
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

  const priority: 'assertive' | 'polite' = input.variant === 'destructive' ? 'assertive' : 'polite';
  announceGeneration[priority] += 1;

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

  const announcedText = [primitiveToastText(input.title), primitiveToastText(input.description)]
    .filter((part): part is string => Boolean(part))
    .join('. ');
  toastAnnounceMeta.set(id, { priority, text: announcedText });

  const dismiss = () => {
    dismissToast(id);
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
    dismiss: dismissToast,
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
