/**
 * HomeOwnershipSection.tsx — Section 02 ("Own your data.") on the home page.
 *
 * Thin view over `buildOwnershipTiersModel`: renders a calm practitioner
 * storage status strip (linking to `/settings/storage` and sync/publishing
 * guides) and a flat 3-column comparison (`Browser-local`, `Self-hosted`,
 * `Managed hosting`). Destructive reset and OAuth controls stay on
 * `/settings/storage` and `/legacy`.
 */

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Cloud, HardDrive, Server } from 'lucide-react'
import { TEST_IDS } from '@/lib/testIds'
import { cn } from '@/lib/utils'
import { HOME_EVENTS, telemetry } from '@/services/telemetry'
import { readDataSettings, storageBackend, storageService } from '@/services/storage'
import { subscribeStorageUpdate } from '@/services/storage/storageUpdate'
import { subscribeFeedUpdates } from '@/services/feed/feedSync'
import { TaglineHeader } from './TaglineHeader'
import {
  buildOwnershipTiersModel,
  type OwnershipLink,
  type OwnershipStorageMode,
  type OwnershipTierSpec,
} from './homePageModel'

export interface HomeOwnershipStorageDeps {
  readDataSettings?: typeof readDataSettings
  storageBackend?: typeof storageBackend
  countNotes?: () => Promise<number>
  /** Legacy test seam fallback; production defaults to indexed `storageService.countNotes()`. */
  getAllNotes?: () => Promise<readonly unknown[]>
}

const TIER_ICONS = {
  browser: HardDrive,
  'self-hosted': Server,
  managed: Cloud,
} as const

const TIER_TEST_IDS = {
  browser: TEST_IDS.tour.OFFERINGS_TIER_BROWSER,
  'self-hosted': TEST_IDS.tour.OFFERINGS_TIER_SELF_HOSTED,
  managed: TEST_IDS.tour.OFFERINGS_TIER_MANAGED,
} as const

function TierLink({ link }: { link: OwnershipLink }) {
  const className =
    'inline-flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium text-foreground underline-offset-4 transition-colors hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

  if (link.href) {
    return (
      <a href={link.href} target="_blank" rel="noopener noreferrer" className={className}>
        <span>{link.label}</span>
        <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
      </a>
    )
  }

  return (
    <Link to={link.to ?? '/'} className={className}>
      <span>{link.label}</span>
      <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
    </Link>
  )
}

