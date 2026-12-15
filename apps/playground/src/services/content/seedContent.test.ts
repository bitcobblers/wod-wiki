import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { InMemoryStorage, resetStorageForTesting, setStorageForTesting, storageService } from '@/services/storage'
import { BOOT_MARKS, getBootScanMetrics, resetBootDiagnosticsForTest } from '../bootDiagnostics'
import {
  ensureSeedChunkContent,
  ensureSeedContent,
  invalidateSeedContent,
  subscribeSeedContent,
  subscribeSeedInvalidations,
} from './seedContent'

describe('seedContent corpus readiness', () => {
  let entries: Array<{ path: string; raw: string }> = []
  let getSeedContentSpy: ReturnType<typeof spyOn>

  beforeEach(() => {
    entries = []
    // In-memory backend plus a spy on the corpus read that drives this
    // test's empty → imported transition. No module mocking needed.
    setStorageForTesting(new InMemoryStorage())
    getSeedContentSpy = spyOn(storageService, 'getSeedContent').mockImplementation(async () => entries)
    resetBootDiagnosticsForTest()
  })
  afterEach(() => {
    mock.restore()
    resetStorageForTesting()
    resetBootDiagnosticsForTest()
  })

  it('does not consume the corpus-ready mark on an empty pre-import read', async () => {
    await ensureSeedContent()
    expect(performance.getEntriesByName(BOOT_MARKS.corpusReady, 'mark')).toHaveLength(0)

    entries = [{ path: 'markdown/canvas/guide/start.md', raw: '# First Workout' }]
    invalidateSeedContent()
    await ensureSeedContent()
    expect(performance.getEntriesByName(BOOT_MARKS.corpusReady, 'mark')).toHaveLength(1)
  })

  it('does not trigger getSeedContent when invalidated with zero active subscribers', async () => {
    invalidateSeedContent()
    invalidateSeedContent()
    await Promise.resolve()
    await Promise.resolve()
    expect(getSeedContentSpy).toHaveBeenCalledTimes(0)
  })

  it('coalesces rapid invalidations into a single reload for active subscribers', async () => {
    entries = [{ path: 'markdown/canvas/guide/start.md', raw: '# First' }]
    let notified = 0
    const unsub = subscribeSeedContent(() => {
      notified += 1
    })
    let invalidationNotified = 0
    const unsubInv = subscribeSeedInvalidations(() => {
      invalidationNotified += 1
    })
    try {
      invalidateSeedContent()
      invalidateSeedContent()
      invalidateSeedContent()
      invalidateSeedContent()
      invalidateSeedContent()
      await new Promise((resolve) => setTimeout(resolve, 10))
      expect(getSeedContentSpy).toHaveBeenCalledTimes(1)
      expect(notified).toBe(1)
      expect(invalidationNotified).toBe(1)
    } finally {
      unsub()
      unsubInv()
    }
  })

  it('ensureSeedChunkContent queries by-seed-chunk with zero full notes scans', async () => {
    mock.restore()
    const storage = new InMemoryStorage()
    setStorageForTesting(storage)
    await storage.readwrite('notes').putMany([
      {
        id: 'canvas-1',
        title: 'Guide',
        rawContent: '---\nroute: /guide/start\n---\n# Guide\n',
        sourceRevision: 1,
        blocks: {},
        createdAt: 1,
        seedOrigin: 'seed',
        seedChunkId: 'canvas',
        sourcePath: 'markdown/canvas/guide/start.md',
      },
      {
        id: 'nb-1',
        title: 'Fran',
        rawContent: '# Fran\n',
        sourceRevision: 1,
        blocks: {},
        createdAt: 2,
        seedOrigin: 'seed',
        seedChunkId: 'notebook.crossfit-girls',
        sourcePath: 'markdown/notebooks/crossfit-girls/fran.md',
      },
    ])
    invalidateSeedContent()
    resetBootDiagnosticsForTest()

    const canvasFiles = await ensureSeedChunkContent('canvas')
    expect(canvasFiles).toEqual({
      'markdown/canvas/guide/start.md': '---\nroute: /guide/start\n---\n# Guide\n',
    })
    expect(getBootScanMetrics().fullNotesScans).toBe(0)
  })
})

