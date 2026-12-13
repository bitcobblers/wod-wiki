/**
 * routeWqlShortcuts — the behaviors the shortcut seam must never lose:
 * persistence across reloads (fresh store over the same backend), built-in
 * library-group landing links with stored-list
 * authority, shape validation on read, read-back-verified writes (storage
 * failures are NOT successes and lose no data), reactive notification, and
 * full-query matching that is PERMUTATION-INSENSITIVE on WHERE filter items
 * (and occurrence values) plus GROUP BY dimensions, while negation, windows
 * and pipes keep their identity — so reordered queries match their saved
 * selector and no Custom row appears, but a custom filter never matches the
 * base All link.
 *
 * Run: bun test app/lib/routeWqlShortcuts.test.ts
 */
import { describe, it, expect } from 'bun:test'
import { LocalStore, InMemoryBackend, type StorageBackend } from '@/services/storage/LocalStore'
import {
  ALL_SHORTCUT_ID,
  ROUTE_SHORTCUTS_STORAGE_PREFIX,
  SHORTCUT_ICONS,
  builtinShortcuts,
  readRouteShortcuts,
  resolveRouteShortcuts,
  writeRouteShortcuts,
  resetRouteShortcuts,
  matchShortcut,
  normalizeShortcutLayout,
  shortcutMatches,
  shortcutMatchesQuery,
  subscribeRouteShortcuts,
  routeShortcutsVersion,
  buildTagTypeShortcuts,
  tagTypeShortcuts,
  defaultLandingShortcut,
  type WqlShortcut,
} from './routeWqlShortcuts'

const SC: WqlShortcut = { id: 'strength-month', label: 'Strength this month', icon: 'dumbbell', wql: ':note{tags:strength} by {week}' }
const CTX = { pathname: '/journal', query: '' }

function storeOn(backend: StorageBackend) {
  return new LocalStore(ROUTE_SHORTCUTS_STORAGE_PREFIX, backend)
}

describe('routeWqlShortcuts — persistence', () => {
  it('returns an empty list when nothing is stored (the built-in landing stands)', () => {
    expect(readRouteShortcuts('/journal', storeOn(new InMemoryBackend()))).toEqual([])
  })

  it('round-trips per route and survives a "reload" (fresh store, same backend)', async () => {
    const backend = new InMemoryBackend()
    await writeRouteShortcuts('/journal', [SC], storeOn(backend))
    await writeRouteShortcuts('/efforts', [{ ...SC, id: 'x', wql: ':effort{}' }], storeOn(backend))

    const reloaded = readRouteShortcuts('/journal', storeOn(backend))
    expect(reloaded).toEqual([SC])
    expect(readRouteShortcuts('/efforts', storeOn(backend))).toHaveLength(1)
    expect(readRouteShortcuts('/feeds', storeOn(backend))).toEqual([])
  })

  it('normalizes route ids without a leading slash', async () => {
    const backend = new InMemoryBackend()
    await writeRouteShortcuts('journal', [SC], storeOn(backend))
    expect(readRouteShortcuts('/journal', storeOn(backend))).toEqual([SC])
  })

  it('reset discards the stored list so the built-in landing stands again', async () => {
    const backend = new InMemoryBackend()
    const store = storeOn(backend)
    await writeRouteShortcuts('/journal', [defaultLandingShortcut('All entries', 'calendar'), SC], store)
    await resetRouteShortcuts('/journal', store)
    expect(readRouteShortcuts('/journal', store)).toEqual([])
  })
})

