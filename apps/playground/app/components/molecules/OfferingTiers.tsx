import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Cloud,
  GitBranch,
  HardDrive,
  LogIn,
  LogOut,
  Server,
} from 'lucide-react'
import { resetUserData } from '../../services/resetUserData'
import { ROUTE_PATTERNS, notePath } from '../../lib/routes'
import { getTodayDateKey } from '../../services/dateUtils'
import { journalNotes } from '../../services/journalNotes'
import { telemetry, HOME_EVENTS } from '@/services/telemetry'
import { Button } from '@bitcobblers/wod-wiki-ui/primitives'
import { readDataSettings, storageBackend, storageService, switchToIndexedDb } from '@/services/storage'
import { TaglineHeader } from '../../tour/TaglineHeader'
import { TOUR_ACCENTS } from '../../tour/tourConstants'

// ponytail: form is a Google Form — swap for an in-app interest endpoint
// when the API grows one.
const REPO_URL = 'https://github.com/bitcobblers/wod-wiki'
const FORM_URL = 'https://forms.gle/6YHpxwAJh6PAsyAQ6'
const TURSO_SIGNUP_URL = 'https://app.turso.tech/signup'
const TURSO_GUIDE_PATH = '/page/guide-turso-sync'
const GITHUB_GUIDE_PATH = '/page/guide-github-feeds'

/** Turso brand mark (simple-icons, CC0). */
const TURSO_ICON_PATH =
  'm23.31.803-.563-.42-1.11 1.189-.891-1.286-.512.235.704 1.798-.326.35L18.082 0l-.574.284 2.25 4.836-2.108.741h-.05l-1.143-1.359-1.144 1.36H8.687l-1.144-1.36-1.146 1.363H6.36l-2.12-.745L6.491.284 5.919 0l-2.53 2.668-.327-.349.705-1.798-.512-.236-.89 1.287L1.253.382.69.804 2.42 3.69l-.89.939.311 2.375 2.061.787L3.9 8.817H1.947v.444l.755 1.078 1.197.433v6.971l3.057 4.55L7.657 24l1.101-1.606L9.9 24l.999-1.606L12 24l1.102-1.606L14.1 24l1.141-1.606L16.343 24l.701-1.706 3.058-4.55v-6.972l1.196-.433.756-1.078v-.444h-1.952l.003-1.03 2.054-.784.311-2.375-.89-.939zm-8.93 18.718H8.033l.793-1.615.794 1.615.793-1.083.793 1.083.794-1.083.793 1.083.794-1.083.793 1.083.793-1.615.794 1.615zm3.886-7.39-3.3 1.084-.143 3.061-2.827.627-2.826-.627-.142-3.06-3.3-1.085v-1.635l4.266 1.21-.052 4.126h4.109l-.052-4.127 4.266-1.209z'

/** Hosted quiz feature lists. */
const INDIVIDUAL_FEATURES = [
  { id: 'managed-hosting', label: 'Managed hosting — we run the database.' },
  { id: 'public-profile', label: 'Profile page with a public feed.' },
  { id: 'device-sync', label: 'Sync across your apps and devices.' },
]
const TEAM_FEATURES = [
  { id: 'coach-views', label: 'Member accounts with coach views.' },
  { id: 'coaches-portal', label: 'Programming dashboards and leaderboards.' },
  { id: 'athlete-portal', label: 'Private journals that roll up to their coach.' },
  { id: 'gym-hosting', label: 'Gym website, competition timers, whiteboard displays.' },
  { id: 'branding', label: "Your gym's brand on pages and feeds." },
]

const quietLink = 'underline-offset-4 transition-colors hover:text-foreground hover:underline'

