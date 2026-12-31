/**
 * StickyPageHeader — the standard playground page header.
 *
 * ONE sticky zone containing the title row and the optional subheader, so a
 * stateful subheader (e.g. the library's WqlComposer) mounts exactly once:
 *   - Desktop (lg+): the zone sticks to the viewport top (the app has no
 *     desktop navbar) — accent + title + optional subtitle + accessory,
 *     right-aligned actions, subheader below.
 *   - Mobile: the zone is hidden entirely (max-lg:hidden) — the SidebarLayout
 *     navbar is the single mobile header. Page identity (title/slug/date)
 *     reaches the navbar via the App breadcrumb (route-derived workout name);
 *     mobile-critical actions (e.g. a note's Edit toggle) portal into the
 *     navbar's MobileQuerySlot target, mirroring the stream query bar.
 *
 * The zone carries `data-page-sticky-boundary="true"` so stacked sticky
 * elements (date-group headers, scroll targets) can measure the real
 * occupied height via `measureStickyBoundary` / `useStickyBoundaryOffset`
 * instead of hardcoding `top` values.
 *
 * Extracted from CanvasPage's title-bar mode so any page can adopt the
 * standard header directly, without routing through App's shell config.
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TEST_IDS } from '@/lib/testIds';
import { L3DrawerTrigger, useL3DrawerState } from './L3DrawerTrigger';

export interface StickyPageHeaderParent {
  label: string;
  to: string;
}

export interface StickyPageHeaderProps {
  /** DOM anchor on the sticky zone (e.g. L3 "page title" scroll target). */
  id?: string;
  /** Guaranteed `< Parent` breadcrumb pill shown top-left beside the title on detail & board routes. */
  parent?: StickyPageHeaderParent | null;
  /** Render parent breadcrumb as an icon-only control inside a 40px dock matching `.sph-actions`. */
  iconOnlyParent?: boolean;
  /** Page title shown in the sticky bar. When omitted, the row space is
   *  left for the queryBar/actions (e.g. stream pages). */
  title?: string;
  /** Secondary line under the title (e.g. a dynamic page description). */
  subtitle?: ReactNode;
  /** Content rendered next to the title (e.g. a challenge badge). */
  titleAccessory?: ReactNode;
  /** Right-side chrome (CastButtonRpc, passive SyncActivityIndicators, View popover on streams — never standalone S3 page actions). */
  actions?: ReactNode;
  /** Rendered right-aligned immediately to the left of (outside) the `.sph-actions` box. */
  actionsPrefix?: ReactNode;
  /**
   * Content rendered below the title row inside the sticky zone.
   */
  subheader?: ReactNode;
  /**
   * Inline query bar rendered in the title row (StreamQueryBar). Keeps the
   * composer on the same line as the title — the header IS the query bar.
   */
  queryBar?: ReactNode;
  /** Optional data-testid on title heading */
  titleTestId?: string;
  /** Optional class names on the sticky header container */
  className?: string;
}

export function StickyPageHeader({
  id,
  parent,
  iconOnlyParent = false,
  title,
  subtitle,
  titleAccessory,
  actions,
  actionsPrefix,
  queryBar,
  subheader,
  titleTestId,
  className,
}: StickyPageHeaderProps) {
  const { railHasContent } = useL3DrawerState();
  const showRightCluster = Boolean(actions || railHasContent);

  return (
    <div
      id={id}
      data-page-sticky-boundary="true"
      className={cn(
        'max-lg:hidden lg:sticky lg:top-0 z-30 border-b border-border/50 bg-background/95 backdrop-blur-md transition-colors',
        className,
      )}
    >
      {/* Title row — items-start when queryBar is present so an expanding
          multi-line composer keeps right-side actions anchored to the top line
          instead of floating mid-block. */}
      <div
        className={cn(
          'sph-row flex justify-between gap-3 px-4 py-1.5',
          subheader && 'sph-has-subheader',
          queryBar && 'sph-has-querybar',
          queryBar ? 'items-start' : 'items-center',
        )}
      >
        {(parent || title) && (
           <div className={iconOnlyParent ? 'flex h-10 min-w-0 items-center gap-2.5' : 'flex items-center gap-2.5 sm:gap-3 min-w-0'}>
            {parent && (iconOnlyParent ? (
              <div className="inline-flex h-10 shrink-0 items-center rounded-[10px] border border-border/70 bg-card/85 p-[2px]">
                <Link
                  to={parent.to}
                  data-testid={TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB}
                  title={`Back to ${parent.label}`}
                  className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg p-0 text-muted-foreground no-underline transition-colors hover:bg-muted/75 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <ChevronLeft className="size-[15px] shrink-0" aria-hidden="true" />
                  <span className="sr-only">{parent.label}</span>
                </Link>
              </div>
            ) : (
              <Link
                to={parent.to}
                data-testid={TEST_IDS.PAGE_HEADER_PARENT_BREADCRUMB}
                className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground shrink-0 no-underline"
              >
                <ChevronLeft className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate max-w-[140px]">{parent.label}</span>
              </Link>
            ))}
            {title && (
              <>
                {!parent && <div className="h-4 w-1.5 shrink-0 rounded-full bg-primary" />}
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="min-w-0">
                    <h1
                      data-testid={titleTestId}
                      className="text-base sm:text-lg font-bold tracking-tight text-foreground leading-none truncate"
                    >
                      {title}
                    </h1>
                    {subtitle && (
                      <p className="mt-0.5 text-xs text-muted-foreground truncate">{subtitle}</p>
                    )}
                  </div>
                  {titleAccessory}
                </div>
              </>
            )}
          </div>
        )}
        {queryBar && <div className="min-w-0 flex-1">{queryBar}</div>}
        {(actionsPrefix || showRightCluster) && (
          <div className="ml-auto flex shrink-0 items-center gap-2.5">
            {actionsPrefix}
            {showRightCluster && (
              <div className="sph-actions sph-actions-docked flex items-center shrink-0">
                {actions}
                <L3DrawerTrigger />
              </div>
            )}
          </div>
        )}
      </div>

      {subheader && (
        // Tint alone separates the band from the title row.
        <div className="bg-background/40">
          {subheader}
        </div>
      )}
    </div>
  );
}