describe('routeWqlShortcuts — built-in library-group links', () => {
  it('derive the predefined links per surface', () => {
    expect(builtinShortcuts('/journal')).toEqual([
      { id: ALL_SHORTCUT_ID, label: 'My Notes', icon: 'calendar', wql: '' },
      { id: 'all-notes', label: 'All Notes', icon: 'library', wql: ':note{}' },
      { id: 'playgrounds', label: 'Playgrounds', icon: 'flask-conical', wql: ':playground{}' },
      { id: 'completed', label: 'Completed', icon: 'activity', wql: ':note{has:session}' },
      { id: 'subscribed', label: 'Subscribed', icon: 'rss', wql: ':note{subscribed:true}' },
    ])
    expect(builtinShortcuts('/feeds')).toEqual([
      { id: ALL_SHORTCUT_ID, label: 'All feeds', icon: 'rss', wql: '' },
    ])
    expect(builtinShortcuts('/notes')).toEqual([
      { id: ALL_SHORTCUT_ID, label: 'All notes', icon: 'rss', wql: '' },
    ])
    expect(builtinShortcuts('/notebooks')).toEqual([
      { id: ALL_SHORTCUT_ID, label: 'All notebooks', icon: 'library', wql: '' },
      { id: 'personal', label: 'Personal', icon: 'folder', wql: ':notebook{owner:user,published:false}' },
      { id: 'published', label: 'Published', icon: 'star', wql: ':notebook{owner:user,published:true}' },
      { id: 'subscribed', label: 'Subscribed', icon: 'bookmark', wql: ':notebook{subscribed:true}' },
    ])
    expect(builtinShortcuts('/pages')).toEqual([
      { id: ALL_SHORTCUT_ID, label: 'My Pages', icon: 'clipboard-list', wql: '' },
      { id: 'guides', label: 'Guides', icon: 'bookmark', wql: ':note{source:guides}' },
      { id: 'notebooks', label: 'Notebooks', icon: 'library', wql: ':page{type:notebook}' },
    ])
    expect(builtinShortcuts('/efforts')).toEqual([
      { id: ALL_SHORTCUT_ID, label: 'All Efforts', icon: 'flame', wql: '' },
      { id: 'my-efforts', label: 'My Efforts', icon: 'activity', wql: ':effort{has:session}' },
      { id: 'by-tags', label: 'By Tags', icon: 'tag', wql: ':effort{} by {tag}' },
      { id: 'by-equipment', label: 'By Equipment', icon: 'dumbbell', wql: ':effort{} by {equipment}' },
    ])
    expect(builtinShortcuts('/equipment')).toEqual([
      { id: ALL_SHORTCUT_ID, label: 'All Equipment', icon: 'dumbbell', wql: '' },
      { id: 'my-equipment', label: 'My Equipment', icon: 'activity', wql: ':equipment{has:session}' },
      { id: 'by-tags', label: 'By Tags', icon: 'tag', wql: ':equipment{} by {tag}' },
      { id: 'by-equipment', label: 'By Equipment', icon: 'dumbbell', wql: ':equipment{} by {equipment}' },
    ])
    const tagsBuiltins = builtinShortcuts('/tags')
    expect(tagsBuiltins[0]).toEqual({ id: ALL_SHORTCUT_ID, label: 'All Tags', icon: 'tag', wql: '' })
    expect(tagsBuiltins[1]?.id).toBe('defaults')
    expect(tagsBuiltins[1]?.label).toBe('Defaults')
    expect(tagsBuiltins[1]?.wql).toContain(':tag{type:')
    expect(tagsBuiltins[1]?.wql).toContain('domain')
    expect(tagsBuiltins[1]?.wql).toContain('equipment')
  })

  it('creates one tag catalogue filter per registered tag type', () => {
    expect(tagTypeShortcuts([
      { id: 'type-domain', name: 'domain', label: 'Domain', createdAt: 0 },
      { id: 'type-movement', name: 'movement', label: 'Movement', createdAt: 0 },
    ])).toEqual([
      { id: 'tag-type-domain', label: 'Domain', icon: 'tag', wql: ':tag{type:domain}' },
      { id: 'tag-type-movement', label: 'Movement', icon: 'tag', wql: ':tag{type:movement}' },
    ])
  })

  it('WW-253: buildTagTypeShortcuts omits empty seeded defaults like Category, prepends General when untyped tags exist, and keeps custom types', () => {
    const shortcuts = buildTagTypeShortcuts(
      [
        { id: 'type-category', name: 'category', label: 'Category', createdAt: 0 },
        { id: 'type-domain', name: 'domain', label: 'Domain', createdAt: 0 },
        { id: 'type-coach', name: 'coach', label: 'Coach', createdAt: 0 },
      ],
      [
        { type: undefined },
        { type: 'domain' },
      ],
    )
    expect(shortcuts).toEqual([
      { id: 'tag-type-general', label: 'General', icon: 'tag', wql: ':tag{type:general}' },
      { id: 'tag-type-domain', label: 'Domain', icon: 'tag', wql: ':tag{type:domain}' },
      { id: 'tag-type-coach', label: 'Coach', icon: 'tag', wql: ':tag{type:coach}' },
    ])

    // Once a category-typed tag exists, Category appears automatically
    const withCategory = buildTagTypeShortcuts(
      [
        { id: 'type-category', name: 'category', label: 'Category', createdAt: 0 },
        { id: 'type-domain', name: 'domain', label: 'Domain', createdAt: 0 },
      ],
      [
        { type: 'category' },
        { type: 'domain' },
      ],
    )
    expect(withCategory).toEqual([
      { id: 'tag-type-category', label: 'Category', icon: 'tag', wql: ':tag{type:category}' },
      { id: 'tag-type-domain', label: 'Domain', icon: 'tag', wql: ':tag{type:domain}' },
    ])
  })

  it('gives every built-in shortcut icon a rendering in the icon vocabulary', () => {
    // A built-in icon outside SHORTCUT_ICONS renders as `undefined` — the
    // shortcut list would blank the page. Every built-in icon must resolve.
    for (const route of ['/journal', '/notes', '/notebooks', '/feeds', '/pages', '/playgrounds', '/efforts', '/equipment', '/sessions', '/tags']) {
      for (const shortcut of builtinShortcuts(route)) {
        expect(SHORTCUT_ICONS[shortcut.icon]).toBeDefined()
      }
    }
  })

  it('resolve to built-ins until stored, then the stored list is authoritative for user links', async () => {
    const backend = new InMemoryBackend()
    const store = storeOn(backend)
    expect(resolveRouteShortcuts('/journal', store)).toEqual(builtinShortcuts('/journal'))

    // Even a delete-all stored list keeps the permanent landing link.
    expect(await writeRouteShortcuts('/journal', [], store)).toBe(true)
    expect(resolveRouteShortcuts('/journal', store)).toEqual([defaultLandingShortcut('My Notes', 'calendar')])

    await resetRouteShortcuts('/journal', store)
    expect(resolveRouteShortcuts('/journal', store)).toEqual(builtinShortcuts('/journal'))
  })

  it('the landing link cannot be dropped: a stored list without it gets the built-in re-added at the front', async () => {
    const backend = new InMemoryBackend()
    const store = storeOn(backend)
    // Legacy list written before the landing was protected.
    await writeRouteShortcuts('/journal', [SC], store)
    expect(resolveRouteShortcuts('/journal', store).map(s => s.id)).toEqual([ALL_SHORTCUT_ID, SC.id])
    expect(resolveRouteShortcuts('/journal', store)[0]).toEqual({
      id: ALL_SHORTCUT_ID,
      label: 'My Notes',
      icon: 'calendar',
      wql: '',
    })
  })

  it('keeps registered tag-type filters when the first custom Tags link is saved', async () => {
    const backend = new InMemoryBackend()
    const store = storeOn(backend)
    const builtins = [
      ...builtinShortcuts('/tags'),
      ...tagTypeShortcuts([{ id: 'type-domain', name: 'domain', label: 'Domain', createdAt: 0 }]),
    ]
    const custom = { ...SC, id: 'custom-tags', wql: ':tag{text:strength}' }
    const next = [...resolveRouteShortcuts('/tags', store, builtins), custom]

    expect(await writeRouteShortcuts('/tags', next, store)).toBe(true)
    expect(resolveRouteShortcuts('/tags', store, builtins).map(s => s.id)).toEqual([
      ALL_SHORTCUT_ID,
      'defaults',
      'tag-type-domain',
      'custom-tags',
    ])
  })

  it('a stored landing row with a customized label/icon/wql is kept as stored', async () => {
    const backend = new InMemoryBackend()
    const store = storeOn(backend)
    const customized = { id: ALL_SHORTCUT_ID, label: 'This month', icon: 'star', wql: ':note{} last 4w' }
    await writeRouteShortcuts('/journal', [customized, SC], store)
    expect(resolveRouteShortcuts('/journal', store)).toEqual([customized, SC])
  })

  it('a first user save keeps the built-ins (resolve feeds the upsert)', async () => {
    const backend = new InMemoryBackend()
    const store = storeOn(backend)
    const next = [...resolveRouteShortcuts('/journal', store), SC]
    expect(await writeRouteShortcuts('/journal', next, store)).toBe(true)
    expect(resolveRouteShortcuts('/journal', store).map(s => s.id)).toEqual([
      ...builtinShortcuts('/journal').map(s => s.id),
      SC.id,
    ])
  })
})