function CardLink(props: { to?: string; href?: string; onClick?: () => void; children: React.ReactNode; className?: string }) {
  const className = `inline-flex min-h-10 max-lg:min-h-11 w-fit items-center gap-1.5 py-1 font-medium text-foreground underline-offset-4 transition-colors hover:text-primary hover:underline ${props.className ?? ''}`
  const inner = (
    <>
      {props.children}
      <ArrowRight className="size-3.5 text-muted-foreground/60" aria-hidden />
    </>
  )
  if (props.href !== undefined) {
    return (
      <a href={props.href} target="_blank" rel="noopener noreferrer" className={className}>
        {inner}
      </a>
    )
  }
  if (props.onClick !== undefined) {
    return (
      <button type="button" onClick={props.onClick} className={`text-left ${className}`}>
        {inner}
      </button>
    )
  }
  return (
    <Link to={props.to!} className={className}>
      {inner}
    </Link>
  )
}

function Bullet({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-2.5 text-sm leading-6 text-muted-foreground">
      <span aria-hidden className="mt-[10px] size-1.5 shrink-0 rounded-full bg-primary/50" />
      <span>{children}</span>
    </li>
  )
}

function TursoMark({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d={TURSO_ICON_PATH} />
    </svg>
  )
}

function formatNoteCount(count: number | null): string {
  if (count === null) return 'Reading local notes…'
  return count === 1 ? '1 note' : `${count.toLocaleString()} notes`
}

