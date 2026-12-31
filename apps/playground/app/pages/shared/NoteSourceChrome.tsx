import type { ReactNode } from 'react'
import { GitFork } from 'lucide-react'
import type { MenuLink, MenuSpec } from '../../nav/menuModel'

export interface NoteSourceSplitButtonProps {
  /** The source publication pill (usually <PublicationPill … />). */
  sourcePill: ReactNode
  /** Click handler for the attached Fork segment. */
  onFork: () => void
}

/**
 * Compact source + Fork split button sized for StickyPageHeader's `.sph-actions`
 * dock (34px controls, right beside Chromecast). Keeps provenance actions out
 * of the editor body so workout content starts immediately below the header.
 */
export function NoteSourceSplitButton({ sourcePill, onFork }: NoteSourceSplitButtonProps) {
  return (
    <div className="inline-flex shrink-0 items-center [&_[data-testid=publication-pill]]:h-[34px] [&_[data-testid=publication-pill]]:w-[34px] [&_[data-testid=publication-pill]]:rounded-r-none [&_[data-testid=publication-pill]]:p-0 [&_[data-testid=publication-pill-details]]:inline-flex">
      {sourcePill}
      <button
        type="button"
        onClick={onFork}
        aria-label="Fork to My Notes"
        title="Fork to My Notes"
        className="relative -ml-px inline-flex h-[34px] w-[34px] cursor-pointer items-center justify-center rounded-r-full rounded-l-none border border-primary bg-primary p-0 text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
      >
        <GitFork className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  )
}

export interface ProvenanceLinkItem {
  id: string
  label: string
  to?: string
  onSelect?: () => void
  badge?: string
}

/** Builds the `Provenance` section appended to L3 Connections via NoteContextNav. */
export function buildProvenanceSection(items: readonly ProvenanceLinkItem[]): MenuSpec {
  const entries: MenuLink[] = items.map((item) => ({
    kind: 'link',
    id: `note-provenance:${item.id}`,
    label: item.label,
    ...(item.to ? { to: item.to } : {}),
    ...(item.onSelect ? { onSelect: item.onSelect } : {}),
    ...(item.badge ? { badge: item.badge } : {}),
  }))
  return entries.length > 0
    ? [{ kind: 'section', id: 'note-provenance', label: 'Provenance', entries }]
    : []
}