describe('routeWqlShortcuts — validation on read', () => {
  it('drops non-object rows and rows without a nonempty label, known icon, string wql, or unique id', () => {
    const backend = new InMemoryBackend()
    const store = storeOn(backend)
    store.set('/journal', [
      null,
      7,
      'garbage',
      [['nested']],
      { id: 'a', label: '   ', icon: 'star', wql: ':note{}' },
      { id: 'b', label: 'No icon', icon: 'rocket', wql: ':note{}' },
      { id: 'c', label: 'No query', icon: 'star' },
      { id: 'd', label: 'Ok', icon: 'star', wql: ':note{}' },
      { id: 'd', label: 'Duplicate', icon: 'star', wql: ':effort{}' },
    ])
    expect(readRouteShortcuts('/journal', store)).toEqual([{ id: 'd', label: 'Ok', icon: 'star', wql: ':note{}' }])
  })

  it('drops unsafe route-action targets — not paths or protocol-relative off-site navigations', () => {
    const backend = new InMemoryBackend()
    const store = storeOn(backend)
    store.set('/journal', [
      { id: 'a', label: 'Protocol-relative', icon: 'rss', wql: '', to: '//evil.example' },
      { id: 'b', label: 'Not a path', icon: 'rss', wql: '', to: 'https://evil.example' },
      { id: 'c', label: 'Path ok', icon: 'rss', wql: '', to: '/journal' },
    ])
    expect(readRouteShortcuts('/journal', store).map(s => s.id)).toEqual(['c'])
  })

  it('the new /feeds surface stores under /feeds@2 — old notes lists never leak', async () => {
    const backend = new InMemoryBackend()
    const store = storeOn(backend)
    // A shortcut list saved under the retired notes-list /feeds key migrates
    // to /notes...
    store.set('/feeds', [{ id: 'n', label: 'Old notes row', icon: 'rss', wql: ':feed{}' }])
    expect(readRouteShortcuts('/notes', store).map(s => s.id)).toEqual(['n'])

    // ...while the feed-source list at the same public URL starts fresh and
    // persists under the versioned key.
    expect(readRouteShortcuts('/feeds', store)).toEqual([])
    await writeRouteShortcuts('/feeds', [{ id: 'f', label: 'Feed row', icon: 'rss', wql: ':feed{}' }], store)
    expect(readRouteShortcuts('/feeds', store).map(s => s.id)).toEqual(['f'])
    expect(readRouteShortcuts('/notes', store).map(s => s.id)).toEqual(['n'])
  })

  it('a non-array or unparseable payload reads as empty, never throws', () => {
    const backend = new InMemoryBackend()
    const store = storeOn(backend)
    store.setRaw('/journal', '{"not":"an array"}')
    expect(readRouteShortcuts('/journal', store)).toEqual([])
    store.setRaw('/journal', 'not json')
    expect(readRouteShortcuts('/journal', store)).toEqual([])
  })
})