/** Audience block with ONE group-level Interested button (Individuals or Coaches). */
function HostedAudienceTrack({
  trackId,
  title,
  buttonLabel,
  features,
  selected,
  onSelect,
}: {
  trackId: 'individuals' | 'coaches'
  title: string
  buttonLabel: string
  features: Array<{ id: string; label: string }>
  selected: boolean
  onSelect: (id: string) => void
}) {
  return (
    <div
      className={`flex flex-col justify-between rounded-xl border p-3.5 transition-colors ${
        selected
          ? 'border-emerald-500/40 bg-emerald-500/8'
          : 'border-border/80 bg-background/70'
      }`}
    >
      <div>
        <p className="text-xs font-semibold tracking-wide text-foreground">{title}</p>
        <ul className="mt-2 space-y-1.5">
          {features.map((feature) => (
            <li key={feature.id} className="flex gap-2 text-[13px] leading-5 text-muted-foreground">
              <span aria-hidden className="mt-[8px] size-1 shrink-0 rounded-full bg-muted-foreground/60" />
              <span>{feature.label}</span>
            </li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        data-testid={`hosted-interest-${trackId}`}
        onClick={() => onSelect(trackId)}
        disabled={selected}
        aria-pressed={selected}
        className={`mt-3 inline-flex min-h-10 max-lg:min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
          selected
            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
            : 'border-border bg-card text-foreground hover:border-primary/60 hover:text-primary'
        }`}
      >
        {selected ? (
          <>
            <CheckCircle2 className="size-3.5" aria-hidden />
            Interested — survey unlocked
          </>
        ) : (
          buttonLabel
        )}
      </button>
    </div>
  )
}

/** The quiz's answer slot — a full-width strip under the three cards, mounted
 *  only once an audience track is marked interested. */
function SurveyFooter() {
  return (
    <div
      role="status"
      data-testid="hosted-survey-footer"
      className="mx-auto mt-5 max-w-6xl animate-in fade-in slide-in-from-bottom-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 duration-500"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="size-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden />
          <div className="text-sm">
            <p className="font-medium text-foreground">Thanks for showing interest — please fill out the survey and give us feedback.</p>
            <p className="text-xs text-muted-foreground">Opens the interest survey in a new tab.</p>
          </div>
        </div>
        <Button
          type="button"
          data-testid="hosted-survey-button"
          onClick={() => {
            telemetry.record(HOME_EVENTS.hostedSurveyOpened)
            window.open(FORM_URL, '_blank', 'noopener,noreferrer')
          }}
        >
          Fill out interest survey
          <ArrowRight className="size-4" aria-hidden />
        </Button>
      </div>
    </div>
  )
}

export function OfferingTiers({ index = '04' }: { index?: string } = {}) {
  const [clearing, setClearing] = useState(false)
  const [noteCount, setNoteCount] = useState<number | null>(null)
  const navigate = useNavigate()
  // Hosted quiz state — marking Individuals or Coaches unlocks the survey footer.
  const [interested, setInterested] = useState<ReadonlySet<string>>(new Set())
  const markInterested = (id: string) => {
    setInterested((prev) => (prev.has(id) ? prev : new Set(prev).add(id)))
    telemetry.record(HOME_EVENTS.hostedInterestClicked, { feature: id })
  }

  // Sync reads — localStorage-backed, read once per mount (settings switches reload).
  const [dataSettings] = useState(readDataSettings)
  const isApiBuild = storageBackend === 'api'
  const activeMode: 'browser' | 'turso' | 'turso-invalid' | 'api' = isApiBuild
    ? 'api'
    : dataSettings.state === 'turso'
      ? 'turso'
      : dataSettings.state === 'invalid'
        ? 'turso-invalid'
        : 'browser'

  const sandboxActive = activeMode !== 'api'
  const isTursoSynced = activeMode === 'turso'
  const tursoHost =
    dataSettings.state === 'turso'
      ? dataSettings.url.replace(/^(libsql|https?):\/\//, '').replace(/\/.*$/, '')
      : null

  useEffect(() => {
    let cancelled = false
    storageService
      .getAllNotes()
      .then((notes) => {
        if (!cancelled) setNoteCount(notes.length)
      })
      .catch(() => {
        if (!cancelled) setNoteCount(null)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const clearData = async () => {
    if (!window.confirm('Wipe every note, result, and setting stored in this browser? This cannot be undone.')) return
    setClearing(true)
    await resetUserData()
    window.location.reload()
  }

  const logoutTurso = () => {
    if (
      !window.confirm(
        'Log out of Turso sync? Your local notes stay safe in this browser (IndexedDB), and your remote Turso database will remain untouched.',
      )
    ) {
      return
    }
    switchToIndexedDb()
    window.location.reload()
  }

  const createJournal = async () => {
    const today = getTodayDateKey()
    const note = await journalNotes.create({ journalDate: today, title: today, rawContent: '' })
    telemetry.record(HOME_EVENTS.noteCreated)
    void navigate(notePath(note.id))
  }

  const runningBannerEngine =
    activeMode === 'api'
      ? 'Self-hosted API server'
      : isTursoSynced
        ? `Turso synced${tursoHost ? ` · ${tursoHost}` : ''}`
        : activeMode === 'turso-invalid'
          ? 'IndexedDB (this browser only) · Turso config invalid'
          : 'IndexedDB (this browser only)'

  return (
    <section id="tour-section-offerings" data-testid="tour-section-offerings" aria-label="You own your data">
      <TaglineHeader
        index={index}
        before="Who owns the data? "
        accentText="You!!!"
        after=""
        accent={TOUR_ACCENTS.library}
        blurb="Start in your browser Sandbox, log in to your own Turso database or publish on GitHub, run a self-hosted Docker or CLI server with your own LLMs — or vote on hosted features below."
      />

      <div className="mx-auto w-full max-w-[1500px] 2xl:max-w-[1720px] px-6 pb-16 pt-6 lg:px-12 xl:px-16">
        <div className="mx-auto max-w-6xl space-y-5">
          {/* Compact live status caption */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm" role="status">
            <span className="flex items-center gap-2 text-muted-foreground">
              <span className="size-2 rounded-full bg-emerald-600 dark:bg-emerald-400" aria-hidden />
              <strong className="font-medium text-foreground">{runningBannerEngine}</strong>
              <span>·</span>
              <span className="font-mono text-xs tabular-nums">{formatNoteCount(noteCount)}</span>
            </span>
            <Link to={ROUTE_PATTERNS.settingsStorage} className={`text-xs font-medium text-primary ${quietLink}`}>
              Configure data storage →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {/* Box 1: Sandbox (soft Mineral Slate header band) */}
            <article className="flex flex-col overflow-hidden rounded-2xl border border-border/60 bg-card">
              <div className="border-b border-border/50 bg-primary/15 dark:bg-muted px-5 py-4 text-foreground">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <HardDrive className="size-5 shrink-0 text-primary" aria-hidden />
                    <h3 className="text-lg font-bold tracking-tight">Sandbox</h3>
                  </div>
                  {sandboxActive && (
                    <span className="rounded-full bg-background/90 px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-foreground">
                      {isTursoSynced ? 'Turso synced' : 'IndexedDB'} · {noteCount === null ? '…' : `${noteCount} notes`}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {isTursoSynced
                    ? `Logged into Turso (${tursoHost ?? 'connected'}) with offline IndexedDB speed.`
                    : 'Runs in this browser only (IndexedDB) — no account, no server copy.'}
                </p>
              </div>

              <div className="flex flex-1 flex-col p-[1.4rem]">
                <div className="flex flex-col gap-1 text-sm">
                  <CardLink onClick={() => void createJournal()}>Create your journal</CardLink>
                  <CardLink to={ROUTE_PATTERNS.playgroundRoot}>Start Writing in a Playground</CardLink>
                  <CardLink to="/feeds">Explore the notebooks</CardLink>
                </div>

                <button
                  type="button"
                  onClick={clearData}
                  disabled={clearing}
                  className={`mt-1 mb-4 inline-flex min-h-10 w-fit items-center text-xs text-muted-foreground disabled:opacity-50 ${quietLink}`}
                >
                  {clearing ? 'Clearing…' : 'Clear my data'}
                </button>

                {/* Turso sync & GitHub publish dock */}
                <div className="mt-auto space-y-3 border-t border-border pt-4">
                  <div className="rounded-xl border border-border/80 bg-background/80 p-3">
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground">
                        <TursoMark className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1 text-sm">
                        {isTursoSynced ? (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="font-semibold text-foreground">Turso synced</p>
                              <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-800 dark:text-emerald-300">
                                Logged in
                              </span>
                            </div>
                            {tursoHost && (
                              <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground" title={tursoHost}>
                                {tursoHost}
                              </p>
                            )}
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                              Committed notes and results back up automatically while IndexedDB keeps workouts instant offline.
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="font-semibold text-foreground">Back up &amp; sync with Turso</p>
                            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                              Connect your own free Turso database to sync across devices while staying offline-first.
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 pl-[42px] text-xs">
                      {isTursoSynced ? (
                        <>
                          <button
                            type="button"
                            onClick={logoutTurso}
                            className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-destructive underline-offset-4 transition-colors hover:underline"
                          >
                            <LogOut className="size-3.5" aria-hidden />
                            Log out of Turso
                          </button>
                          <Link
                            to={ROUTE_PATTERNS.settingsStorage}
                            className={`inline-flex min-h-9 items-center gap-1 text-muted-foreground ${quietLink}`}
                          >
                            Manage sync
                          </Link>
                        </>
                      ) : (
                        <>
                          <Link
                            to={ROUTE_PATTERNS.settingsStorage}
                            className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-primary underline-offset-4 transition-colors hover:underline"
                          >
                            <LogIn className="size-3.5" aria-hidden />
                            Log in to Turso
                          </Link>
                          <Link
                            to={TURSO_GUIDE_PATH}
                            className={`inline-flex min-h-9 items-center gap-1 text-muted-foreground ${quietLink}`}
                          >
                            <BookOpen className="size-3.5" aria-hidden />
                            Turso setup guide
                          </Link>
                          <a
                            href={TURSO_SIGNUP_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`inline-flex min-h-9 items-center text-muted-foreground ${quietLink}`}
                          >
                            Free account ↗
                          </a>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-border/80 bg-background/80 p-3">
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground">
                        <GitBranch className="size-4" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1 text-sm">
                        <p className="font-semibold text-foreground">Publish on GitHub</p>
                        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                          Export your notebooks to a GitHub repo and publish a static Markdown feed anyone can subscribe to.
                        </p>
                      </div>
                    </div>
                    <div className="mt-2 pl-[42px] text-xs">
                      <Link
                        to={GITHUB_GUIDE_PATH}
                        className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-primary underline-offset-4 transition-colors hover:underline"
                      >
                        <BookOpen className="size-3.5" aria-hidden />
                        GitHub publishing guide
                        <ArrowRight className="size-3" aria-hidden />
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            </article>

            {/* Box 2: Self-hosted (Secondary Slate header band) */}
            <article className="flex flex-col overflow-hidden rounded-2xl border border-border/60 bg-card">
              <div className="border-b border-border/60 bg-secondary px-5 py-4 text-secondary-foreground">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Server className="size-5 shrink-0" aria-hidden />
                    <h3 className="text-lg font-bold tracking-tight">Self-hosted</h3>
                  </div>
                  <span className="rounded-full bg-background/80 px-2.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                    {activeMode === 'api' ? 'Active' : 'Docker · CLI'}
                  </span>
                </div>
                <p className="mt-1.5 text-xs">
                  Run via Docker or local CLI with your own database, LLM tools, and public notes.
                </p>
              </div>

              <div className="flex flex-1 flex-col p-[1.4rem]">
                <ul className="space-y-2.5">
                  <Bullet>
                    <strong className="font-medium text-foreground">Docker &amp; Local CLI mode</strong> — run locally with <code className="font-mono text-xs">wod server</code> or deploy a container.
                  </Bullet>
                  <Bullet>Centralized SQLite, Turso, or Postgres backend for you or your gym.</Bullet>
                  <Bullet>
                    <strong className="font-medium text-foreground">Bring your own LLM integrations</strong> via MCP (<code className="font-mono text-xs">wod mcp</code> / <code className="font-mono text-xs">/api/mcp</code>) and JSON CLI.
                  </Bullet>
                  <Bullet>
                    <strong className="font-medium text-foreground">Dynamic publish for public notes</strong> plus static feeds via <code className="font-mono text-xs">wod build</code>.
                  </Bullet>
                  <Bullet>Network required for API mode; server admin stays in your hands.</Bullet>
                </ul>

                <div className="mt-auto border-t border-border pt-4">
                  <CardLink href={REPO_URL}>View source</CardLink>
                </div>
              </div>
            </article>

            {/* Box 3: Wod-Wiki hosted (Muted roadmap header band) */}
            <article className="flex flex-col overflow-hidden rounded-2xl border border-border/60 bg-card">
              <div className="border-b border-border/60 bg-muted px-5 py-4 text-foreground">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Cloud className="size-5 shrink-0" aria-hidden />
                    <h3 className="text-lg font-bold tracking-tight">Wod-Wiki hosted</h3>
                  </div>
                  <span className="rounded-full border border-border bg-background px-2.5 py-0.5 font-mono text-[11px] font-medium text-muted-foreground">
                    Managed
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Hand caretaking to us — choose Individuals or Coaches to unlock the survey.
                </p>
              </div>

              <div className="flex flex-1 flex-col gap-3 p-[1.4rem]">
                <HostedAudienceTrack
                  trackId="individuals"
                  title="Individuals"
                  buttonLabel="Interested (Individuals)"
                  features={INDIVIDUAL_FEATURES}
                  selected={interested.has('individuals')}
                  onSelect={markInterested}
                />
                <HostedAudienceTrack
                  trackId="coaches"
                  title="Coaching & gyms"
                  buttonLabel="Interested (Coaching & gyms)"
                  features={TEAM_FEATURES}
                  selected={interested.has('coaches')}
                  onSelect={markInterested}
                />
              </div>
            </article>
          </div>

          {interested.size > 0 && <SurveyFooter />}
        </div>
      </div>
    </section>
  )
}
