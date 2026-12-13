import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SettingsPage } from './SettingsPage'
import {
  PlaygroundProviderTree,
  setupPlaygroundTestHost,
  type PlaygroundHostHandle,
} from '@/testing/host'
import { reconcileNoteBlocks } from '@bitcobblers/wod-wiki-core'
import { audioService } from '@/services/AudioService'
import { TEST_IDS } from '@/lib/testIds'
import { getActiveSettingsBridge } from '@/agent/surfaceBridges'

// Real ThemeProvider / AudioProvider / DebugModeProvider / MemoryRouter /
// InMemoryStorage come from the test host tree — no module mocks.
let host: PlaygroundHostHandle

beforeEach(async () => {
  localStorage.clear()
  // The audio singleton caches its enabled flag; reset both the flag and
  // its persisted record so the system-tab switch starts checked.
  audioService.setEnabled(true)
  host = await setupPlaygroundTestHost()
})

afterEach(async () => {
  cleanup()
  mock.restore()
  document.documentElement.className = ''
  await host.cleanup()
})

// Synchronous on purpose: every test renders and queries in the same tick.
function renderSettings(initialPath = '/settings/appearance') {
  render(
    <PlaygroundProviderTree route={initialPath} routePath="/settings/:tab">
      <SettingsPage />
    </PlaygroundProviderTree>,
  )
}

