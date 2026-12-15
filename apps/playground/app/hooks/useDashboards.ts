/**
 * Dashboard source resolution + catalog for the /dashboard/* namespace.
 *
 * A dashboard at /dashboard/:slug resolves to one of two sources:
 *  - vault: an editable note typed 'dashboard' (sourceId 'dashboards') with
 *    a matching `slug:` — edits write back through journalNotes.update.
 *    Discovery uses the canonical dashboard Note kind.
 *  - prebuilt: a read-only seed from the seeded corpus
 *    (markdown/dashboards/**, via the seed-content seam); a "Clone to
 *    vault" action turns it into an editable vault note.
 *
 * `useDashboardList` merges both into the L2 nav list (vault dashboards
 * first, then prebuilts; a vault clone shadows its prebuilt by slug).
 */
import { useEffect, useState } from 'react'
import { storageService } from '@/services/storage'
import { parseFrontmatter } from '@/lib/frontmatter'
import { buildDashboardSeeds, type DashboardSeed } from '../lib/dashboardSeeds'
import { subscribeDashboardsChanged } from '../services/dashboardEvents'
import { subscribeSeedInvalidations } from '@/services/content/seedContent'

export interface DashboardSource {
  slug: string
  title: string
  rawContent: string
  /** Vault notes are editable; prebuilt dashboards render read-only until cloned. */
  editable: boolean
  /** Vault note id — present so edits and the clone target resolve back. */
  noteId?: string
}

export interface DashboardListItem {
  slug: string
  title: string
  editable: boolean
}

export interface VaultDashboard {
  noteId: string
  slug: string
  title: string
  rawContent: string
}

export interface DashboardNoteLike {
  id: string
  rawContent: string
  seedOrigin?: string
  sourcePath?: string
}

export function partitionDashboardNotes(
  raws: readonly DashboardNoteLike[],
): { vault: VaultDashboard[]; prebuilt: DashboardSeed[] } {
  const vault: VaultDashboard[] = []
  const seedFiles: Record<string, string> = {}

  for (const note of raws) {
    if (note.seedOrigin === 'seed') {
      if (note.sourcePath?.startsWith('markdown/dashboards/')) {
        seedFiles[note.sourcePath] = note.rawContent
      }
      continue
    }
    const { meta } = parseFrontmatter(note.rawContent)
    if (meta['dashboard'] !== 'true') continue
    const slug = typeof meta.slug === 'string' && meta.slug ? meta.slug : null
    if (!slug) continue // a dashboard without a slug isn't route-addressable
    const title = typeof meta.title === 'string' && meta.title ? meta.title : slug
    vault.push({ noteId: note.id, slug, title, rawContent: note.rawContent })
  }

  return { vault, prebuilt: buildDashboardSeeds(seedFiles) }
}

function sameDashboardSource(a: DashboardSource | null, b: DashboardSource | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.slug === b.slug &&
    a.title === b.title &&
    a.editable === b.editable &&
    a.noteId === b.noteId &&
    a.rawContent === b.rawContent
  )
}

/** Resolve a single dashboard by slug — vault (editable) shadows prebuilt. */
export function useDashboardSource(
  slug: string | undefined,
  refreshKey?: number,
): {
  source: DashboardSource | null
  loading: boolean
} {
  const [source, setSource] = useState<DashboardSource | null>(null)
  const [loading, setLoading] = useState<boolean>(() => Boolean(slug))
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const bump = () => setVersion((v) => v + 1)
    const unsubDash = subscribeDashboardsChanged(bump)
    const unsubSeed = subscribeSeedInvalidations(bump)
    return () => {
      unsubDash()
      unsubSeed()
    }
  }, [])

  useEffect(() => {
    if (!slug) {
      setSource(null)
      setLoading(false)
      return
    }
    let cancelled = false
    const commitSource = (next: DashboardSource | null) => {
      setSource((prev) => (sameDashboardSource(prev, next) ? prev : next))
    }
    setSource((prev) => (prev && prev.slug === slug ? prev : null))
    setLoading((prevLoading) => {
      if (refreshKey !== undefined && refreshKey > 0) return true
      return prevLoading || true
    })
    storageService
      .getNotesByType('dashboard')
      .then((rawDashboardNotes) => {
        if (cancelled) return
        const { vault, prebuilt } = partitionDashboardNotes(rawDashboardNotes)
        const vaultMatch = vault.find((d) => d.slug === slug)
        if (vaultMatch) {
          commitSource({
            slug,
            title: vaultMatch.title,
            rawContent: vaultMatch.rawContent,
            editable: true,
            noteId: vaultMatch.noteId,
          })
          return
        }
        const seedMatch = prebuilt.find((s) => s.slug === slug)
        if (seedMatch) {
          commitSource({
            slug: seedMatch.slug,
            title: seedMatch.title,
            rawContent: seedMatch.rawContent,
            editable: false,
          })
          return
        }
        commitSource(null)
      })
      .catch(() => {
        if (!cancelled) commitSource(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [slug, refreshKey, version])

  return { source, loading }
}

/** Every addressable dashboard — vault clones first, then unread prebuilts. */
export function useDashboardList(): { items: DashboardListItem[]; loading: boolean } {
  const [items, setItems] = useState<DashboardListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const bump = () => setVersion((v) => v + 1)
    const unsubDash = subscribeDashboardsChanged(bump)
    const unsubSeed = subscribeSeedInvalidations(bump)
    return () => {
      unsubDash()
      unsubSeed()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    storageService
      .getNotesByType('dashboard')
      .then((rawDashboardNotes) => {
        if (cancelled) return
        const { vault, prebuilt } = partitionDashboardNotes(rawDashboardNotes)
        const vaultSlugs = new Set(vault.map((d) => d.slug))
        const merged: DashboardListItem[] = [
          ...vault.map((d) => ({ slug: d.slug, title: d.title, editable: true })),
          ...prebuilt
            .filter((s) => !vaultSlugs.has(s.slug))
            .map((s) => ({
              slug: s.slug,
              title: s.title,
              editable: false,
            })),
        ]
        setItems(merged)
      })
      .catch(() => {
        if (!cancelled) setItems([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [version])

  return { items, loading }
}
