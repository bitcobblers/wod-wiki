/**
 * JournalPageShell Component
 *
 * Layout shell for stored-note / journal pages (Configuration 3).
 * Renders the note column (card-like container with Header + Editor); the
 * "On this page" TOC is owned by the common layout — pages publish their
 * index via useNotePageNav → NavContext L3 → SecondaryNav rail (desktop) /
 * ⋯ ActionsMenu (mobile), so the shell renders no index of its own.
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PAGE_SHELL_CONTENT_SURFACE_CLASS, PAGE_SHELL_CONTAINER_CLASS } from './contentSurface';
import { StickyPageHeader, type StickyPageHeaderParent } from './StickyPageHeader';

export interface JournalPageShellProps {
  /** Editor panel content — typically a PlanPanel with stored note */
  editor: ReactNode;

  /** Guaranteed `< Parent` breadcrumb shown top-left beside the title */
  parent?: StickyPageHeaderParent | null;

  /** Title shown in the sticky header */
  title?: string;
  subtitle?: ReactNode;
  titleAccessory?: ReactNode;

  /** Optional data-testid for the sticky-header title element (e2e/TestIdContract) */
  titleTestId?: string;
  /** Right-side actions (e.g. New Entry, Cast, etc.) */
  actions?: ReactNode;
  /** Rendered right-aligned just outside the `.sph-actions` dock, to its left. */
  actionsPrefix?: ReactNode;

  /** Optional timer overlay (dialog-based, rendered over editor) */
  timerOverlay?: ReactNode;

  /** Optional review overlay (dialog-based, rendered over editor) */
  reviewOverlay?: ReactNode;

  /** Whether the timer dialog is currently open */
  isTimerOpen?: boolean;

  /** Whether the review dialog is currently open */
  isReviewOpen?: boolean;

  /** Callback to close the timer dialog */
  onCloseTimer?: () => void;

  /** Callback to close the review dialog */
  onCloseReview?: () => void;

  /** Additional CSS classes */
  className?: string;
}

/**
 * JournalPageShell
 *
 * Implements the universal reactive display for notes/canvas:
 * - mobile: nav collapsed, editor full, index in the ⋯ header menu.
 * - desktop: nav visible, editor column constrained, TOC in the SecondaryNav rail.
 */
export function JournalPageShell({
  editor,
  parent,
  title,
  subtitle,
  titleAccessory,
  titleTestId,
  actions,
  actionsPrefix,
  timerOverlay,
  reviewOverlay,
  isTimerOpen = false,
  isReviewOpen = false,
  onCloseTimer,
  onCloseReview,
  className,
}: JournalPageShellProps) {

  return (
    <div className={cn('relative flex w-full min-h-screen justify-start items-start', className)}>
      {/* 
        Note Column — Constrained to 3xl max-width on large screens.
        Everything inside (Header + Editor) has the background and shadow.
      */}
      <div className={cn(
        PAGE_SHELL_CONTAINER_CLASS,
        PAGE_SHELL_CONTENT_SURFACE_CLASS,
      )}>
        {/* Responsive actions own mobile placement; the header stays desktop-only. */}
        <StickyPageHeader
          parent={parent}
          title={title}
          subtitle={subtitle}
          titleAccessory={titleAccessory}
          titleTestId={titleTestId}
          actions={actions}
          actionsPrefix={actionsPrefix}
        />
        {/* Mobile-only parent breadcrumb chip so note/detail pages preserve
            notebook/catalog context below lg where StickyPageHeader is hidden (WW-357). */}
        {parent && (
          <nav
            aria-label="Parent context"
            className="lg:hidden flex items-center gap-2 border-b border-border/40 px-4 py-1.5 sm:px-6"
          >
            <Link
              to={parent.to}
              className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{parent.label}</span>
            </Link>
          </nav>
        )}
        {/* Main Editor Content */}
        <div className="flex-1 min-w-0 max-w-full">
          {editor}
        </div>
      </div>

      {/* Timer dialog overlay */}
      {isTimerOpen && timerOverlay && (
        <div className="fixed inset-0 z-50 bg-background/95 backdrop-blur-sm">
          <div className="w-full h-full flex flex-col">
            <div className="flex justify-end p-4">
              <button
                onClick={onCloseTimer}
                className="px-3 py-1.5 rounded-md text-sm font-bold text-muted-foreground hover:text-foreground bg-muted/60 hover:bg-muted transition-colors"
              >
                Close
              </button>
            </div>
            <div className="flex-1 min-h-0">
              {timerOverlay}
            </div>
          </div>
        </div>
      )}

      {/* Review dialog overlay */}
      {isReviewOpen && reviewOverlay && (
        <div className="fixed inset-0 z-50 bg-background/95 backdrop-blur-sm">
          <div className="w-full h-full flex flex-col">
            <div className="flex justify-end p-4">
              <button
                onClick={onCloseReview}
                className="px-3 py-1.5 rounded-md text-sm font-bold text-muted-foreground hover:text-foreground bg-muted/60 hover:bg-muted transition-colors"
              >
                Close
              </button>
            </div>
            <div className="flex-1 min-h-0">
              {reviewOverlay}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

