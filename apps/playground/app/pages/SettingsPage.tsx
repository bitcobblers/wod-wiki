/**
 * SettingsPage — /settings, /settings/appearance, /settings/profile, /settings/storage,
 * /settings/sync, /settings/system, /settings/sound-profiles
 *
 * Dedicated settings surface for Wod Wiki, replacing the header "…" dropdown
 * configuration options.
 *
 *   - /settings/appearance (default): Interface theme (System / Light / Dark)
 *     and mobile actions button position (Bottom left / Bottom right).
 *   - /settings/profile: avatar, display name, birth date, and body metrics
 *     (weight/height with unit toggles) for the single local membership.
 *   - /settings/storage: storage location (this browser / direct Turso) with
 *     connect/migrate controls. Where data LIVES.
 *   - /settings/sync: content seed sources — per-source status + sync,
 *     Sync All, and custom source registration. Where content COMES FROM.
 *   - /settings/system: About (build version + GitHub release link), audio
 *     feedback (sound effects & test chime), developer debug mode toggle, and
 *     "Reset & Clear Cache" danger zone.
 *   - /settings/sound-profiles: named sets of sound rules (trigger
 *     notation + sound) selected per note or per block via sound tags.
 *
 * Per-surface query configuration (the landing default query, the
 * Where-stored scope favorites, the Group-By favorites and the saved
 * navigation links) lives with the page it configures — it is edited in
 * that page's own query settings, not here.
 */

import { useState, useEffect, useCallback, type SyntheticEvent } from 'react'
import { TEST_IDS } from '@/lib/testIds'
import { useLocation } from 'react-router-dom'
import { registerActiveSettingsBridge } from '@/agent/surfaceBridges'
import { clearWebMcpToolLogs, useWebMcpInspectorState } from '../agent/toolLogStore'
import {
  Sun,
  Moon,
  Laptop,
  Volume2,
  VolumeX,
  Bug,
  AlertTriangle,
  RotateCcw,
  Check,
  Search,
  PanelRight,
  PanelLeft,
  Plus,
  Trash2,
  Info,
  ExternalLink,
  Activity,
} from 'lucide-react'
import { useTelemetry } from '@/services/telemetry'
import { APP_VERSION, releaseUrlFor } from '../lib/appVersion'
import { StickyPageHeader } from '@/panels/page-shells/StickyPageHeader'
import { useTheme } from '@/contexts/ThemeProvider'
import { useAudio } from '@/contexts/AudioContext'
import { useDebugMode } from '@/contexts/DebugModeContext'
import { useFabAlignment, FAB_ALIGNMENT_OPTIONS } from '../lib/fabAlignment'
import { QUERY_CONFIG_SURFACES } from '../lib/queryConfigSurfaces'
import { QuerySettingsPanel } from '../components/organisms/wql/QuerySettingsDialog'
import { resetUserData } from '../services/resetUserData'
import { ProfileSection } from './ProfileSection'
import { DataSection } from './DataSection'
import { SyncSection } from './SyncSection'
import { SoundProfilesSettingsSection } from './SoundProfilesSettingsSection'
import { CalcAuthoringPanel } from '@/components/organisms/calc-authoring/CalcAuthoringPanel'
import { BUY_ME_A_COFFEE_URL, BuyMeACoffeeIcon } from '../components/atoms/BuyMeACoffee'
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  DialogFooter,
  DialogHeader,
  RadioCardGroup,
  Switch,
  SwitchThumb,
} from '@bitcobblers/wod-wiki-ui/primitives'
import { cn } from '@/lib/utils'
import { readDataSettings, storageBackend, storageService } from '@/services/storage'
import type { Tag, TagTypeRecord } from '@/types/storage'

type SettingsTab =
  | 'appearance'
  | 'profile'
  | 'storage'
  | 'sync'
  | 'queries'
  | 'tags'
  | 'sound-profiles'
  | 'calcs'
  | 'system'