describe('routeWqlShortcuts — verified writes', () => {
  it('reports failure and keeps prior data when the backend drops the write', async () => {
    const backend = new InMemoryBackend()
    const store = storeOn(backend)
    expect(await writeRouteShortcuts('/journal', [SC], store)).toBe(true)

    const broken: StorageBackend = {
      getItem: key => backend.getItem(key),
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: key => backend.removeItem(key),
    }
    const failing = storeOn(broken)
    expect(await writeRouteShortcuts('/journal', [{ ...SC, id: 'other' }], failing)).toBe(false)
    // The failing store shares the backend for reads: the prior list is
    // intact — a failed write loses no data and is not reported as saved.
    expect(readRouteShortcuts('/journal', failing)).toEqual([SC])
  })

  it('silently-losing backends (no throw, no write) are detected as failures', async () => {
    const silent: StorageBackend = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
    expect(await writeRouteShortcuts('/journal', [SC], storeOn(silent))).toBe(false)
  })

  it('notifies subscribers only on successful writes', async () => {
    const store = storeOn(new InMemoryBackend())
    let notifications = 0
    const before = routeShortcutsVersion()
    const unsubscribe = subscribeRouteShortcuts(() => {
      notifications++
    })
    await writeRouteShortcuts('/journal', [SC], store)
    expect(notifications).toBe(1)
    expect(routeShortcutsVersion()).toBe(before + 1)

    const silent: StorageBackend = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
    await writeRouteShortcuts('/journal', [SC], storeOn(silent))
    expect(notifications).toBe(1)
    unsubscribe()
  })
})

