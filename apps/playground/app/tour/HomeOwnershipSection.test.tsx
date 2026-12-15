/**
 * HomeOwnershipSection.test.tsx — Tier 2a component tests for section 02
 * ("Own your data.") on the home page.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TEST_IDS } from '@/lib/testIds'
import { storageService } from '@/services/storage'
import { HOME_EVENTS, telemetry } from '@/services/telemetry'
import { HomeOwnershipSection } from './HomeOwnershipSection'

describe('HomeOwnershipSection', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('renders section 02 with calm heading, compact storage status strip, and 3 flat ownership tiers', async () => {
    render(
      <MemoryRouter>
        <HomeOwnershipSection
          index="02"
          storageDeps={{
            readDataSettings: () => ({ state: 'indexed-db' }),
            storageBackend: 'indexed-db',
            getAllNotes: async () => [{ id: 'n1' }, { id: 'n2' }, { id: 'n3' }],
          }}
        />
      </MemoryRouter>,
    )

    const section = screen.getByTestId(TEST_IDS.tour.SECTION_OFFERINGS)
    expect(section.id).toBe('tour-section-offerings')
    expect(section.textContent).toContain('02')
    expect(screen.getByRole('heading', { name: /Own your data\./i })).toBeTruthy()
    expect(section.textContent).not.toContain('You!!!')

    const status = screen.getByTestId(TEST_IDS.tour.OFFERINGS_STATUS)
    expect(status.textContent).toContain('IndexedDB (local browser)')
    await waitFor(() => {
      expect(status.textContent).toContain('3 notes')
    })

    // Status strip and cards link directly to settings and the two sync/publishing guides
    expect(section.querySelector('a[href="/settings/storage"]')).toBeTruthy()
    expect(section.querySelector('a[href="/page/guide-turso-sync"]')).toBeTruthy()
    expect(section.querySelector('a[href="/page/guide-github-feeds"]')).toBeTruthy()

    // Three flat tier cards
    expect(screen.getByTestId(TEST_IDS.tour.OFFERINGS_TIER_BROWSER).textContent).toContain('Browser-local')
    expect(screen.getByTestId(TEST_IDS.tour.OFFERINGS_TIER_BROWSER).textContent).toContain('Active')
    expect(screen.getByTestId(TEST_IDS.tour.OFFERINGS_TIER_SELF_HOSTED).textContent).toContain('Self-hosted')
    expect(screen.getByTestId(TEST_IDS.tour.OFFERINGS_TIER_MANAGED).textContent).toContain('Managed hosting')
    expect(screen.getByTestId(TEST_IDS.tour.OFFERINGS_TIER_MANAGED).textContent).toContain('Planned')

    // Zero destructive controls or embedded OAuth/GitHub docks on `/`
    expect(screen.queryByRole('button', { name: /Clear my data/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /Disconnect Turso/i })).toBeNull()
    expect(screen.queryByTestId('hosted-track-individuals')).toBeNull()
  })

  it('reads note count via indexed storageService.countNotes() by default with zero getAllNotes() calls', async () => {
    const countSpy = vi.spyOn(storageService, 'countNotes').mockResolvedValue(42)
    const getAllSpy = vi.spyOn(storageService, 'getAllNotes').mockResolvedValue([])

    render(
      <MemoryRouter>
        <HomeOwnershipSection
          index="02"
          storageDeps={{
            readDataSettings: () => ({ state: 'indexed-db' }),
            storageBackend: 'indexed-db',
          }}
        />
      </MemoryRouter>,
    )

    const status = screen.getByTestId(TEST_IDS.tour.OFFERINGS_STATUS)
    await waitFor(() => {
      expect(status.textContent).toContain('42 notes')
    })
    expect(countSpy).toHaveBeenCalledTimes(1)
    expect(getAllSpy).not.toHaveBeenCalled()
  })

  it('records telemetry and opens the managed-hosting survey on click', () => {
    const recordSpy = vi.spyOn(telemetry, 'record')
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)

    render(
      <MemoryRouter>
        <HomeOwnershipSection
          index="02"
          storageDeps={{
            readDataSettings: () => ({ state: 'indexed-db' }),
            storageBackend: 'indexed-db',
            getAllNotes: async () => [],
          }}
        />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByTestId(TEST_IDS.tour.OFFERINGS_MANAGED_SURVEY))
    expect(recordSpy).toHaveBeenCalledWith(HOME_EVENTS.hostedInterestClicked, {
      feature: 'managed-hosting',
    })
    expect(openSpy).toHaveBeenCalledWith(
      'https://forms.gle/6YHpxwAJh6PAsyAQ6',
      '_blank',
      'noopener,noreferrer',
    )
  })
})
