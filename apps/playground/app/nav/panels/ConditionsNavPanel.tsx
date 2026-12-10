/**
 * ConditionsNavPanel — the shared L2 panel for the list routes
 * (/notebooks /notes /feeds /pages /efforts /equipment /sessions) and,
 * via NotebookZonePanel, the journal (/journal, /day/:date) and
 * playgrounds (/playgrounds, /playground/:id) views inside the notebooks
 * zone — one route-keyed panel per view.
 *
 * Navigation and discovery only: chrome rows (landing row,
 * Custom row with save/clear, saved shortcuts, page actions) plus a Recent
 * section linking the committed results of the CURRENT route+query. L2 never
 * renders where-clause filters — those moved to the L3 stream controls
 * (StreamControlsNav ▸ FacetProperties, via the rail, the header ⋯ dropdown
 * and the mobile thumb ⋯ sheet).
 *
 * Grouping presets ("Arrange by …", "All time") ride the CURRENT query as
 * their base — never the profile default — and page actions (Feeds, the
 * landing row) stay plain routes.
 */

import { useEffect, useState, type SyntheticEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { Location } from 'react-router-dom'
import { BookmarkPlus, Check, ChevronDown, ChevronUp, Pencil, Plus, Save, Trash2, X } from 'lucide-react'

import { parseQuery } from '@bitcobblers/wod-wiki-wql'
import { resolveQueryDraft } from '@bitcobblers/wod-wiki-ui'

import { SidebarItem, SidebarLabel, SidebarSection, SidebarHeading } from '@/components/organisms/layout/Sidebar'
import { TEST_IDS } from '@/lib/testIds'

import { useAppliedRouteWqlConfig } from '../../lib/routeWqlConfig'
import {
  ALL_SHORTCUT_ID,
  SHORTCUT_ICONS,
  matchShortcut,
  normalizeShortcutLayout,
  resolveRouteShortcuts,
  shortcutMatches,
  useBuiltinRouteShortcuts,
  useRouteShortcuts,
  writeRouteShortcuts,
  type ShortcutMatchContext,
  type WqlShortcut,
} from '../../lib/routeWqlShortcuts'
import { readViewSettings, type LayoutMode } from '../../lib/viewSettingsStorage'
import {
  LAYOUT_LABEL,
  LayoutIcon,
  resolveAvailableLayouts,
} from '../../views/stream/layoutMeta'
import type { StreamProfile } from '../../views/stream/streamProfile'
import { useStreamResults } from '../../views/stream/streamResults'
import { entryOpenHref } from '../../lib/entryActions'

import type { NavItem, NavPanelProps } from '../navTypes'
import { executeNavAction } from '../navTypes'
import { useCloseNavigationDrawer } from '../NavigationDrawerContext'
import { navigateToQuery } from './FacetProperties'

export interface ConditionsPanelSpec {
  /** Landing ("All …") row label and route. */
  landingLabel: string
  icon: NavItem['icon']
  route: string
  profile: StreamProfile
  /** Plain page actions after the presets (e.g. Orphaned notes). */
  extraChildren?: NavItem[]
  /** Whole zone route family (drives landing-row + L1 activation). */
  familyActive: (loc: Location) => boolean
  /** Omit the redundant landing row when an enclosing L2 zone switcher already owns the base route link. */
  hideLandingRow?: boolean
  /** Collapse saved views beyond this count into a calm disclosure (default 5). */
  collapseAfter?: number
}

const urlQuery = (loc: Location): string => new URLSearchParams(loc.search).get('q') ?? ''

/** Deterministic cap on the L2 Recent links — the committed run's head rows (compact 5). */
export const RECENT_RESULTS_LIMIT = 5

// WW-033: lightweight LRU of deep-link visits (`/notebook/:slug`,
// `/note/:id`, `/effort/:slug`, `/equipment/:slug`, `/dashboard/:slug`,
// `/feed/:slug`) — Recent promotes the entries the athlete actually opened,
// falling back to the run's order for the rest.
const RECENT_VISITS_KEY = 'wodwiki.recentVisitedHrefs:v1'
const RECENT_VISITS_CAP = 20
const VISITED_HREF_PATTERNS = [
  /^\/notebook\//,
  /^\/note\//,
  /^\/effort\//,
  /^\/equipment\//,
  /^\/dashboard\//,
  /^\/feed\//,
]

export function recordRecentVisit(pathname: string): void {
  if (!VISITED_HREF_PATTERNS.some((pattern) => pattern.test(pathname))) return
  try {
    const previous = readRecentVisits()
    const next = [pathname, ...previous.filter((href) => href !== pathname)].slice(0, RECENT_VISITS_CAP)
    localStorage.setItem(RECENT_VISITS_KEY, JSON.stringify(next))
  } catch {
    // Storage unavailable/corrupt — visit tracking stays best-effort.
  }
}

export function removeRecentVisit(pathname: string): void {
  try {
    const previous = readRecentVisits()
    const next = previous.filter((href) => href !== pathname)
    if (next.length !== previous.length) {
      localStorage.setItem(RECENT_VISITS_KEY, JSON.stringify(next))
    }
  } catch {
    // Storage unavailable/corrupt — visit tracking stays best-effort.
  }
}

function readRecentVisits(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(RECENT_VISITS_KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((href): href is string => typeof href === 'string') : []
  } catch {
    return []
  }
}

interface InlineEditorDraft {
  mode: 'create' | 'edit'
  targetId?: string
  label: string
  icon: string
  wql: string
  layout?: LayoutMode
  fixedRoute?: string
}

export function createConditionsNavPanel(spec: ConditionsPanelSpec) {
  return function ConditionsNavPanel(_props: NavPanelProps | Record<string, unknown>) {
    const location = useLocation()
    const navigate = useNavigate()
    // The Route-Default overlay resolves LIVE, so the panel and the view
    // agree on the fallback — and a save in the page's own query settings
    // is reflected here without a reload.
    const profile = useAppliedRouteWqlConfig(spec.profile)
    const availableLayouts = resolveAvailableLayouts(
      profile as { availableLayouts?: readonly LayoutMode[]; calendarCapable?: boolean },
    )
    const rawUrlLayout = new URLSearchParams(location.search).get('layout')
    const normalizedUrlLayout = normalizeShortcutLayout(rawUrlLayout)
    const urlLayoutParam =
      normalizedUrlLayout && availableLayouts.includes(normalizedUrlLayout)
        ? normalizedUrlLayout
        : null
    const persistedLayout = readViewSettings(
      profile.route,
      profile.level,
      undefined,
      profile.defaultLayout,
    ).layout
    const activeLayout: LayoutMode =
      urlLayoutParam ??
      (availableLayouts.includes(persistedLayout)
        ? persistedLayout
        : (profile.defaultLayout ?? availableLayouts[0] ?? 'cards'))

    const rawQ = urlQuery(location)
    const effectiveQuery = rawQ && !parseQuery(rawQ).error ? rawQ : profile.defaultWql

    const apply = (wql: string, layout?: LayoutMode | null) =>
      navigateToQuery(location, navigate, wql, {
        targetRoute: spec.route,
        layout,
      })
    // Full-query shortcuts (landing row, grouping presets, page actions)
    // replace the whole query/page — the drawer closes after navigating.
    // Facet edits and inline saved-link management keep it open.
    const closeNavigationDrawer = useCloseNavigationDrawer()

    // Recent — the committed run for THIS route+query (both must match, so a
    // previous page's or a superseded draft's results never appear). The
    // facets' pending-stale display is deliberately not mirrored here: links
    // are discovery, they hide until a matching run commits. No query
    // execution — the panel subscribes to the view's published snapshot.
    const published = useStreamResults()
    const candidateRecentEntries =
      published && published.pathname === location.pathname && published.query === effectiveQuery
        ? published.entries
        : []
    // WW-033: sort the full committed entry list by the athlete's visit LRU
    // BEFORE slicing to RECENT_RESULTS_LIMIT so a visited notebook beyond
    // index 7 (after the 8 built-in notebooks) rises to the front of Recent.
    const visitedRank = new Map(readRecentVisits().map((href, index) => [href, index]))
    const recentEntries = [...candidateRecentEntries]
      .sort((a, b) => {
        const rankA = visitedRank.get(entryOpenHref(a))
        const rankB = visitedRank.get(entryOpenHref(b))
        if (rankA !== undefined && rankB !== undefined) return rankA - rankB
        if (rankA !== undefined) return -1
        if (rankB !== undefined) return 1
        return 0
      })
      .slice(0, RECENT_RESULTS_LIMIT)
    useEffect(() => {
      recordRecentVisit(location.pathname)
    }, [location.pathname])

    // Saved shortcuts (routeWqlShortcuts): the built-in library-group links
    // (landing, Feeds route action) plus the user's saved full-WQL links
    // (grouping `by {}` is simply part of a saved query — the per-section
    // Group-by checkbox owns ad-hoc grouping edits). Matching is full-query
    // and permutation-insensitive on WHERE items / group dimensions, so a
    // base All link never matches a custom filter and an unmatched query is
    // the Custom row above the Create action. Writes elsewhere (WQL line,
    // Settings) land here live via useRouteShortcuts.
    const shortcuts = useRouteShortcuts(spec.route)
    const builtins = useBuiltinRouteShortcuts(spec.route)
    const matchCtx: ShortcutMatchContext = {
      pathname: location.pathname,
      query: urlQuery(location),
      layout: activeLayout,
      hasExplicitUrlLayout: Boolean(urlLayoutParam),
    }
    const allShortcut = shortcuts.find(s => s.id === ALL_SHORTCUT_ID) ?? null
    const userShortcuts = shortcuts.filter(s => s.to === undefined && s.id !== ALL_SHORTCUT_ID)
    const landingWql = allShortcut?.wql ?? ''
    const landingLabel = allShortcut?.label ?? spec.landingLabel
    const LandingIcon = allShortcut ? SHORTCUT_ICONS[allShortcut.icon]! : spec.icon
    const anyExtraChildActive = Boolean(spec.extraChildren?.some(child => child.isActive?.(location)))
    const customQuery =
      matchCtx.query &&
      !anyExtraChildActive &&
      !parseQuery(matchCtx.query).error &&
      !shortcuts.some(s => shortcutMatches(s, matchCtx))
        ? effectiveQuery
        : null

    const [manageMode, setManageMode] = useState(false)
    const [editorDraft, setEditorDraft] = useState<InlineEditorDraft | null>(null)
    const [storageError, setStorageError] = useState<string | null>(null)
    const [statusAnnouncement, setStatusAnnouncement] = useState('')

    const openCreateEditor = (seedWql: string) => {
      setStorageError(null)
      setEditorDraft({
        mode: 'create',
        label: '',
        icon: 'bookmark',
        wql: seedWql,
        layout: urlLayoutParam ?? undefined,
      })
    }

    const openEditShortcut = (s: WqlShortcut) => {
      setStorageError(null)
      setEditorDraft({
        mode: 'edit',
        targetId: s.id,
        label: s.label,
        icon: s.icon,
        wql: s.wql,
        layout: s.layout,
        fixedRoute: s.to,
      })
    }

    const handleQuickSaveLayout = async (shortcut: WqlShortcut) => {
      const current = resolveRouteShortcuts(spec.route, undefined, builtins)
      const exists = current.some(s => s.id === shortcut.id)
      const updated: WqlShortcut = { ...shortcut, layout: activeLayout }
      const nextList = exists
        ? current.map(s => (s.id === shortcut.id ? updated : s))
        : [updated, ...current]
      if (!(await writeRouteShortcuts(spec.route, nextList))) {
        setStorageError('Couldn\u2019t save — storage is unavailable.')
        return
      }
      setStorageError(null)
      setStatusAnnouncement(`Saved ${LAYOUT_LABEL[activeLayout]} layout to ${shortcut.label}`)
    }

    const handleReorder = async (shortcutId: string, direction: -1 | 1) => {
      const current = resolveRouteShortcuts(spec.route, undefined, builtins)
      const plainIdx = userShortcuts.findIndex(s => s.id === shortcutId)
      const swapIdx = plainIdx + direction
      if (plainIdx < 0 || swapIdx < 0 || swapIdx >= userShortcuts.length) return
      const aId = userShortcuts[plainIdx]!.id
      const bId = userShortcuts[swapIdx]!.id
      const fullA = current.findIndex(s => s.id === aId)
      const fullB = current.findIndex(s => s.id === bId)
      if (fullA < 0 || fullB < 0) return
      const next = [...current]
      const temp = next[fullA]!
      next[fullA] = next[fullB]!
      next[fullB] = temp
      await writeRouteShortcuts(spec.route, next)
    }

    const handleDeleteShortcut = async (shortcut: WqlShortcut) => {
      if (shortcut.id === ALL_SHORTCUT_ID || shortcut.to) return
      const wasActive = shortcutMatches(shortcut, matchCtx)
      const current = resolveRouteShortcuts(spec.route, undefined, builtins)
      const next = current.filter(s => s.id !== shortcut.id)
      if (await writeRouteShortcuts(spec.route, next)) {
        if (editorDraft?.targetId === shortcut.id) {
          setEditorDraft(null)
        }
        if (wasActive) {
          apply(landingWql, allShortcut?.layout ?? null)
        }
      }
    }

    const trimmedLabel = editorDraft?.label.trim() ?? ''
    const trimmedWql = editorDraft?.wql.trim() ?? ''
    const isLandingEdit = editorDraft?.mode === 'edit' && editorDraft.targetId === ALL_SHORTCUT_ID
    const isFixedRouteEdit = Boolean(editorDraft?.fixedRoute)
    const queryRequired = !isLandingEdit && !isFixedRouteEdit
    const wqlError =
      !isFixedRouteEdit && trimmedWql ? (resolveQueryDraft(trimmedWql).error ?? null) : null
    const canSaveDraft =
      Boolean(editorDraft) &&
      trimmedLabel.length > 0 &&
      (!queryRequired || trimmedWql.length > 0) &&
      !wqlError

    const handleSaveDraft = async (event: SyntheticEvent<HTMLFormElement>) => {
      event.preventDefault()
      if (!editorDraft || !canSaveDraft) return
      const current = resolveRouteShortcuts(spec.route, undefined, builtins)
      const existing = editorDraft.targetId
        ? current.find(s => s.id === editorDraft.targetId) ?? null
        : null
      const wasActive = existing ? shortcutMatches(existing, matchCtx) : false
      const nextItem: WqlShortcut = {
        id: existing?.id ?? crypto.randomUUID(),
        label: trimmedLabel,
        icon: editorDraft.icon,
        wql: isFixedRouteEdit ? (existing?.wql ?? '') : trimmedWql,
        ...(existing?.to ? { to: existing.to } : {}),
        ...(!isFixedRouteEdit && editorDraft.layout ? { layout: editorDraft.layout } : {}),
      }
      const nextList = existing
        ? current.map(s => (s.id === existing.id ? nextItem : s))
        : [...current, nextItem]
      if (!(await writeRouteShortcuts(spec.route, nextList))) {
        setStorageError('Couldn\u2019t save — storage is unavailable.')
        return
      }
      setStorageError(null)
      setEditorDraft(null)
      if (existing && wasActive && !nextItem.to) {
        apply(nextItem.wql, nextItem.layout ?? null)
      } else if (!existing && (nextItem.wql !== effectiveQuery || nextItem.layout)) {
        apply(nextItem.wql, nextItem.layout ?? null)
      }
    }

    const renderInlineEditor = () => {
      if (!editorDraft) return null
      return (
        <form
          onSubmit={handleSaveDraft}
          data-testid="conditions-nav-inline-editor"
          className="my-1.5 flex flex-col gap-2 rounded-lg border border-border bg-card p-2.5 shadow-xs"
          noValidate
        >
          <div className="space-y-1">
            <label
              htmlFor="conditions-inline-shortcut-label"
              className="block text-[11px] font-semibold text-muted-foreground"
            >
              Label
            </label>
            <input
              id="conditions-inline-shortcut-label"
              type="text"
              value={editorDraft.label}
              onChange={e => setEditorDraft(prev => (prev ? { ...prev, label: e.target.value } : prev))}
              placeholder="e.g. Strength this month"
              aria-label="Shortcut label"
              data-testid="conditions-nav-editor-label"
              autoFocus
              className="w-full max-lg:min-h-11 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary/40"
            />
          </div>

          {!isFixedRouteEdit && (
            <div className="space-y-1">
              <label
                htmlFor="conditions-inline-shortcut-wql"
                className="block text-[11px] font-semibold text-muted-foreground"
              >
                Query (WQL)
              </label>
              <textarea
                id="conditions-inline-shortcut-wql"
                rows={2}
                value={editorDraft.wql}
                onChange={e => setEditorDraft(prev => (prev ? { ...prev, wql: e.target.value } : prev))}
                placeholder={queryRequired ? ':note{...}' : 'Empty — plain route landing'}
                aria-label="Shortcut query"
                data-testid="conditions-nav-editor-wql"
                aria-invalid={wqlError ? true : undefined}
                className="w-full max-lg:min-h-11 rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground focus:outline-none focus:ring-1 focus:ring-primary/40"
              />
              {wqlError && (
                <p
                  role="alert"
                  data-testid="conditions-nav-editor-error"
                  className="text-[11px] text-destructive"
                >
                  Couldn&apos;t parse — {wqlError}
                </p>
              )}
            </div>
          )}

          {!isFixedRouteEdit && (
            <fieldset className="space-y-1">
              <legend className="text-[11px] font-semibold text-muted-foreground">Layout</legend>
              <div
                role="radiogroup"
                aria-label="View layout"
                className="flex flex-wrap gap-1"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={editorDraft.layout === undefined}
                  data-testid={TEST_IDS.CONDITIONS_NAV_EDITOR_LAYOUT_DEFAULT}
                  onClick={() => setEditorDraft(prev => (prev ? { ...prev, layout: undefined } : prev))}
                  className={
                    editorDraft.layout === undefined
                      ? 'inline-flex items-center gap-1 rounded-md border border-primary bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary max-lg:min-h-11'
                      : 'inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground max-lg:min-h-11'
                  }
                >
                  <span>Default</span>
                </button>
                {availableLayouts.map((mode) => {
                  const selected = editorDraft.layout === mode
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`conditions-nav-editor-layout-${mode}`}
                      onClick={() => setEditorDraft(prev => (prev ? { ...prev, layout: mode } : prev))}
                      className={
                        selected
                          ? 'inline-flex items-center gap-1 rounded-md border border-primary bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary max-lg:min-h-11'
                          : 'inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground max-lg:min-h-11'
                      }
                    >
                      <LayoutIcon mode={mode} className="size-3 shrink-0" />
                      <span>{LAYOUT_LABEL[mode]}</span>
                    </button>
                  )
                })}
              </div>
            </fieldset>
          )}

          <fieldset className="space-y-1">
            <legend className="text-[11px] font-semibold text-muted-foreground">Icon</legend>
            <div className="flex flex-wrap gap-1">
              {Object.entries(SHORTCUT_ICONS).map(([name, Icon]) => (
                <button
                  key={name}
                  type="button"
                  title={name}
                  aria-label={`Icon ${name}`}
                  aria-pressed={editorDraft.icon === name}
                  data-testid={`conditions-nav-editor-icon-${name}`}
                  onClick={() => setEditorDraft(prev => (prev ? { ...prev, icon: name } : prev))}
                  className={
                    editorDraft.icon === name
                      ? 'grid size-7 max-lg:min-h-11 max-lg:min-w-11 place-items-center rounded-md border border-primary bg-primary/10 text-primary'
                      : 'grid size-7 max-lg:min-h-11 max-lg:min-w-11 place-items-center rounded-md border border-border text-muted-foreground hover:text-foreground'
                  }
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                </button>
              ))}
            </div>
          </fieldset>

          {storageError && (
            <p role="alert" className="text-[11px] text-destructive">
              {storageError}
            </p>
          )}

          <div className="flex items-center justify-end gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => {
                setEditorDraft(null)
                setStorageError(null)
              }}
              data-testid="conditions-nav-editor-cancel"
              className="max-lg:min-h-11 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSaveDraft}
              data-testid="conditions-nav-editor-save"
              className="max-lg:min-h-11 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              Save
            </button>
          </div>
        </form>
      )
    }

    const resolvedLandingShortcut: WqlShortcut = allShortcut ?? {
      id: ALL_SHORTCUT_ID,
      label: spec.landingLabel,
      icon: 'bookmark',
      wql: '',
    }

    // Full-bleed over the SidebarBody gutter: sections span the whole L2
    // view; shortcuts rows and the Recent list re-inset rows.
    const collapseThreshold = spec.collapseAfter ?? 5
    const shouldCollapseOverflow = userShortcuts.length > collapseThreshold
    const primaryShortcuts = shouldCollapseOverflow
      ? userShortcuts.slice(0, collapseThreshold)
      : userShortcuts
    const overflowShortcuts = shouldCollapseOverflow
      ? userShortcuts.slice(collapseThreshold)
      : []
    const activeInOverflow = overflowShortcuts.some(s => matchShortcut(s, matchCtx) !== 'none')

    const renderShortcutRow = (s: WqlShortcut) => {
      const Icon = SHORTCUT_ICONS[s.icon]!
      const match = matchShortcut(s, matchCtx)
      const isCurrent = match !== 'none'
      const isDirty = match === 'layout-dirty'
      const rowItem = (
        <SidebarItem
          key={isDirty ? undefined : `shortcut-${s.id}`}
          className={isDirty ? 'min-w-0 flex-1' : undefined}
          onClick={() => {
            apply(s.wql, s.layout ?? null)
            closeNavigationDrawer()
          }}
          current={isCurrent}
          aria-label={s.layout ? `${s.label} (${LAYOUT_LABEL[s.layout]} view)` : undefined}
          title={s.layout ? `${s.label} · ${LAYOUT_LABEL[s.layout]}` : undefined}
          data-testid={`nav-shortcut-${s.id}`}
        >
          <Icon data-slot="icon" />
          <SidebarLabel>{s.label}</SidebarLabel>
          {!isDirty && s.layout && (
            <LayoutIcon
              mode={s.layout}
              className="ml-auto size-3.5 shrink-0 text-muted-foreground/60 group-hover:text-muted-foreground"
            />
          )}
        </SidebarItem>
      )
      return isDirty ? (
        <div key={`shortcut-${s.id}`} className="flex items-center gap-1">
          {rowItem}
          <button
            type="button"
            onClick={() => void handleQuickSaveLayout(s)}
            aria-label={`Update ${s.label} to ${LAYOUT_LABEL[activeLayout]} layout`}
            title={`Save ${LAYOUT_LABEL[activeLayout]} layout to ${s.label}`}
            data-testid={TEST_IDS.CONDITIONS_NAV_SHORTCUT_SAVE_LAYOUT}
            className="grid size-7 max-lg:min-h-11 max-lg:min-w-11 shrink-0 place-items-center rounded-md text-primary transition-colors hover:bg-primary/10"
          >
            <Save className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : (
        rowItem
      )
    }

    return (
      <div className="-mx-4 flex flex-col gap-1 py-2" data-testid="conditions-nav-panel">
        <SidebarSection className="px-4">
          <div className="mb-1 flex items-center justify-between gap-1 px-2 min-w-0">
            <span className="text-xs font-medium text-muted-foreground whitespace-nowrap shrink-0">
              Saved views
            </span>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => openCreateEditor(customQuery ?? effectiveQuery)}
                aria-label="Add saved link"
                title="Add saved link"
                data-testid="conditions-nav-shortcut-add"
                className="grid size-7 max-lg:min-h-11 max-lg:min-w-11 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setManageMode(prev => {
                    const next = !prev
                    if (!next) {
                      setEditorDraft(null)
                      setStorageError(null)
                    }
                    return next
                  })
                }}
                aria-label={manageMode ? 'Done editing saved views' : 'Edit saved views'}
                aria-pressed={manageMode}
                title={manageMode ? 'Done editing saved views' : 'Reorder or remove saved views'}
                data-testid="conditions-nav-edit-toggle"
                className={`inline-flex h-7 max-lg:min-h-11 items-center gap-1 rounded-md px-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  manageMode
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                }`}
              >
                {manageMode ? (
                  <Check className="size-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Pencil className="size-3 shrink-0" aria-hidden="true" />
                )}
                <span>{manageMode ? 'Done' : 'Edit saved views'}</span>
              </button>
            </div>
          </div>

          {editorDraft?.mode === 'create' && renderInlineEditor()}

          {manageMode ? (
            <div className="flex flex-col gap-1" data-testid="conditions-nav-manage-list">
              <div className="flex flex-col">
                <div className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-foreground">
                  {LandingIcon && <LandingIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                  <span className="min-w-0 flex-1 truncate text-xs font-medium">{landingLabel}</span>
                  {resolvedLandingShortcut.layout && (
                    <LayoutIcon
                      mode={resolvedLandingShortcut.layout}
                      className="size-3.5 shrink-0 text-muted-foreground/60"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => openEditShortcut(resolvedLandingShortcut)}
                    aria-label={`Edit ${landingLabel}`}
                    title={`Edit ${landingLabel}`}
                    data-testid={`conditions-nav-shortcut-edit-${ALL_SHORTCUT_ID}`}
                    className="grid size-7 max-lg:min-h-11 max-lg:min-w-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
                {editorDraft?.mode === 'edit' && editorDraft.targetId === ALL_SHORTCUT_ID && renderInlineEditor()}
              </div>

              {userShortcuts.map((s, idx) => {
                const Icon = SHORTCUT_ICONS[s.icon]!
                return (
                  <div key={`manage-${s.id}`} className="flex flex-col">
                    <div
                      className="flex items-center gap-0.5 rounded-lg px-2 py-1 text-sm text-foreground"
                      data-testid={`conditions-nav-manage-row-${s.id}`}
                    >
                      <Icon className="mr-1.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-xs font-medium">{s.label}</span>
                      {s.layout && (
                        <LayoutIcon
                          mode={s.layout}
                          className="mr-0.5 size-3.5 shrink-0 text-muted-foreground/60"
                        />
                      )}
                      {userShortcuts.length > 1 && (
                        <>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => void handleReorder(s.id, -1)}
                            aria-label={`Move ${s.label} up`}
                            title="Move up"
                            data-testid={`conditions-nav-shortcut-up-${s.id}`}
                            className="grid size-7 max-lg:min-h-11 max-lg:min-w-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground disabled:opacity-30"
                          >
                            <ChevronUp className="size-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === userShortcuts.length - 1}
                            onClick={() => void handleReorder(s.id, 1)}
                            aria-label={`Move ${s.label} down`}
                            title="Move down"
                            data-testid={`conditions-nav-shortcut-down-${s.id}`}
                            className="grid size-7 max-lg:min-h-11 max-lg:min-w-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground disabled:opacity-30"
                          >
                            <ChevronDown className="size-3.5" aria-hidden="true" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditShortcut(s)}
                        aria-label={`Edit ${s.label}`}
                        title={`Edit ${s.label}`}
                        data-testid={`conditions-nav-shortcut-edit-${s.id}`}
                        className="grid size-7 max-lg:min-h-11 max-lg:min-w-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteShortcut(s)}
                        aria-label={`Delete ${s.label}`}
                        title={`Delete ${s.label}`}
                        data-testid={`conditions-nav-shortcut-delete-${s.id}`}
                        className="grid size-7 max-lg:min-h-11 max-lg:min-w-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    {editorDraft?.mode === 'edit' && editorDraft.targetId === s.id && renderInlineEditor()}
                  </div>
                )
              })}
            </div>
          ) : (
            <>
              {customQuery ? (
                <div className="flex items-center gap-1" data-testid="conditions-nav-custom">
                  <SidebarItem
                    current
                    className="min-w-0 flex-1"
                    title={customQuery}
                    aria-label={`Custom query: ${customQuery}`}
                    onClick={() => {
                      apply(customQuery)
                      closeNavigationDrawer()
                    }}
                  >
                    {LandingIcon && <LandingIcon data-slot="icon" />}
                    <SidebarLabel>Custom</SidebarLabel>
                  </SidebarItem>
                  <button
                    type="button"
                    onClick={() => openCreateEditor(customQuery)}
                    aria-label="Save shortcut"
                    title="Save shortcut"
                    data-testid="conditions-nav-custom-save"
                    className="grid size-8 max-lg:min-h-11 max-lg:min-w-11 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                  >
                    <BookmarkPlus className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      apply(landingWql, allShortcut?.layout ?? null)
                      closeNavigationDrawer()
                    }}
                    aria-label="Clear query"
                    title="Clear to all entries"
                    data-testid="conditions-nav-custom-clear"
                    className="grid size-8 max-lg:min-h-11 max-lg:min-w-11 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (() => {
                const landingMatch = matchShortcut(resolvedLandingShortcut, matchCtx)
                const landingCurrent =
                  landingWql && allShortcut
                    ? landingMatch !== 'none'
                    : spec.familyActive(location) && urlQuery(location).trim() === ''
                const landingDirty = landingCurrent && landingMatch === 'layout-dirty'
                const landingButton = (
                  <SidebarItem
                    className={landingDirty ? 'min-w-0 flex-1' : undefined}
                    onClick={() => {
                      apply(landingWql, resolvedLandingShortcut.layout ?? null)
                      closeNavigationDrawer()
                    }}
                    current={landingCurrent}
                    aria-label={
                      resolvedLandingShortcut.layout
                        ? `${landingLabel} (${LAYOUT_LABEL[resolvedLandingShortcut.layout]} view)`
                        : undefined
                    }
                    title={
                      resolvedLandingShortcut.layout
                        ? `${landingLabel} · ${LAYOUT_LABEL[resolvedLandingShortcut.layout]}`
                        : undefined
                    }
                  >
                    {LandingIcon && <LandingIcon data-slot="icon" />}
                    <SidebarLabel>{landingLabel}</SidebarLabel>
                    {!landingDirty && resolvedLandingShortcut.layout && (
                      <LayoutIcon
                        mode={resolvedLandingShortcut.layout}
                        className="ml-auto size-3.5 shrink-0 text-muted-foreground/60 group-hover:text-muted-foreground"
                      />
                    )}
                  </SidebarItem>
                )
                return landingDirty ? (
                  <div className="flex items-center gap-1">
                    {!spec.hideLandingRow && landingButton}
                    <button
                      type="button"
                      onClick={() => void handleQuickSaveLayout(resolvedLandingShortcut)}
                      aria-label={`Update ${landingLabel} to ${LAYOUT_LABEL[activeLayout]} layout`}
                      title={`Save ${LAYOUT_LABEL[activeLayout]} layout to ${landingLabel}`}
                      data-testid={TEST_IDS.CONDITIONS_NAV_SHORTCUT_SAVE_LAYOUT}
                      className="grid size-7 max-lg:min-h-11 max-lg:min-w-11 shrink-0 place-items-center rounded-md text-primary transition-colors hover:bg-primary/10"
                    >
                      <Save className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : spec.hideLandingRow ? null : (
                  landingButton
                )
              })()}
              {primaryShortcuts.map(renderShortcutRow)}
              {overflowShortcuts.length > 0 && (
                <details
                  open={activeInOverflow || undefined}
                  data-testid={TEST_IDS.CONDITIONS_NAV_MORE_VIEWS}
                  className="group mt-0.5"
                >
                  <summary className="flex min-h-9 max-lg:min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground [&::-webkit-details-marker]:hidden">
                    <ChevronDown
                      className="size-3.5 shrink-0 transition-transform motion-reduce:transition-none group-open:rotate-180"
                      aria-hidden="true"
                    />
                    <span>More views ({overflowShortcuts.length})</span>
                  </summary>
                  <div className="mt-0.5 flex flex-col gap-0.5">
                    {overflowShortcuts.map(renderShortcutRow)}
                  </div>
                </details>
              )}
              {!editorDraft && storageError && (
                <p role="alert" className="px-2 pt-1 text-[11px] text-destructive">
                  {storageError}
                </p>
              )}
              <span role="status" aria-live="polite" className="sr-only">
                {statusAnnouncement}
              </span>
              {(spec.extraChildren ?? []).map(child => {
                const target = child.action.type === 'route' ? child.action.to : null
                const override = target ? shortcuts.find(s => s.to === target) : null
                const OverrideIcon = override ? SHORTCUT_ICONS[override.icon]! : null
                return (
                  <SidebarItem
                    key={child.id}
                    onClick={() => {
                      if (child.action) {
                        executeNavAction(child.action, {
                          navigate: (to, opts) => {
                            void navigate(to, { replace: opts?.replace })
                          },
                          setQueryParam: () => {},
                        })
                        closeNavigationDrawer()
                      }
                    }}
                    current={child.isActive?.(location) ?? false}
                    data-testid={override ? `nav-shortcut-${override.id}` : child.id}
                  >
                    {OverrideIcon ? <OverrideIcon data-slot="icon" /> : child.icon && <child.icon data-slot="icon" />}
                    <SidebarLabel>{override?.label ?? child.label}</SidebarLabel>
                  </SidebarItem>
                )
              })}
            </>
          )}
        </SidebarSection>

        {recentEntries.length > 0 && (
          <SidebarSection className="px-4" data-testid="conditions-nav-recent">
            <SidebarHeading>Recent</SidebarHeading>
            {recentEntries.map(entry => {
              const href = entryOpenHref(entry)
              const isRecentCurrent = location.pathname === href
              const timeLabel = entry.execution?.timestamp
                ? new Date(entry.execution.timestamp).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
                : null
              return (
                <SidebarItem
                  key={`${entry.id}:${entry.block?.blockId ?? ''}`}
                  href={href}
                  current={isRecentCurrent}
                  onClick={closeNavigationDrawer}
                  data-testid="conditions-nav-recent-link"
                >
                  <SidebarLabel>{entry.title}</SidebarLabel>
                  {timeLabel && (
                    <span className="ml-auto text-xs text-muted-foreground tabular-nums shrink-0">
                      {timeLabel}
                    </span>
                  )}
                </SidebarItem>
              )
            })}
          </SidebarSection>
        )}
      </div>
    )
  }
}