describe('routeWqlShortcuts — permutation-insensitive full-query matching', () => {
  it("'' matches only the landing state, never a real query", () => {
    expect(shortcutMatchesQuery('', '')).toBe(true)
    expect(shortcutMatchesQuery('', ' ')).toBe(true)
    expect(shortcutMatchesQuery('', ':note{}')).toBe(false)
    expect(shortcutMatchesQuery(':note{}', '')).toBe(false)
  })

  it('reordered WHERE items, occurrence values, and group dimensions are the same query', () => {
    const saved = ':effort{discipline:bodyweight,intensity:high} by {discipline,intensity}'
    expect(shortcutMatchesQuery(saved, ':effort{intensity:high,discipline:bodyweight} by {intensity,discipline}')).toBe(true)
    // Whitespace / canonical-brace differences match (serializer fixed point).
    expect(shortcutMatchesQuery(':note{} by {tag}', ':note by {tag}')).toBe(true)
  })

  it('negation, windows, and pipes keep their identity — different meaning never matches', () => {
    expect(shortcutMatchesQuery(':note{!tags:x}', ':note{tags:x}')).toBe(false)
    expect(shortcutMatchesQuery(':note{} last 4w', ':note{}')).toBe(false)
    expect(shortcutMatchesQuery(':note{tags:strength} by {week}', ':note{tags:strength} by {month}')).toBe(false)
    // A custom filter never matches the base All link.
    expect(shortcutMatches(defaultLandingShortcut('All entries', 'calendar'), { ...CTX, query: ':note{tags:x}' })).toBe(false)
  })

  it('route actions match by pathname; the Main-contract example round-trips', () => {
    // The built-in Feeds route action is gone (the /feeds zone landing is the
    // link); stored route-action rows still match by pathname.
    const feeds: WqlShortcut = { id: 'feeds', label: 'Feeds', icon: 'rss', wql: '', to: '/feeds' }
    expect(shortcutMatches(feeds, { ...CTX, pathname: '/feeds' })).toBe(true)
    expect(shortcutMatches(feeds, { ...CTX, pathname: '/feed/abc' })).toBe(false)
    expect(shortcutMatches(feeds, { ...CTX, pathname: '/journal' })).toBe(false)

    const grouped = ':effort{discipline:bodyweight,intensity:high} by {discipline,intensity}'
    const shuffled = ':effort{intensity:high,discipline:bodyweight} by {intensity,discipline}'
    expect(shortcutMatches({ ...SC, wql: grouped }, { ...CTX, query: shuffled })).toBe(true)
  })
})

describe('routeWqlShortcuts — layout binding & 3-state matching', () => {
  it('persists valid layouts, normalizes legacy table/stream aliases, and strips invalid layouts', async () => {
    const store = storeOn(new InMemoryBackend())
    await writeRouteShortcuts(
      '/journal',
      [
        { ...SC, id: 'bound', layout: 'rows' },
        { ...SC, id: 'legacy-table', layout: 'table' as unknown as 'rows' },
        { ...SC, id: 'legacy-stream', layout: 'stream' as unknown as 'cards' },
        { ...SC, id: 'bad-layout', layout: 'grid-99' as unknown as 'cards' },
      ],
      store,
    )
    const read = readRouteShortcuts('/journal', store)
    expect(read.find(s => s.id === 'bound')?.layout).toBe('rows')
    expect(read.find(s => s.id === 'legacy-table')?.layout).toBe('rows')
    expect(read.find(s => s.id === 'legacy-stream')?.layout).toBe('cards')
    expect(read.find(s => s.id === 'bad-layout')?.layout).toBeUndefined()
    expect(normalizeShortcutLayout('TABLE')).toBe('rows')
    expect(normalizeShortcutLayout('planner')).toBe('planner')
    expect(normalizeShortcutLayout('bogus')).toBeUndefined()
  })

  it('distinguishes exact, layout-dirty, and none in matchShortcut while keeping shortcutMatches compatible', () => {
    const bound: WqlShortcut = { ...SC, layout: 'rows' }
    const unbound: WqlShortcut = { ...SC }

    expect(matchShortcut(bound, { ...CTX, query: SC.wql, layout: 'rows' })).toBe('exact')
    expect(matchShortcut(bound, { ...CTX, query: SC.wql, layout: 'cards' })).toBe('layout-dirty')
    expect(shortcutMatches(bound, { ...CTX, query: SC.wql, layout: 'cards' })).toBe(true)
    expect(matchShortcut(bound, { ...CTX, query: ':note{tags:other}', layout: 'rows' })).toBe('none')

    // Unbound shortcut is exact at rest, layout-dirty when user sets an explicit ?layout= override
    expect(matchShortcut(unbound, { ...CTX, query: SC.wql, layout: 'cards', hasExplicitUrlLayout: false })).toBe('exact')
    expect(matchShortcut(unbound, { ...CTX, query: SC.wql, layout: 'rows', hasExplicitUrlLayout: true })).toBe('layout-dirty')
  })
})
