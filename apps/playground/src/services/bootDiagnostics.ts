/** Cold-boot milestones, measured once per page load and visible to e2e traces. */
export const BOOT_MARKS = {
  feedStart: 'feed:start',
  homeFirstPaint: 'home:first-paint',
  corpusReady: 'corpus:ready',
  feedSettled: 'feed:settled',
} as const

export type BootMilestone = keyof typeof BOOT_MARKS

const BOOT_DATASETS = {
  feedStart: 'bootFeedStart',
  homeFirstPaint: 'bootHomeFirstPaint',
  corpusReady: 'bootCorpusReady',
  feedSettled: 'bootFeedSettled',
} as const satisfies Record<BootMilestone, string>

const recorded = new Set<BootMilestone>()

export type BootStoreScanTarget = 'notes' | 'page' | 'page_notes' | 'property_overrides'

export interface BootScanReason {
  store: BootStoreScanTarget
  reason: string
}

export interface BootScanMetrics {
  fullNotesScans: number
  fullPageScans: number
  fullPageNotesScans: number
  fullPropertyOverridesScans: number
  reasons: BootScanReason[]
}

const MAX_SCAN_REASONS = 50
const scanCounts: Record<BootStoreScanTarget, number> = {
  notes: 0,
  page: 0,
  page_notes: 0,
  property_overrides: 0,
}
const scanReasons: BootScanReason[] = []

function reflectScanCounts(): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.bootFullNotesScans = String(scanCounts.notes)
  document.documentElement.dataset.bootFullPageScans = String(scanCounts.page)
  document.documentElement.dataset.bootFullPageNotesScans = String(scanCounts.page_notes)
  document.documentElement.dataset.bootFullPropertyOverridesScans = String(scanCounts.property_overrides)
}

export function recordBootStoreScan(store: BootStoreScanTarget, reason: string): void {
  scanCounts[store] += 1
  if (scanReasons.length < MAX_SCAN_REASONS) {
    scanReasons.push({ store, reason })
  }
  reflectScanCounts()
}

export function getBootScanMetrics(): BootScanMetrics {
  return {
    fullNotesScans: scanCounts.notes,
    fullPageScans: scanCounts.page,
    fullPageNotesScans: scanCounts.page_notes,
    fullPropertyOverridesScans: scanCounts.property_overrides,
    reasons: [...scanReasons],
  }
}

export function markBootMilestone(milestone: BootMilestone): void {
  if (recorded.has(milestone)) return
  recorded.add(milestone)
  if (typeof performance === 'undefined' || typeof performance.mark !== 'function') return
  const mark = performance.mark(BOOT_MARKS[milestone])
  if (typeof document !== 'undefined') {
    document.documentElement.dataset[BOOT_DATASETS[milestone]] = mark.startTime.toFixed(3)
  }
}

/** Test-only: clear milestone state, scan counters, and the marks emitted by this module. */
export function resetBootDiagnosticsForTest(): void {
  recorded.clear()
  scanCounts.notes = 0
  scanCounts.page = 0
  scanCounts.page_notes = 0
  scanCounts.property_overrides = 0
  scanReasons.length = 0
  if (typeof performance !== 'undefined') {
    for (const name of Object.values(BOOT_MARKS)) performance.clearMarks(name)
  }
  if (typeof document !== 'undefined') {
    for (const key of Object.values(BOOT_DATASETS)) {
      delete document.documentElement.dataset[key]
    }
    delete document.documentElement.dataset.bootFullNotesScans
    delete document.documentElement.dataset.bootFullPageScans
    delete document.documentElement.dataset.bootFullPageNotesScans
    delete document.documentElement.dataset.bootFullPropertyOverridesScans
  }
}

