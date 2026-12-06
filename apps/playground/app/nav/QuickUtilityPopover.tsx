/**
 * QuickUtilityPopover — compact gym-floor utility controls docked in AppRail's
 * bottom footer so athletes can flip Theme (light/dark/system), Units (kg/lb),
 * and Sound mute without leaving a workout or navigating to Settings.
 */

import { Laptop, Moon, Sun, Volume2, VolumeX } from 'lucide-react'
import { TEST_IDS } from '@/lib/testIds'
import { useAnalyticsUnitPreference } from '@bitcobblers/wod-wiki-ui'
import { Popover, PopoverContent, PopoverTrigger } from '@bitcobblers/wod-wiki-ui/primitives'
import { useTheme } from '@/contexts/ThemeProvider'
import { useAudioOptional } from '@/contexts/AudioContext'
import { cn } from '@/lib/utils'

export interface QuickUtilityPopoverProps {
  variant?: 'rail' | 'mobile-list'
}

export function QuickUtilityPopover({ variant = 'rail' }: QuickUtilityPopoverProps) {
  const { theme, setTheme } = useTheme()
  const { unit, setUnit } = useAnalyticsUnitPreference()
  const audio = useAudioOptional()
  const isMobileList = variant === 'mobile-list'

  const isDarkVisual =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches)

  const TriggerIcon = isDarkVisual ? Moon : Sun
  const audioEnabled = audio?.isEnabled ?? true

  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            data-variant="ghost"
            title="Quick settings (Theme, Units, Sound)"
            aria-label="Quick settings"
            data-testid={TEST_IDS.NAV_QUICK_UTILITIES}
            className={
              isMobileList
                ? 'flex w-full min-h-11 h-auto items-center justify-start gap-2.5 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-[13px] font-medium text-muted-foreground shadow-none transition-colors motion-reduce:transition-none hover:bg-muted/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring'
                : 'group relative flex w-[60px] h-auto flex-col items-center justify-center gap-0.5 rounded-lg border-0 bg-transparent px-1 py-1.5 text-muted-foreground shadow-none transition-colors motion-reduce:transition-none hover:bg-muted/60 hover:text-foreground data-[open]:bg-primary/12 data-[open]:text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring'
            }
          />
        }
      >
        <TriggerIcon className={isMobileList ? 'size-4 shrink-0' : 'size-[18px] shrink-0'} aria-hidden="true" />
        <span className={isMobileList ? 'min-w-0 flex-1 truncate' : 'text-xs leading-none font-medium'}>
          Quick
        </span>
      </PopoverTrigger>

      <PopoverContent
        side={isMobileList ? 'top' : 'right'}
        align="end"
        sideOffset={10}
        data-testid={TEST_IDS.NAV_QUICK_UTILITIES_POPOVER}
        className="w-64 space-y-3 p-3"
      >
        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.065em] text-muted-foreground">
            Theme
          </p>
          <div
            role="group"
            aria-label="Theme"
            className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/40 p-1"
          >
            {([
              { id: 'light', label: 'Light', Icon: Sun },
              { id: 'dark', label: 'Dark', Icon: Moon },
              { id: 'system', label: 'Auto', Icon: Laptop },
            ] as const).map(({ id, label, Icon }) => {
              const active = theme === id
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`quick-theme-${id}`}
                  onClick={() => setTheme(id)}
                  className={cn(
                    'flex min-h-8 max-lg:min-h-11 items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors motion-reduce:transition-none',
                    active
                      ? 'bg-card text-foreground shadow-2xs ring-1 ring-border/70'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.065em] text-muted-foreground">
            Units
          </p>
          <div
            role="group"
            aria-label="Units"
            className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted/40 p-1"
          >
            {(['kg', 'lb'] as const).map((u) => {
              const active = unit === u
              return (
                <button
                  key={u}
                  type="button"
                  aria-pressed={active}
                  data-testid={`quick-unit-${u}`}
                  onClick={() => setUnit(u)}
                  className={cn(
                    'flex min-h-8 max-lg:min-h-11 items-center justify-center rounded-md px-2 py-1 font-mono text-xs font-medium tabular-nums transition-colors motion-reduce:transition-none',
                    active
                      ? 'bg-card text-foreground shadow-2xs ring-1 ring-border/70'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {u}
                </button>
              )
            })}
          </div>
        </div>

        {audio && (
          <div className="border-t border-border/60 pt-2.5">
            <button
              type="button"
              aria-pressed={!audioEnabled}
              data-testid={TEST_IDS.QUICK_SOUND_TOGGLE}
              onClick={() => audio.toggleAudio()}
              className={cn(
                'flex w-full min-h-9 max-lg:min-h-11 items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors motion-reduce:transition-none',
                audioEnabled
                  ? 'border-border bg-card text-foreground hover:bg-muted/50'
                  : 'border-border/80 bg-muted/50 text-muted-foreground hover:text-foreground',
              )}
            >
              <span className="inline-flex items-center gap-2">
                {audioEnabled ? (
                  <Volume2 className="size-4 text-primary shrink-0" aria-hidden="true" />
                ) : (
                  <VolumeX className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
                )}
                <span>Timer sound</span>
              </span>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {audioEnabled ? 'On' : 'Muted'}
              </span>
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