describe('SettingsPage', () => {
  describe('Appearance Subroute', () => {
    it('renders the Appearance tab active by default and displays theme options', () => {
      renderSettings('/settings/appearance')

      expect(screen.getByText('Settings')).toBeDefined()

      // Interface Theme section
      expect(screen.getByText('Interface Theme')).toBeDefined()
      expect(screen.getByTestId('theme-option-system')).toBeDefined()
      expect(screen.getByTestId('theme-option-light')).toBeDefined()
      expect(screen.getByTestId('theme-option-dark')).toBeDefined()
    })

    it('changes theme when a theme card is clicked', () => {
      renderSettings('/settings/appearance')

      fireEvent.click(screen.getByTestId('theme-option-dark'))
      expect(localStorage.getItem('vite-ui-theme')).toBe('dark')
      expect(document.documentElement.classList.contains('dark')).toBe(true)

      fireEvent.click(screen.getByTestId('theme-option-light'))
      expect(localStorage.getItem('vite-ui-theme')).toBe('light')
      expect(document.documentElement.classList.contains('light')).toBe(true)
    })

  })

  describe('System Subroute', () => {
    it('renders the System tab with Audio, Debug, Telemetry, and Danger Zone controls', () => {
      renderSettings('/settings/system')

      expect(screen.getByText('Audio Feedback')).toBeDefined()
      expect(screen.getByTestId('sound-toggle')).toBeDefined()
      expect(screen.getByTestId('play-test-sound-btn')).toBeDefined()
      expect(screen.getByTestId('settings-support-link')).toBeDefined()

      expect(screen.getByText('Developer Diagnostics')).toBeDefined()
      expect(screen.getByTestId('debug-mode-toggle')).toBeDefined()

      expect(screen.getByText('Anonymous Telemetry')).toBeDefined()
      expect(screen.getByTestId('telemetry-toggle')).toBeDefined()

      expect(screen.getByText('Data & Cache (Danger Zone)')).toBeDefined()
      expect(screen.getByTestId('reset-cache-button')).toBeDefined()
    })

    it('toggles audio feedback switch and plays test chime', () => {
      renderSettings('/settings/system')
      const chimeSpy = spyOn(audioService, 'playSound').mockResolvedValue(undefined)

      const toggle = screen.getByTestId('sound-toggle')
      expect(toggle.getAttribute('aria-checked')).toBe('true')

      fireEvent.click(toggle)
      expect(audioService.isEnabled()).toBe(false)
      expect(toggle.getAttribute('aria-checked')).toBe('false')

      fireEvent.click(toggle)
      fireEvent.click(screen.getByTestId('play-test-sound-btn'))
      expect(chimeSpy.mock.calls.at(-1)?.[0]).toBe('chime')
    })

    it('toggles developer debug mode switch', () => {
      renderSettings('/settings/system')

      const toggle = screen.getByTestId('debug-mode-toggle')
      expect(toggle.getAttribute('aria-checked')).toBe('false')

      fireEvent.click(toggle)
      expect(localStorage.getItem('wod-wiki-debug-mode')).toBe('true')
      expect(toggle.getAttribute('aria-checked')).toBe('true')
    })

    it('defaults telemetry toggle to enabled and toggles to opt out', () => {
      renderSettings('/settings/system')
      const toggle = screen.getByTestId('telemetry-toggle')
      expect(toggle.getAttribute('aria-checked')).toBe('true')

      fireEvent.click(toggle)
      expect(localStorage.getItem('wodwiki.telemetry.consent')).toBe('denied')
      expect(toggle.getAttribute('aria-checked')).toBe('false')

      fireEvent.click(toggle)
      expect(localStorage.getItem('wodwiki.telemetry.consent')).toBe('granted')
      expect(toggle.getAttribute('aria-checked')).toBe('true')
    })

    it('opens confirmation modal when clicking Reset & Clear Cache', () => {
      renderSettings('/settings/system')

      fireEvent.click(screen.getByTestId('reset-cache-button'))

      expect(screen.getByText('Reset All Application Data?')).toBeDefined()
      expect(screen.getByText('Cancel')).toBeDefined()
      expect(screen.getByTestId('confirm-reset-button')).toBeDefined()

      // Cancel closes the dialog
      fireEvent.click(screen.getByText('Cancel'))
      expect(screen.queryByText('Reset All Application Data?')).toBeNull()
    })
  })

  describe('Storage & Sync Subroutes', () => {
    it('renders the Storage tab with the combined browser + Turso Sync card', () => {
      renderSettings('/settings/storage')

      expect(screen.getByText('Storage')).toBeDefined()
      expect(screen.getByTestId('storage-option-browser')).toBeDefined()
      // Turso Sync lives inside the combined card as a wide subsection.
      expect(screen.getByTestId('storage-option-turso')).toBeDefined()
      expect(screen.getByTestId('turso-connect-form')).toBeDefined()
      // Content sync is a separate page now.
      expect(screen.queryByText('Content Sources')).toBeNull()
    })

    it('validates pairing JSON import, populates credentials, and refuses same-URL restore while preserving local settings and notes (storage-restore-ui)', async () => {
      const saved = { kind: 'turso', url: 'libsql://saved.turso.io', authToken: 'saved-token' }
      localStorage.setItem('wodwiki.dataSettings.v1', JSON.stringify(saved))
      await host.storage.readwrite('notes').put({
        id: 'restore-keep',
        title: 'Restore Keep',
        rawContent: '# Restore Keep\n\nLocal note preserved.\n',
        sourceRevision: 1,
        blocks: {},
        createdAt: Date.now(),
      })

      renderSettings('/settings/storage')

      const pairingInput = screen.getByTestId('restore-pairing-input') as HTMLInputElement
      const invalidFile = new File(['{ not json'], 'broken.json', { type: 'application/json' })
      Object.defineProperty(invalidFile, 'text', { value: async () => '{ not json' })
      await act(async () => {
        fireEvent.change(pairingInput, { target: { files: [invalidFile] } })
      })

      await waitFor(() => {
        expect(screen.getByTestId('restore-pairing-error')).toBeDefined()
      })
      const urlInput = screen.getByRole('textbox', { name: /^Backup database URL$/ }) as HTMLInputElement
      expect(urlInput.value).toBe('')

      const validPairing = {
        wodWikiPairing: 1,
        kind: 'turso',
        url: 'libsql://pair-target.turso.io',
        authToken: 'pair-token-e2e',
        database: 'pair-target',
        schemaVersion: 32,
        createdAt: '2026-10-19T00:00:00.000Z',
      }
      const validFile = new File([JSON.stringify(validPairing)], 'pairing.json', { type: 'application/json' })
      Object.defineProperty(validFile, 'text', { value: async () => JSON.stringify(validPairing) })
      await act(async () => {
        fireEvent.change(pairingInput, { target: { files: [validFile] } })
      })

      await waitFor(() => {
        expect(urlInput.value).toBe(validPairing.url)
        expect((document.getElementById('restore-token') as HTMLInputElement).value).toBe(validPairing.authToken)
      })

      // Same-URL restore is refused and leaves settings + local note intact
      fireEvent.change(urlInput, { target: { value: 'libsql://saved.turso.io' } })
      fireEvent.change(document.getElementById('restore-token')!, { target: { value: 'other-token' } })
      fireEvent.click(screen.getByTestId('restore-button'))
      fireEvent.click(screen.getByTestId('restore-confirm-button'))

      await waitFor(() => {
        expect(screen.getByTestId('restore-error').textContent).toContain('already the active sync target')
      })
      expect(JSON.parse(localStorage.getItem('wodwiki.dataSettings.v1') ?? 'null')).toEqual(saved)
      const kept = await host.storage.readonly('notes').get('restore-keep')
      expect(kept?.id).toBe('restore-keep')
    })

    it('clears cached lazy feed bodies back to indexed while strictly preserving pinned and user-owned notes (E4)', async () => {
      const now = Date.now()
      const cachedRaw1 = '# Cached Feed 1\n\n```wod\n21-15-9\n```\n'
      await host.storage.readwrite('notes').putMany([
        {
          id: 'cached-feed-1',
          title: 'Cached Feed 1',
          rawContent: cachedRaw1,
          sourceRevision: 3,
          bodyVersion: 3,
          blocks: reconcileNoteBlocks(cachedRaw1, { sourceRevision: 3 }),
          createdAt: now,
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'sport-hyrox',
          retention: 'cached',
        },
        {
          id: 'cached-feed-2',
          title: 'Cached Feed 2',
          rawContent: '# Cached Feed 2\n',
          sourceRevision: 2,
          bodyVersion: 2,
          blocks: {},
          createdAt: now,
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'sport-hyrox',
          retention: 'cached',
        },
        {
          id: 'indexed-feed-1',
          title: 'Indexed Feed 1',
          rawContent: '',
          sourceRevision: 1,
          blocks: {},
          createdAt: now,
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'sport-hyrox',
          retention: 'indexed',
        },
        {
          id: 'sched-pinned-1',
          title: 'Scheduled Pinned',
          rawContent: '# Scheduled Pinned\n',
          sourceRevision: 2,
          bodyVersion: 2,
          blocks: {},
          createdAt: now,
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'sport-hyrox',
          retention: 'schedule-pinned',
        },
        {
          id: 'sess-pinned-1',
          title: 'Session Pinned',
          rawContent: '# Session Pinned\n',
          sourceRevision: 1,
          bodyVersion: 1,
          blocks: {},
          createdAt: now,
          seedOrigin: 'seed',
          feedOrigin: 'feed',
          feedSourceId: 'sport-hyrox',
          retention: 'session-pinned',
        },
        {
          id: 'user-note-1',
          title: 'User Note',
          rawContent: '# My Personal Workout\n',
          sourceRevision: 1,
          blocks: {},
          createdAt: now,
          seedOrigin: 'user',
        },
      ])

      renderSettings('/settings/storage')

      const clearBtn = await waitFor(() => {
        const btn = screen.getByTestId(TEST_IDS.CLEAR_LAZY_CACHE_BTN) as HTMLButtonElement
        expect(btn.textContent).toContain('(2)')
        expect(btn.disabled).toBe(false)
        return btn
      })

      // Inline confirmation + cancel leaves everything intact
      fireEvent.click(clearBtn)
      fireEvent.click(screen.getByTestId(TEST_IDS.CLEAR_LAZY_CACHE_CANCEL_BTN))
      const stillCached = await host.storage.readonly('notes').get('cached-feed-1')
      expect(stillCached?.retention).toBe('cached')
      expect(stillCached?.rawContent).toContain('Cached Feed 1')

      // Confirm clear resets only retention === 'cached' feed notes
      fireEvent.click(screen.getByTestId(TEST_IDS.CLEAR_LAZY_CACHE_BTN))
      await act(async () => {
        fireEvent.click(screen.getByTestId(TEST_IDS.CLEAR_LAZY_CACHE_CONFIRM_BTN))
      })

      await waitFor(() => {
        const status = screen.getByTestId(TEST_IDS.CLEAR_LAZY_CACHE_STATUS)
        expect(status.textContent).toContain('Cleared 2 cached lazy bodies')
        expect(status.textContent).toContain('Preserved 2 pinned and 1 user-owned note')
      })
      const postBtn = screen.getByTestId(TEST_IDS.CLEAR_LAZY_CACHE_BTN) as HTMLButtonElement
      expect(postBtn.textContent).toContain('(0)')
      expect(postBtn.disabled).toBe(true)

      const reset1 = await host.storage.readonly('notes').get('cached-feed-1')
      const reset2 = await host.storage.readonly('notes').get('cached-feed-2')
      expect(reset1?.retention).toBe('indexed')
      expect(reset1?.rawContent).toBe('')
      expect(reset1?.bodyVersion).toBeUndefined()
      expect(reset2?.retention).toBe('indexed')
      expect(reset2?.rawContent).toBe('')
      expect(reset2?.bodyVersion).toBeUndefined()

      const keptSched = await host.storage.readonly('notes').get('sched-pinned-1')
      const keptSess = await host.storage.readonly('notes').get('sess-pinned-1')
      const keptUser = await host.storage.readonly('notes').get('user-note-1')
      expect(keptSched?.retention).toBe('schedule-pinned')
      expect(keptSched?.rawContent).toBe('# Scheduled Pinned\n')
      expect(keptSess?.retention).toBe('session-pinned')
      expect(keptSess?.rawContent).toBe('# Session Pinned\n')
      expect(keptUser?.rawContent).toBe('# My Personal Workout\n')
      expect(keptUser?.retention).toBeUndefined()
    })
  })

  describe('WW-237: Appearance radiogroup accessibility and keyboard navigation', () => {
    it('exposes role=radiogroup, role=radio, aria-checked, roving tabIndex, and arrow-key navigation for theme and FAB alignment', () => {
      renderSettings('/settings/appearance')

      const themeGroup = screen.getByRole('radiogroup', { name: 'Interface Theme' })
      expect(themeGroup).toBeDefined()
      const systemBtn = screen.getByTestId('theme-option-system')
      const lightBtn = screen.getByTestId('theme-option-light')
      const darkBtn = screen.getByTestId('theme-option-dark')

      expect(systemBtn.getAttribute('role')).toBe('radio')
      expect(lightBtn.getAttribute('role')).toBe('radio')
      expect(darkBtn.getAttribute('role')).toBe('radio')
      expect(lightBtn.getAttribute('aria-checked')).toBe('true')
      expect(lightBtn.getAttribute('tabindex')).toBe('0')
      expect(systemBtn.getAttribute('aria-checked')).toBe('false')
      expect(systemBtn.getAttribute('tabindex')).toBe('-1')

      lightBtn.focus()
      fireEvent.keyDown(lightBtn, { key: 'ArrowRight' })
      expect(darkBtn.getAttribute('aria-checked')).toBe('true')
      expect(localStorage.getItem('vite-ui-theme')).toBe('dark')
      expect(document.activeElement).toBe(darkBtn)

      fireEvent.keyDown(darkBtn, { key: 'ArrowRight' })
      expect(systemBtn.getAttribute('aria-checked')).toBe('true')
      expect(localStorage.getItem('vite-ui-theme')).toBe('system')
      expect(document.activeElement).toBe(systemBtn)

      const fabGroup = screen.getByRole('radiogroup', { name: 'Actions Button Position' })
      expect(fabGroup).toBeDefined()
      const rightBtn = screen.getByTestId('fab-alignment-right')
      const leftBtn = screen.getByTestId('fab-alignment-left')
      expect(rightBtn.getAttribute('role')).toBe('radio')
      expect(leftBtn.getAttribute('role')).toBe('radio')
      expect(rightBtn.getAttribute('aria-checked')).toBe('true')
      expect(leftBtn.getAttribute('aria-checked')).toBe('false')

      rightBtn.focus()
      fireEvent.keyDown(rightBtn, { key: 'ArrowLeft' })
      expect(leftBtn.getAttribute('aria-checked')).toBe('true')
      expect(document.activeElement).toBe(leftBtn)
    })
  })

  describe('WW-241: Settings/System WebMCP introspection bridge', () => {
    it('registers structured system settings state and tracks reset confirmation dialog open/close', () => {
      renderSettings('/settings/system')

      const bridge = getActiveSettingsBridge()
      expect(bridge).not.toBeNull()
      expect(bridge?.getSnapshot()).toMatchObject({
        section: 'system',
        audioEnabled: true,
        debugMode: false,
        telemetryConsent: true,
        resetDialogOpen: false,
      })

      fireEvent.click(screen.getByTestId('reset-cache-button'))
      expect(getActiveSettingsBridge()?.getSnapshot().resetDialogOpen).toBe(true)

      fireEvent.click(screen.getByText('Cancel'))
      expect(getActiveSettingsBridge()?.getSnapshot().resetDialogOpen).toBe(false)

      cleanup()
      expect(getActiveSettingsBridge()).toBeNull()
    })
  })

  describe('WW-209: Saved Queries subroute (/settings/queries)', () => {
    it('renders the Saved Queries settings panel with surface selector and allows switching surfaces', () => {
      renderSettings('/settings/queries')

      expect(screen.getByTestId('settings-queries-section')).toBeDefined()
      expect(screen.getByText('Saved Queries')).toBeDefined()
      expect(screen.getByTestId('query-settings-wql')).toBeDefined()

      const sessionsSurfaceBtn = screen.getByTestId('settings-queries-surface-/sessions')
      fireEvent.click(sessionsSurfaceBtn)
      expect(sessionsSurfaceBtn.getAttribute('aria-pressed')).toBe('true')
    })
  })

})