export function SettingsPage() {
  const location = useLocation()
  const { theme } = useTheme()
  const [fabAlignment] = useFabAlignment()
  const { isEnabled: audioEnabled } = useAudio()
  const { isDebugMode: debugMode } = useDebugMode()
  const { consent: telemetryConsent } = useTelemetry()
  const { tools: webMcpTools, logs: webMcpLogs } = useWebMcpInspectorState()
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false)

  // Determine active tab based on route; default to appearance
  const activeTab: SettingsTab = location.pathname.endsWith('/system')
    ? 'system'
    : location.pathname.endsWith('/profile')
      ? 'profile'
      : location.pathname.endsWith('/storage')
        ? 'storage'
        : location.pathname.endsWith('/sync')
          ? 'sync'
          : location.pathname.endsWith('/queries')
            ? 'queries'
            : location.pathname.endsWith('/tags')
              ? 'tags'
              : location.pathname.endsWith('/sound-profiles')
                ? 'sound-profiles'
                : location.pathname.endsWith('/calcs')
                  ? 'calcs'
                  : 'appearance'

  const savedSettings = readDataSettings()
  const resetTarget =
    storageBackend === 'api'
      ? 'your Wod Wiki server'
      : savedSettings.state === 'turso'
        ? `your Turso database (${savedSettings.url})`
        : null

  useEffect(() => {
    const snapshot = {
      section: activeTab,
      theme,
      fabAlignment,
      audioEnabled,
      debugMode,
      telemetryConsent,
      storageBackend,
      resetTarget,
      resetDialogOpen: isResetConfirmOpen,
      webMcpToolCount: webMcpTools.length,
      webMcpLogCount: webMcpLogs.length,
      recentTools: webMcpTools.slice(0, 20).map((t) => ({
        name: t.name,
        scope: t.scope,
        tier: t.tier,
      })),
    }
    return registerActiveSettingsBridge({
      getSnapshot: () => snapshot,
    })
  }, [
    activeTab,
    theme,
    fabAlignment,
    audioEnabled,
    debugMode,
    telemetryConsent,
    resetTarget,
    isResetConfirmOpen,
    webMcpTools,
    webMcpLogs,
  ])

  const renderSection = () => {
    switch (activeTab) {
      case 'profile':
        return <ProfileSection />
      case 'storage':
        return <DataSection />
      case 'sync':
        return <SyncSection />
      case 'queries':
        return <QueriesSection />
      case 'tags':
        return <TagsSettingsSection />
      case 'sound-profiles':
        return <SoundProfilesSettingsSection />
      case 'calcs':
        return <CalcAuthoringPanel />
      case 'system':
        return (
          <SystemSection
            isResetConfirmOpen={isResetConfirmOpen}
            setIsResetConfirmOpen={setIsResetConfirmOpen}
          />
        )
      case 'appearance':
      default:
        return <AppearanceSection />
    }
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-background">
      <StickyPageHeader
        title="Settings"
        subtitle="Manage profile, appearance, audio, and system preferences"
      />

      {/* Page Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <div className="max-w-4xl mx-auto space-y-8">
          {renderSection()}
        </div>
      </div>
    </div>
  )
}

// ── Saved Queries Section ─────────────────────────────────────────────────────

function QueriesSection() {
  const [selectedSurfaceId, setSelectedSurfaceId] = useState<string>(
    QUERY_CONFIG_SURFACES[0]?.id ?? '/journal',
  )
  const activeSurface =
    QUERY_CONFIG_SURFACES.find((s) => s.id === selectedSurfaceId) ?? QUERY_CONFIG_SURFACES[0]!

  return (
    <div className="space-y-6" data-testid={TEST_IDS.SETTINGS_QUERIES_SECTION}>
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-foreground">Saved Queries</h2>
          <p className="text-sm text-muted-foreground">
            Configure landing default WQL queries, scope favorites, Group-By options, and saved
            navigation shortcuts for each surface.
          </p>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Query surface selector">
          {QUERY_CONFIG_SURFACES.map((surface) => {
            const isSelected = surface.id === activeSurface.id
            return (
              <button
                key={surface.id}
                type="button"
                data-testid={`settings-queries-surface-${surface.id}`}
                aria-pressed={isSelected}
                onClick={() => setSelectedSurfaceId(surface.id)}
                className={cn(
                  'px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors',
                  isSelected
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/40',
                )}
              >
                {surface.label}
              </button>
            )
          })}
        </div>

        <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <QuerySettingsPanel key={activeSurface.id} surface={activeSurface} />
        </div>
      </section>
    </div>
  )
}

// ── Appearance Section ─────────────────────────────────────────────────────────

function AppearanceSection() {
  const { theme, setTheme } = useTheme()
  const [fabAlignment, setFabAlignment] = useFabAlignment()
  const fabAlignmentIcons = { right: PanelRight, left: PanelLeft } as const

  const themeOptions = [
    {
      value: 'system' as const,
      label: 'System',
      description: 'Follows your operating system color scheme preferences',
      icon: Laptop,
      isDefault: true,
      testId: 'theme-option-system',
    },
    {
      value: 'light' as const,
      label: 'Light',
      description: 'Crisp light background with dark text for high daytime readability',
      icon: Sun,
      testId: 'theme-option-light',
    },
    {
      value: 'dark' as const,
      label: 'Dark',
      description: 'Relaxed dark background for lower eye strain in low-light settings',
      icon: Moon,
      testId: 'theme-option-dark',
    },
  ]

  const fabOptions = FAB_ALIGNMENT_OPTIONS.map((option) => ({
    value: option.id,
    label: option.label,
    description: option.description,
    icon: fabAlignmentIcons[option.id],
    isDefault: option.id === 'right',
    testId: `fab-alignment-${option.id}`,
  }))

  return (
    <div className="space-y-8">
      {/* 1. Interface Theme */}
      <section className="space-y-4">
        <div>
          <h2 id="settings-theme-heading" className="text-base font-semibold text-foreground">
            Interface Theme
          </h2>
          <p className="text-sm text-muted-foreground">
            Select your preferred color theme. Changes are saved and applied immediately.
          </p>
        </div>

        <RadioCardGroup
          ariaLabelledBy="settings-theme-heading"
          className="grid-cols-1 sm:grid-cols-3"
          options={themeOptions}
          value={theme}
          onValueChange={setTheme}
          renderOption={(option, { selected }) => {
            const Icon = option.icon
            return (
              <>
                <div className="w-full flex items-center justify-between mb-3">
                  <div
                    className={cn(
                      'p-2 rounded-lg',
                      selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground',
                    )}
                  >
                    <Icon className="size-5" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {option.isDefault && (
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                        Default
                      </span>
                    )}
                    <div
                      className={cn(
                        'size-4 rounded-full border flex items-center justify-center transition-colors',
                        selected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-muted-foreground/40',
                      )}
                    >
                      {selected && <Check className="size-2.5 stroke-[3]" />}
                    </div>
                  </div>
                </div>

                <div className="font-semibold text-foreground text-sm">{option.label}</div>
                <div className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  {option.description}
                </div>
              </>
            )
          }}
        />
      </section>

      {/* 2. Actions Button Position */}
      <section className="space-y-4 pt-4 border-t border-border/50">
        <div>
          <h2
            id="settings-fab-alignment-heading"
            className="text-base font-semibold text-foreground flex items-center gap-2"
          >
            <Search className="size-4 text-primary" />
            Actions Button Position
          </h2>
          <p className="text-sm text-muted-foreground">
            On phones, search and page actions float as a button cluster at the bottom of the
            screen. Place the cluster near your dominant thumb.
          </p>
        </div>

        <RadioCardGroup
          ariaLabelledBy="settings-fab-alignment-heading"
          className="grid-cols-1 sm:grid-cols-2"
          options={fabOptions}
          value={fabAlignment}
          onValueChange={setFabAlignment}
          renderOption={(option, { selected }) => {
            const Icon = option.icon
            return (
              <>
                <div className="w-full flex items-center justify-between mb-3">
                  <div
                    className={cn(
                      'p-2 rounded-lg',
                      selected ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground',
                    )}
                  >
                    <Icon className="size-5" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {option.isDefault && (
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                        Default
                      </span>
                    )}
                    <div
                      className={cn(
                        'size-4 rounded-full border flex items-center justify-center transition-colors',
                        selected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-muted-foreground/40',
                      )}
                    >
                      {selected && <Check className="size-2.5 stroke-[3]" />}
                    </div>
                  </div>
                </div>

                <div className="font-semibold text-foreground text-sm">{option.label}</div>
                <div className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  {option.description}
                </div>
              </>
            )
          }}
        />
      </section>
    </div>
  )
}

