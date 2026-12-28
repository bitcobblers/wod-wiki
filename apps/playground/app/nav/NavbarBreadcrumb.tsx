/**
 * NavbarBreadcrumb — the L1 › page-identity breadcrumb in the top navbar.
 *
 * On mobile (`< sm`) the breadcrumb is the only page identity (the page header
 * is hidden below lg), so when a distinct L2 title is present the L1 crumb
 * compacts to a back-chevron (still navigates to the L1 route and keeps its
 * accessible name via aria-label), freeing width for the untruncated page
 * title. On `sm+` the full `Analyze › Recovery & Readiness` trail renders.
 */
import type { ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import type { NavItem } from './navTypes'

interface NavbarBreadcrumbProps {
  activeL1: NavItem | null
  crumbTitle: string
  /** Navigates to the L1 route (react-router navigate). */
  onNavigate: (to: string) => void
  /** Optional contextual override for the L1 back destination (e.g. /dashboards on dashboard sub-views). */
  backTo?: string
  canvasTitleAccessory?: ReactNode
}

export function NavbarBreadcrumb({ activeL1, crumbTitle, onNavigate, backTo, canvasTitleAccessory }: NavbarBreadcrumbProps) {
  const hasSubCrumb = Boolean(
    activeL1 && crumbTitle && crumbTitle.toLowerCase() !== activeL1.label.toLowerCase(),
  )

  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-0.5 sm:gap-1 text-sm">
      {activeL1 && (
        <button
          type="button"
          aria-current={
            !crumbTitle || crumbTitle.toLowerCase() === activeL1.label.toLowerCase() ? 'page' : undefined
          }
          aria-label={hasSubCrumb ? activeL1.label : undefined}
          onClick={() => {
            if (backTo) onNavigate(backTo)
            else if (activeL1?.action?.type === 'route') onNavigate(activeL1.action.to)
          }}
          className="min-h-11 min-w-8 sm:min-w-11 inline-flex items-center justify-center rounded-lg px-0.5 sm:px-1.5 shrink-0 text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-colors motion-reduce:transition-none"
        >
          <ChevronLeft className="size-4 sm:hidden" aria-hidden="true" />
          <span className={hasSubCrumb ? 'hidden sm:inline' : undefined}>{activeL1.label}</span>
        </button>
      )}
      {activeL1 && !!crumbTitle && crumbTitle.toLowerCase() !== activeL1.label.toLowerCase() && (
        <span aria-hidden="true" className="hidden sm:inline text-muted-foreground/50 shrink-0">›</span>
      )}
      {crumbTitle && crumbTitle.toLowerCase() !== activeL1?.label.toLowerCase() && (
        <span
          aria-current="page"
          className="min-w-0 flex-1 line-clamp-2 break-words leading-tight sm:line-clamp-none sm:truncate sm:leading-normal text-[13px] sm:text-sm font-semibold text-foreground"
        >
          {crumbTitle}
        </span>
      )}
      {canvasTitleAccessory}
    </nav>
  )
}
