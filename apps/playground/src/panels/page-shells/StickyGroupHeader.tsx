/**
 * StickyGroupHeader — the ONE sticky bucket header for every grouped
 * scrolling list (the WQL `by {dim}` buckets: date, week, month, year,
 * discipline, tag, …), so grouping looks and behaves identically across
 * the library family's cards / feed / explorer lists.
 *
 * Pages measure the page's sticky stack ONCE with useStickyBoundaryOffset
 * (the live bottom of the sticky boundary — StickyPageHeader on desktop,
 * the mobile navbar on mobile) and pass it as `top`. One measurement per
 * page, N headers share it; the header then stacks flush under the page
 * header and hands off to the next group as it scrolls in.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronUp } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface StickyGroupHeaderProps {
  /** Viewport `top` for the sticky header — the page sticky boundary's
   *  live bottom, measured once per page via useStickyBoundaryOffset. */
  top: number;
  /** Bucket label — the group key rendered for humans (date, discipline…). */
  label: ReactNode;
  /** Leading icon (calendar, folder…). */
  icon?: ReactNode;
  /** Chips after the label (e.g. the "Today" badge). */
  badge?: ReactNode;
  /** Trailing meta — entry counts, links. */
  meta?: ReactNode;
  /** Allow toggling visibility of the section body that follows this header. Defaults to true. */
  collapsible?: boolean;
  /** Initial collapsed state when uncontrolled. */
  defaultCollapsed?: boolean;
  /** Controlled collapsed state. When provided, caller owns hiding section content. */
  collapsed?: boolean;
  /** Called when the user toggles the section. */
  onCollapsedChange?: (collapsed: boolean) => void;
  /** Optional data-testid passthrough. */
  testId?: string;
  className?: string;
}

export function StickyGroupHeader({
  top,
  label,
  icon,
  badge,
  meta,
  collapsible = true,
  defaultCollapsed = false,
  collapsed,
  onCollapsedChange,
  testId,
  className,
}: StickyGroupHeaderProps) {
  const headerRef = useRef<HTMLDivElement>(null);
  const [uncontrolledCollapsed, setUncontrolledCollapsed] = useState(defaultCollapsed);
  const isControlled = collapsed !== undefined;
  const isCollapsed = isControlled ? collapsed : uncontrolledCollapsed;

  useEffect(() => {
    if (!collapsible || isControlled) return;
    const sibling = headerRef.current?.nextElementSibling;
    if (sibling instanceof HTMLElement) {
      sibling.hidden = isCollapsed;
      sibling.style.display = isCollapsed ? 'none' : '';
    }
  }, [collapsible, isControlled, isCollapsed]);

  const handleToggle = () => {
    const next = !isCollapsed;
    if (!isControlled) {
      setUncontrolledCollapsed(next);
    }
    onCollapsedChange?.(next);
  };

  return (
    <div
      ref={headerRef}
      data-testid={testId}
      data-collapsed={collapsible ? String(isCollapsed) : undefined}
      className={cn(
        'sticky z-10 flex items-center gap-2.5 border-y border-border/70 bg-card/95 px-6 py-[5px] backdrop-blur',
        className,
      )}
      style={{ top: `${top}px` }}
    >
      {icon}
      <span className="min-w-0 truncate text-xs font-semibold uppercase tracking-[0.06em] text-foreground">
        {label}
      </span>
      {badge}
      {meta && (
        <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-muted-foreground">
          {meta}
        </span>
      )}
      {collapsible && (
        <>
          <span className="h-px min-w-4 flex-1 bg-border/50" aria-hidden="true" />
          <button
            type="button"
            aria-expanded={!isCollapsed}
            onClick={handleToggle}
            className={cn(
              'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1 rounded-md border px-2 py-1 max-lg:min-h-11 max-lg:min-w-11 max-lg:px-3 font-mono text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              isCollapsed
                ? 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/15'
                : 'border-transparent bg-transparent text-muted-foreground hover:border-border/70 hover:bg-muted/75 hover:text-foreground',
            )}
          >
            <span>{isCollapsed ? 'Show' : 'Hide'}</span>
            <ChevronUp
              className={cn(
                'size-3.5 shrink-0 transition-transform duration-200 ease-out',
                isCollapsed && 'rotate-180',
              )}
              aria-hidden="true"
            />
          </button>
        </>
      )}
    </div>
  );
}