// ── System Section ────────────────────────────────────────────────────────────

function SystemSection({
  isResetConfirmOpen,
  setIsResetConfirmOpen,
}: {
  isResetConfirmOpen: boolean
  setIsResetConfirmOpen: (open: boolean) => void
}) {
  const { isEnabled: isAudioEnabled, toggleAudio, playTestSound } = useAudio()
  const { isDebugMode, toggleDebugMode } = useDebugMode()
  const { consent: isTelemetryConsent, setConsent: setTelemetryConsent } = useTelemetry()
  const [isResetting, setIsResetting] = useState(false)
  const [resetError, setResetError] = useState<string | null>(null)

  const savedSettings = readDataSettings()
  const resetTarget =
    storageBackend === 'api'
      ? 'your Wod Wiki server'
      : savedSettings.state === 'turso'
        ? `your Turso database (${savedSettings.url})`
        : null

  const handleConfirmReset = async () => {
    setIsResetting(true)
    setResetError(null)
    try {
      await resetUserData()
      window.location.reload()
    } catch (err) {
      // A failed wipe must not reload into a half-reset state; the saved
      // connection is untouched (preserved by the reset service).
      setResetError(err instanceof Error ? err.message : String(err))
      setIsResetting(false)
    }
  }

  return (
    <div className="space-y-8">
      {/* 0. About — build version + link to the GitHub release */}
      <section className="space-y-4" data-testid="settings-about">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Info className="size-4 text-primary" />
            About
          </h2>
          <p className="text-sm text-muted-foreground">
            Build version and release information for this playground.
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-foreground font-mono">v{APP_VERSION}</p>
              <p className="text-xs text-muted-foreground">Wod Wiki playground build</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              render={
                <a
                  href={releaseUrlFor(APP_VERSION)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="settings-release-link"
                />
              }
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
              <span>Release notes</span>
            </Button>
          </div>
          <div className="pt-3 border-t border-border/50 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-foreground">Support WOD Wiki</p>
              <p className="text-xs text-muted-foreground">
                WOD Wiki is local-first and open source — support development on Buy Me a Coffee.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              render={
                <a
                  href={BUY_ME_A_COFFEE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={TEST_IDS.SETTINGS_SUPPORT_LINK}
                />
              }
            >
              <BuyMeACoffeeIcon className="size-4" aria-hidden="true" />
              <span>Buy Me a Coffee</span>
            </Button>
          </div>
        </div>
      </section>

      {/* 1. Audio Feedback */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            {isAudioEnabled ? (
              <Volume2 className="size-4 text-primary" />
            ) : (
              <VolumeX className="size-4 text-muted-foreground" />
            )}
            Audio Feedback
          </h2>
          <p className="text-sm text-muted-foreground">
            Configure sound effects for workout timers, interval countdowns, and completion cues.
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <label htmlFor="sound-switch" className="text-sm font-medium text-foreground cursor-pointer">
                Workout Sound Effects
              </label>
              <p className="text-xs text-muted-foreground">
                Play countdown beeps, interval alerts, and workout finish chimes
              </p>
            </div>
            <Switch
              id="sound-switch"
              data-testid="sound-toggle"
              checked={isAudioEnabled}
              onCheckedChange={() => toggleAudio()}
            >
              <SwitchThumb />
            </Switch>
          </div>

          <div className="pt-3 border-t border-border/50 flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Test audio output device</span>
            <Button
              variant="outline"
              size="sm"
              onClick={playTestSound}
              disabled={!isAudioEnabled}
              data-testid="play-test-sound-btn"
              className="gap-2"
            >
              <Volume2 className="size-3.5" />
              <span>Play Test Chime</span>
            </Button>
          </div>
        </div>
      </section>

      {/* 2. Developer & Diagnostics */}
      <section className="space-y-4 pt-4 border-t border-border/50">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Bug className="size-4 text-primary" />
            Developer Diagnostics
          </h2>
          <p className="text-sm text-muted-foreground">
            Logging and runtime inspection tools for Whiteboard scripts and execution trees.
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <label htmlFor="debug-switch" className="text-sm font-medium text-foreground cursor-pointer">
                Debug Mode
              </label>
              <p className="text-xs text-muted-foreground">
                Output verbose AST compilation and runtime execution traces to browser console
              </p>
            </div>
            <Switch
              id="debug-switch"
              data-testid="debug-mode-toggle"
              checked={isDebugMode}
              onCheckedChange={() => toggleDebugMode()}
            >
              <SwitchThumb />
            </Switch>
          </div>
        </div>

        {isDebugMode && <WebMcpToolsDebugCard />}
      </section>

      {/* 3. Anonymous Telemetry */}
      <section className="space-y-4 pt-4 border-t border-border/50" data-testid="settings-telemetry">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Activity className="size-4 text-primary" />
            Anonymous Telemetry
          </h2>
          <p className="text-sm text-muted-foreground">
            Anonymous usage telemetry is internal to Wod Wiki only. It helps us improve timer accuracy, workout execution, and query reliability. Your data will never be sold or shared with third parties.
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <label htmlFor="telemetry-switch" className="text-sm font-medium text-foreground cursor-pointer">
                Share Anonymous Usage Statistics
              </label>
              <p className="text-xs text-muted-foreground">
                Sends anonymous feature usage events. Turn off to opt out at any time.
              </p>
            </div>
            <Switch
              id="telemetry-switch"
              data-testid="telemetry-toggle"
              checked={isTelemetryConsent}
              onCheckedChange={setTelemetryConsent}
            >
              <SwitchThumb />
            </Switch>
          </div>
        </div>
      </section>

      {/* 4. Data & Storage / Danger Zone */}
      <section className="space-y-4 pt-4 border-t border-border/50">
        <div>
          <h2 className="text-base font-semibold text-destructive flex items-center gap-2">
            <AlertTriangle className="size-4 text-destructive" />
            Data & Cache (Danger Zone)
          </h2>
          <p className="text-sm text-muted-foreground">
            Manage your local database storage and reset client state.
          </p>
        </div>

        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 sm:p-5 space-y-4">
          <div className="space-y-1">
            <div className="font-semibold text-sm text-foreground">Reset & Clear Cache</div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {resetTarget ? (
                <>
                  Wipes ALL data stored in {resetTarget}: notes, workouts, custom efforts, recorded
                  results, and attachments, plus this browser's localStorage preferences. Your separate
                  IndexedDB copy is kept. Bundled core content re-imports automatically on the next
                  launch; community and custom libraries must be re-synced from Settings &gt; Sync.
                  Your connection settings are preserved.
                </>
              ) : (
                <>
                  Wipes all durable data stores including IndexedDB (notes, workouts, custom efforts,
                  recorded results, and attachments) and resets all localStorage preferences. The application
                  returns to a fresh first-run state: the core playground content re-imports automatically on
                  the next launch, and community/custom libraries wait for you in Settings &gt; Sync.
                </>
              )}
            </p>
          </div>

          <div>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setIsResetConfirmOpen(true)}
              data-testid="reset-cache-button"
              className="gap-2"
            >
              <RotateCcw className="size-4" />
              <span>Reset & Clear Cache</span>
            </Button>
          </div>
        </div>
      </section>

      <AlertDialog
        open={isResetConfirmOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !isResetting) setIsResetConfirmOpen(false)
        }}
      >
        <AlertDialogBackdrop />
        <AlertDialogContent
          className="sm:max-w-md"
          data-testid="reset-confirmation-modal"
        >
          <DialogHeader>
            <AlertDialogTitle className="flex items-center gap-2.5 text-destructive font-semibold text-base">
              <AlertTriangle className="size-5" aria-hidden="true" />
              Reset All Application Data?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground leading-relaxed">
              {resetTarget ? (
                <>
                  This permanently deletes every note, result, cached effort, and local setting stored
                  in {resetTarget}. It cannot be undone.
                </>
              ) : (
                <>
                  This action will permanently wipe every note, result, cached effort, and local setting
                  from your browser storage. This returns Wod Wiki to its first-run state and cannot be undone.
                </>
              )}
            </AlertDialogDescription>
          </DialogHeader>
          {resetError && (
            <p role="alert" className="text-xs text-destructive" data-testid="reset-error">
              Reset failed: {resetError} — your data and connection were left untouched; try again.
            </p>
          )}
          <DialogFooter className="pt-2">
            <AlertDialogClose disabled={isResetting}>
              Cancel
            </AlertDialogClose>
            <AlertDialogClose
              value="confirm"
              data-variant="destructive"
              disabled={isResetting}
              action={() => handleConfirmReset()}
              data-testid="confirm-reset-button"
              data-agent-confirm="Permanently wipes all notes, workout results, custom efforts, and local settings"
              className="gap-2"
            >
              {isResetting ? (
                <span>Resetting…</span>
              ) : (
                <>
                  <RotateCcw className="size-4" aria-hidden="true" />
                  <span>Yes, Reset Everything</span>
                </>
              )}
            </AlertDialogClose>
          </DialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ── Tag Types Section ────────────────────────────────────────────────────────

/**
 * The taxonomy: the kinds of tag that exist.
 *
 * The tags themselves — what each one contributes — are authored on the
 * Tags page (/tags). This section administers the classification dimensions
 * the kinds are drawn from: the note frontmatter typeahead offers them, and
 * a tag picks one as its kind.
 */
function TagsSettingsSection() {
  const [tagTypes, setTagTypes] = useState<TagTypeRecord[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [newTypeName, setNewTypeName] = useState('')
  const [newTypeLabel, setNewTypeLabel] = useState('')
  const [newTypeColor, setNewTypeColor] = useState('#3b82f6')
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(async () => {
    try {
      const [types, allTags] = await Promise.all([
        storageService.getAllTagTypes(),
        storageService.getAllTags(),
      ])
      setTagTypes(types)
      setTags(allTags)
    } catch {
      // Fallback
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const handleAddType = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    const name = newTypeName.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-')
    const label = newTypeLabel.trim()
    if (!name || !label) {
      setError('Both type name and display label are required')
      return
    }
    if (tagTypes.some((t) => t.name.toLowerCase() === name)) {
      setError(`Tag type "${name}" already exists`)
      return
    }
    setError(null)
    const newRecord: TagTypeRecord = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      name,
      label,
      color: newTypeColor,
      createdAt: Date.now(),
    }
    await storageService.putTagType(newRecord)
    setNewTypeName('')
    setNewTypeLabel('')
    await reload()
  }

  const handleDeleteType = async (type: TagTypeRecord) => {
    const isUsed = tags.some((t) => t.type?.toLowerCase() === type.name.toLowerCase())
    if (isUsed) {
      setError(`Cannot delete tag type "${type.label}" while tags are assigned to it`)
      return
    }
    setError(null)
    await storageService.deleteTagType(type.id)
    await reload()
  }


  return (
    <div className="space-y-8">
      {/* 1. Tag Types Card */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-foreground">Tag Types</h2>
          <p className="text-sm text-muted-foreground">
            The kinds of tag that exist. A tag picks one as its kind, and note frontmatter
            properties matching a type name provide typeahead suggestions. The tags themselves —
            and what they contribute — are authored on the{' '}
            <span className="font-mono">/tags</span> page.
          </p>
        </div>

        <div className="p-4 sm:p-5 rounded-xl border border-border bg-card shadow-xs space-y-4">
          <form onSubmit={handleAddType} className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[160px]">
              <label htmlFor="tag-type-name-input" className="block text-xs font-medium text-muted-foreground mb-1">Type Name</label>
              <input
                id="tag-type-name-input"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'tag-type-form-error' : undefined}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs outline-none focus:border-primary font-mono"
                placeholder="Type name (e.g. discipline)"
                value={newTypeName}
                onChange={(e) => setNewTypeName(e.target.value)}
              />
            </div>
            <div className="flex-1 min-w-[160px]">
              <label htmlFor="tag-type-label-input" className="block text-xs font-medium text-muted-foreground mb-1">Display Label</label>
              <input
                id="tag-type-label-input"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'tag-type-form-error' : undefined}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs outline-none focus:border-primary"
                placeholder="Display label (e.g. Discipline)"
                value={newTypeLabel}
                onChange={(e) => setNewTypeLabel(e.target.value)}
              />
            </div>
            <div className="w-24">
              <label htmlFor="tag-type-color-input" className="block text-xs font-medium text-muted-foreground mb-1">Color</label>
              <input
                id="tag-type-color-input"
                type="color"
                className="w-full h-9 p-1 rounded-md border border-input bg-background cursor-pointer"
                value={newTypeColor}
                onChange={(e) => setNewTypeColor(e.target.value)}
              />
            </div>
            <Button type="submit" size="sm" className="h-9">
              <Plus className="size-3.5 mr-1" /> Add Type
            </Button>
          </form>
          {error && (
            <p id="tag-type-form-error" role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}

          <div className="border-t border-border pt-3">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Registered Types</h3>
            {tagTypes.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">No custom tag types created yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {tagTypes.map((type) => {
                  const count = tags.filter((t) => t.type?.toLowerCase() === type.name.toLowerCase()).length
                  return (
                    <div key={type.id} className="flex items-center justify-between p-2.5 rounded-lg border border-border/70 bg-background/50 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="size-2.5 rounded-full shrink-0" style={{ backgroundColor: type.color || '#3b82f6' }} />
                        <span className="font-semibold truncate">{type.label}</span>
                        <span className="text-muted-foreground font-mono text-[11px] truncate">({type.name})</span>
                        <span className="rounded bg-muted px-1.5 py-0.2 text-[10px] text-muted-foreground">{count}</span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete tag type ${type.label}`}
                        disabled={count > 0}
                        title={count > 0 ? `Cannot delete type while ${count} tag(s) are assigned` : `Delete unused tag type`}
                        className={cn(
                          "p-1 rounded transition",
                          count > 0 ? "text-muted-foreground/30 cursor-not-allowed" : "text-muted-foreground hover:text-destructive cursor-pointer"
                        )}
                        onClick={() => handleDeleteType(type)}
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </section>

    </div>
  )
}

function WebMcpToolsDebugCard() {
  const { tools, logs } = useWebMcpInspectorState()
  return (
    <div
      data-testid="webmcp-debug-inspector"
      className="rounded-xl border border-border bg-card p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            Registered WebMCP Tools ({tools.length})
          </h3>
          <p className="text-xs text-muted-foreground">
            Live tools exposed on <code className="font-mono">document.modelContext</code> for browser AI agents
          </p>
        </div>
        {logs.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => clearWebMcpToolLogs()}
          >
            Clear Log
          </Button>
        )}
      </div>

      <div className="max-h-56 overflow-y-auto divide-y divide-border/60 rounded-lg border border-border/60 bg-background/50">
        {tools.map((tool) => (
          <div key={tool.name} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
            <div className="min-w-0">
              <div className="font-mono font-semibold text-foreground truncate">{tool.name}</div>
              <div className="text-muted-foreground truncate">{tool.title}</div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
                {tool.scope}
              </span>
              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                Tier {tool.tier}
              </span>
            </div>
          </div>
        ))}
      </div>

      {logs.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Recent Invocations
          </div>
          <div className="max-h-40 overflow-y-auto divide-y divide-border/50 rounded-lg border border-border/60 bg-background/50">
            {logs.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px]">
                <span className="font-mono font-medium text-foreground truncate">{item.toolName}</span>
                <span className="font-mono text-muted-foreground truncate flex-1">{item.argsPreview}</span>
                <span className={item.ok ? 'text-green-600 font-semibold' : 'text-destructive font-semibold'}>
                  {item.ok ? `${item.durationMs}ms` : 'ERR'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
