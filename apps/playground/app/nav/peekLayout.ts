/**
 * peekLayout — shared viewport breakpoint constants, modal Escape layering
 * checks, and accessible focus-trap helpers for right-edge Peek & Inspector
 * drawers across SidebarLayout, EntityPeekDrawer, MobileDetentSheet, and
 * WhiteboardInspectorDrawer.
 */

/** Minimum viewport width (Tailwind `xl`) where Peek & Inspector dock side-by-side. */
export const PEEK_DOCKED_MIN_WIDTH = 1280;

/** Media query matching docked side-by-side desktop viewports (`>= 1280px`). */
export const PEEK_DOCKED_QUERY = '(min-width: 1280px)';

/** Media query matching modal overlay viewports (`< 1280px`). */
export const PEEK_OVERLAY_QUERY = '(max-width: 1279px)';

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function isElementVisiblyOpen(el: Element): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return false;
  if (el.hasAttribute('data-closed')) return false;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

/**
 * Returns `true` when a higher-layer foreground modal, palette, alert dialog,
 * native `<dialog open>`, popover, or native `<select>` / expanded combobox
 * owns Escape above `ownContainer`.
 */
export function hasForegroundModalAbove(
  ownContainer?: HTMLElement | null,
  eventTarget?: EventTarget | null,
): boolean {
  if (typeof document === 'undefined') return false;

  if (eventTarget instanceof HTMLElement) {
    if (eventTarget.tagName === 'SELECT') return true;
    if (
      eventTarget.getAttribute('role') === 'combobox' &&
      eventTarget.getAttribute('aria-expanded') === 'true'
    ) {
      return true;
    }
    const closestOverlay = eventTarget.closest(
      'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"]',
    );
    if (
      closestOverlay &&
      closestOverlay !== ownContainer &&
      (!ownContainer || !ownContainer.contains(closestOverlay))
    ) {
      return true;
    }
  }

  const openNativeDialogs = document.querySelectorAll('dialog[open]');
  for (const el of openNativeDialogs) {
    if (el !== ownContainer && (!ownContainer || !ownContainer.contains(el)) && isElementVisiblyOpen(el)) {
      return true;
    }
  }

  const openModals = document.querySelectorAll(
    '[role="dialog"][aria-modal="true"], [role="alertdialog"], [data-slot="dialog-content"][data-open], [data-radix-dialog-content][data-state="open"], [data-radix-alert-dialog-content][data-state="open"]',
  );
  for (const el of openModals) {
    if (el === ownContainer) continue;
    if (ownContainer && ownContainer.contains(el)) continue;
    if (!isElementVisiblyOpen(el)) continue;
    return true;
  }

  try {
    const openPopovers = document.querySelectorAll(':popover-open');
    for (const el of openPopovers) {
      if (el !== ownContainer && (!ownContainer || !ownContainer.contains(el))) {
        return true;
      }
    }
  } catch {
    // JSDOM does not support the :popover-open pseudo-class
  }

  return false;
}

function isFocusableVisible(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
  if (el.closest('[hidden], [inert]')) return false;
  const closedDetails = el.closest('details:not([open])');
  if (closedDetails && !el.closest('summary')) return false;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

/**
 * Queries keyboard-reachable focusable elements inside `container` without
 * relying on `offsetParent` (which is `null` for `position: fixed` and in JSDOM).
 */
export function getContainerFocusables(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isFocusableVisible,
  );
}

/**
 * Wraps `Tab` / `Shift+Tab` focus cycling inside `container` for modal overlays.
 */
export function trapFocusInContainer(event: KeyboardEvent, container: HTMLElement): void {
  if (event.key !== 'Tab') return;
  const focusables = getContainerFocusables(container);
  if (focusables.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  const active = document.activeElement as HTMLElement | null;
  if (event.shiftKey) {
    if (!active || active === first || !container.contains(active)) {
      event.preventDefault();
      last.focus();
    }
  } else if (!active || active === last || !container.contains(active)) {
    event.preventDefault();
    first.focus();
  }
}