function OwnershipTierCard({
  tier,
  onSurveyClick,
}: {
  tier: OwnershipTierSpec
  onSurveyClick: (href: string) => void
}) {
  const Icon = TIER_ICONS[tier.id]

  return (
    <article
      data-testid={TIER_TEST_IDS[tier.id]}
      className={cn(
        'flex flex-col justify-between rounded-xl border bg-card p-6',
        tier.active ? 'border-primary/40' : 'border-border',
      )}
    >
      <div>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground">
              <Icon className="size-4" aria-hidden />
            </span>
            <h3 className="text-base font-semibold text-foreground">{tier.title}</h3>
          </div>
          <span
            className={cn(
              'rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium',
              tier.active
                ? 'border-primary/35 bg-primary/10 text-primary'
                : 'border-border bg-muted/40 text-muted-foreground',
            )}
          >
            {tier.badge}
          </span>
        </div>

        <p className="mt-3 text-sm leading-6 text-muted-foreground">{tier.summary}</p>

        <ul className="mt-4 space-y-2 border-t border-border/70 pt-4">
          {tier.highlights.map((item) => (
            <li key={item} className="flex gap-2.5 text-sm leading-6 text-muted-foreground">
              <span
                aria-hidden
                className="mt-[10px] size-1.5 shrink-0 rounded-full bg-primary/60"
              />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-5 flex flex-col gap-0.5 border-t border-border/70 pt-3">
        {tier.links.map((link) => (
          <TierLink key={link.label} link={link} />
        ))}
        {tier.cta && (
          <button
            type="button"
            data-testid={TEST_IDS.tour.OFFERINGS_MANAGED_SURVEY}
            onClick={() => onSurveyClick(tier.cta!.href)}
            className="mt-1 inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <span>{tier.cta.label}</span>
            <ArrowRight className="size-3.5" aria-hidden />
          </button>
        )}
      </div>
    </article>
  )
}

const defaultCountNotes = () => storageService.countNotes()

export function HomeOwnershipSection({
  index = '02',
  storageDeps,
}: {
  index?: string
  storageDeps?: HomeOwnershipStorageDeps
} = {}) {
  const [noteCount, setNoteCount] = useState<number | null>(null)
  const readSettingsFn = storageDeps?.readDataSettings ?? readDataSettings
  const activeBackend = storageDeps?.storageBackend ?? storageBackend
  const countNotesDep = storageDeps?.countNotes
  const getAllNotesDep = storageDeps?.getAllNotes

  const [dataSettings] = useState(() => readSettingsFn())

  const storageMode: OwnershipStorageMode =
    activeBackend === 'api'
      ? 'api'
      : dataSettings.state === 'turso'
        ? 'turso'
        : dataSettings.state === 'invalid'
          ? 'turso-invalid'
          : 'browser'

  const tursoHost =
    dataSettings.state === 'turso'
      ? dataSettings.url.replace(/^(libsql|https?):\/\//, '').replace(/\/.*$/, '')
      : null

  useEffect(() => {
    let cancelled = false
    const refreshCount = () => {
      const loadCount = countNotesDep
        ? countNotesDep()
        : getAllNotesDep
          ? getAllNotesDep().then((notes) => notes.length)
          : defaultCountNotes()
      loadCount
        .then((count) => {
          if (!cancelled) setNoteCount(count)
        })
        .catch(() => {
          if (!cancelled) setNoteCount(null)
        })
    }
    refreshCount()
    const unsubFeed = subscribeFeedUpdates(refreshCount)
    const unsubStorage = subscribeStorageUpdate(refreshCount)
    return () => {
      cancelled = true
      unsubFeed()
      unsubStorage()
    }
  }, [countNotesDep, getAllNotesDep])

  const model = useMemo(
    () =>
      buildOwnershipTiersModel({
        noteCount,
        isSyncEnabled: storageMode === 'turso',
        storageMode,
        tursoHost,
      }),
    [noteCount, storageMode, tursoHost],
  )

  const handleSurveyClick = (href: string) => {
    telemetry.record(HOME_EVENTS.hostedInterestClicked, { feature: 'managed-hosting' })
    window.open(href, '_blank', 'noopener,noreferrer')
  }

  return (
    <section
      id="tour-section-offerings"
      data-testid={TEST_IDS.tour.SECTION_OFFERINGS}
      aria-label="Own your data"
      className="flex flex-col pb-12 xl:pb-16"
    >
      <TaglineHeader
        index={index}
        before={model.heading.before}
        accentText={model.heading.accentText}
        after={model.heading.after}
        accent=""
        blurb={model.blurb}
      />

      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-5 lg:px-10 2xl:px-16">
        <div
          data-testid={TEST_IDS.tour.OFFERINGS_STATUS}
          className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-xl border border-border bg-muted/20 px-4 py-2 text-sm"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              Active storage
            </span>
            <span className="font-medium text-foreground">{model.status.engineLabel}</span>
            <span aria-hidden className="text-border">
              ·
            </span>
            <span className="text-muted-foreground">{model.status.noteCountLabel}</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <Link
              to={model.status.settingsHref}
              className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
            >
              {model.status.settingsLabel}
              <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
            </Link>
            {model.status.guideLinks.map((guide) => (
              <Link
                key={guide.to}
                to={guide.to}
                className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
              >
                {guide.label}
              </Link>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {model.tiers.map((tier) => (
            <OwnershipTierCard key={tier.id} tier={tier} onSurveyClick={handleSurveyClick} />
          ))}
        </div>
      </div>
    </section>
  )
}
