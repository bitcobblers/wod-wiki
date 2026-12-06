import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { act, cleanup, render, screen } from '@testing-library/react'
import { MOBILE_MEDIA_QUERY, useIsMobile } from './useIsMobile'
import { useMediaQuery } from './useMediaQuery'

interface ControllableMatchMedia {
  setViewportWidth: (width: number, emitChange?: boolean) => void
  emitChangeForAll: () => void
  restore: () => void
}

function installControllableMatchMedia(initialWidth: number): ControllableMatchMedia {
  const original = window.matchMedia
  let currentWidth = initialWidth
  const listenersByQuery = new Map<string, Set<(e: MediaQueryListEvent) => void>>()

  const evaluate = (query: string): boolean => {
    const maxMatch = query.match(/max-width:\s*(\d+)px/)
    if (maxMatch) return currentWidth <= Number(maxMatch[1])
    const minMatch = query.match(/min-width:\s*(\d+)px/)
    if (minMatch) return currentWidth >= Number(minMatch[1])
    return false
  }

  window.matchMedia = ((query: string) => {
    if (!listenersByQuery.has(query)) listenersByQuery.set(query, new Set())
    const set = listenersByQuery.get(query)!
    return {
      get matches() {
        return evaluate(query)
      },
      media: query,
      onchange: null,
      addEventListener: (_event: string, cb: (e: MediaQueryListEvent) => void) => {
        set.add(cb)
      },
      removeEventListener: (_event: string, cb: (e: MediaQueryListEvent) => void) => {
        set.delete(cb)
      },
      addListener: (cb: (e: MediaQueryListEvent) => void) => {
        set.add(cb)
      },
      removeListener: (cb: (e: MediaQueryListEvent) => void) => {
        set.delete(cb)
      },
      dispatchEvent: () => false,
    } as unknown as MediaQueryList
  }) as typeof window.matchMedia

  const emitChangeForAll = () => {
    for (const [query, set] of listenersByQuery.entries()) {
      const event = { matches: evaluate(query), media: query } as MediaQueryListEvent
      for (const cb of set) cb(event)
    }
  }

  return {
    setViewportWidth(width: number, emitChange = true) {
      currentWidth = width
      if (emitChange) emitChangeForAll()
    },
    emitChangeForAll,
    restore() {
      window.matchMedia = original
    },
  }
}

function IsMobileProbe({ onRender }: { onRender?: (val: boolean) => void }) {
  const isMobile = useIsMobile()
  onRender?.(isMobile)
  return <div data-testid="is-mobile-value">{isMobile ? 'mobile' : 'desktop'}</div>
}

function MediaQueryProbe({ query }: { query: string }) {
  const matches = useMediaQuery(query)
  return <div data-testid="media-query-value">{matches ? 'true' : 'false'}</div>
}

describe('useIsMobile & useMediaQuery — synchronous hydration and route-transition stability', () => {
  let media: ControllableMatchMedia | null = null

  beforeEach(() => {
    media = null
  })

  afterEach(() => {
    cleanup()
    media?.restore()
    media = null
  })

  it('hydrates synchronously as desktop at 1440px and mobile at 390px on the very first render', () => {
    media = installControllableMatchMedia(1440)
    const desktopFrames: boolean[] = []
    const { unmount } = render(<IsMobileProbe onRender={(v) => desktopFrames.push(v)} />)
    expect(desktopFrames[0]).toBe(false)
    expect(screen.getByTestId('is-mobile-value').textContent).toBe('desktop')
    unmount()

    media.setViewportWidth(390, false)
    const mobileFrames: boolean[] = []
    render(<IsMobileProbe onRender={(v) => mobileFrames.push(v)} />)
    expect(mobileFrames[0]).toBe(true)
    expect(screen.getByTestId('is-mobile-value').textContent).toBe('mobile')
  })

  it('stays desktop (false) across unmount and remount at 1440px (simulating /run/:id exit back to /note/:id)', () => {
    media = installControllableMatchMedia(1440)
    const frames: boolean[] = []

    const first = render(<IsMobileProbe onRender={(v) => frames.push(v)} />)
    expect(screen.getByTestId('is-mobile-value').textContent).toBe('desktop')

    // Simulate navigating to /run/:runtimeId (shell unmounts)
    first.unmount()

    // Simulate closing /run/:runtimeId and remounting desktop shell at 1440x900
    // with NO resize event fired
    render(<IsMobileProbe onRender={(v) => frames.push(v)} />)
    expect(screen.getByTestId('is-mobile-value').textContent).toBe('desktop')
    expect(frames.every((v) => v === false)).toBe(true)
  })

  it('re-syncs on matchMedia change, window resize, and popstate even without a MediaQueryListEvent', () => {
    media = installControllableMatchMedia(1440)
    render(<IsMobileProbe />)
    expect(screen.getByTestId('is-mobile-value').textContent).toBe('desktop')

    // Standard MediaQueryList change event
    act(() => {
      media!.setViewportWidth(390, true)
    })
    expect(screen.getByTestId('is-mobile-value').textContent).toBe('mobile')

    // Viewport returns to 1440px without MediaQueryListEvent, followed by popstate (route transition)
    act(() => {
      media!.setViewportWidth(1440, false)
      window.dispatchEvent(new window.PopStateEvent('popstate'))
    })
    expect(screen.getByTestId('is-mobile-value').textContent).toBe('desktop')

    // Viewport changes to 390px followed by window resize
    act(() => {
      media!.setViewportWidth(390, false)
      window.dispatchEvent(new window.Event('resize'))
    })
    expect(screen.getByTestId('is-mobile-value').textContent).toBe('mobile')
  })

  it('useMediaQuery re-evaluates synchronously when the query string changes', () => {
    media = installControllableMatchMedia(1440)
    const { rerender } = render(<MediaQueryProbe query={MOBILE_MEDIA_QUERY} />)
    expect(screen.getByTestId('media-query-value').textContent).toBe('false')

    rerender(<MediaQueryProbe query="(min-width: 1024px)" />)
    expect(screen.getByTestId('media-query-value').textContent).toBe('true')
  })
})
