/**
 * useMobileChromeYield — detects when a fullscreen workout timer, clock keypad,
 * mobile editor deck, results bar, or virtual keyboard occupies the mobile
 * viewport so bottom navigation and mobile footer bars yield cleanly.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { TEST_IDS } from '@/lib/testIds'
import { useIsMobile } from '../hooks/useIsMobile'

function testIdSelector(testId: string): string {
  return '[' + 'data-testid="' + testId + '"]'
}

const FULLSCREEN_OR_DECK_SELECTOR = [
  TEST_IDS.MOBILE_WHEEL_COMPOSER,
  TEST_IDS.MOBILE_TYPING_BAR,
  TEST_IDS.TIMER_FULLSCREEN_OVERLAY,
  TEST_IDS.CLOCK_COMMAND_BOARD,
].map(testIdSelector).join(', ')

export function useMobileChromeYield(options?: {
  forceYield?: boolean
  ignoreContainerRef?: React.RefObject<HTMLElement | null>
}): boolean {
  const isMobile = useIsMobile()
  const forceYield = Boolean(options?.forceYield)
  const ignoreContainerRef = options?.ignoreContainerRef
  const [yielded, setYielded] = useState(false)
  const rafRef = useRef<number | null>(null)

  const evaluate = useCallback(() => {
    if (typeof document === 'undefined' || !isMobile) {
      setYielded((prev) => (prev ? false : prev))
      return
    }
    if (forceYield) {
      setYielded((prev) => (prev ? prev : true))
      return
    }
    if (document.querySelector(FULLSCREEN_OR_DECK_SELECTOR)) {
      setYielded((prev) => (prev ? prev : true))
      return
    }
    const vv = window.visualViewport
    if (vv && window.innerHeight - (vv.height + vv.offsetTop) > 100) {
      setYielded((prev) => (prev ? prev : true))
      return
    }
    const resultsBar = document.querySelector<HTMLElement>(testIdSelector(TEST_IDS.RESULTS_MOBILE_BAR))
    if (resultsBar && !resultsBar.hidden) {
      const rcs = window.getComputedStyle(resultsBar)
      if (rcs.display !== 'none' && rcs.visibility !== 'hidden') {
        setYielded((prev) => (prev ? prev : true))
        return
      }
    }
    const containerEl = ignoreContainerRef?.current
    if (containerEl) {
      const dr = containerEl.getBoundingClientRect()
      if (dr.width > 0 && dr.height > 0) {
        const inputs = document.querySelectorAll<HTMLInputElement>('.cm-frontmatter-preview input')
        for (const input of inputs) {
          const ir = input.getBoundingClientRect()
          if (ir.width <= 4 || ir.height <= 4) continue
          if (
            ir.bottom <= 0 ||
            ir.top >= window.innerHeight ||
            ir.right <= 0 ||
            ir.left >= window.innerWidth
          ) {
            continue
          }
          const ics = window.getComputedStyle(input)
          if (ics.display === 'none' || ics.visibility === 'hidden') continue
          const overlaps =
            ir.left < dr.right + 4 &&
            dr.left - 4 < ir.right &&
            ir.top < dr.bottom + 4 &&
            dr.top - 4 < ir.bottom
          if (overlaps) {
            setYielded((prev) => (prev ? prev : true))
            return
          }
        }
      }
    }
    setYielded((prev) => (prev ? false : prev))
  }, [isMobile, forceYield, ignoreContainerRef])

  const scheduleEvaluate = useCallback(() => {
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      evaluate()
      return
    }
    if (rafRef.current !== null) return
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null
      evaluate()
    })
  }, [evaluate])

  useEffect(() => {
    if (!isMobile || typeof document === 'undefined' || !document.body) {
      setYielded((prev) => (prev ? false : prev))
      return
    }
    scheduleEvaluate()
    const observer = new MutationObserver((mutations) => {
      if (
        ignoreContainerRef?.current &&
        mutations.every((m) => ignoreContainerRef.current!.contains(m.target))
      ) {
        return
      }
      scheduleEvaluate()
    })
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'style', 'class'],
    })
    window.addEventListener('scroll', scheduleEvaluate, { passive: true, capture: true })
    window.addEventListener('resize', scheduleEvaluate, { passive: true })
    const vv = window.visualViewport
    vv?.addEventListener('resize', scheduleEvaluate)
    vv?.addEventListener('scroll', scheduleEvaluate)
    return () => {
      if (rafRef.current !== null && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      observer.disconnect()
      window.removeEventListener('scroll', scheduleEvaluate, { capture: true })
      window.removeEventListener('resize', scheduleEvaluate)
      vv?.removeEventListener('resize', scheduleEvaluate)
      vv?.removeEventListener('scroll', scheduleEvaluate)
    }
  }, [isMobile, scheduleEvaluate, ignoreContainerRef])

  return yielded
}
