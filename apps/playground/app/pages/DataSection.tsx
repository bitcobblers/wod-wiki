/**
 * DataSection — /settings/storage. Local-first storage: notes and results
 * always live in this browser (IndexedDB). Turso Sync is an optional
 * background backup to your own Turso database — enable, update, or disable
 * it below. Content sync (feeds) lives on /settings/sync.
 *
 * Connection rules: the token is stored in this browser's localStorage only,
 * never sent anywhere except the configured Turso API URL. Enabling sync
 * never silently falls back; a failed enable changes nothing. Disabling sync
 * keeps everything local — nothing is deleted from either copy.
 * API mode is selected by the deployment build, not this form.
 */

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, CheckCircle2, AlertCircle, CloudOff, Database, Server, Check, Lock, Search, Download, ArchiveRestore, Upload, Trash2 } from 'lucide-react'
import { Button } from "@bitcobblers/wod-wiki-ui/primitives";
import { TEST_IDS } from '@/lib/testIds'
import { PublishFeedDialog } from '@/components/organisms/feed/PublishFeedDialog'
import type { Note } from '@/types/storage'
import {
  readDataSettings,
  connectTurso,
  testTursoConnection,
  switchToIndexedDb,
  storage,
  storageBackend,
  whenStorageReady,
  readUnsentEdits,
  type DataSettingsRead,
} from '@/services/storage'
import {
  exportSafeData,
  parsePairingFile,
  probeRestoreTarget,
  restoreFromTarget,
  type PairingFile,
  type TargetStatus,
} from '@/services/storage/restoreService'
import { toast } from '@/hooks/use-toast'
import { IndexedDBContentProvider } from '@/services/content/IndexedDBContentProvider'
import {
  exportAllNotes,
  exportFeedRepositoryToDirectory,
  exportFeedRepositoryZip,
  getOutboundFeedStatus,
  importFromZip,
  pickFile,
  publishSelfHostedFeed,
  supportsDirectoryPicker,
} from '@/services/ExportImportService'
import { cn } from '@/lib/utils'

// ── Turso connect form (shared with the boot recovery screen) ─────────────────

export interface TursoConnectFormProps {
  /** Saved connection shown as the starting point (URL prefilled, token masked). */
  saved?: { url: string; authToken: string }
  /** Defaults to a full reload so every provider caches reset. */
  onConnected?: () => void
}

/** Shared pairing-file import: parses the CLI provisioning file and hands the
 *  credentials to the owning form. Used for ordinary pairing AND restore. */
function PairingImport({ idPrefix, onPair }: { idPrefix: string; onPair: (pairing: PairingFile) => void }) {
  const [error, setError] = useState<string | null>(null)
  const read = async (files: FileList | null) => {
    if (!files?.length) return
    const parse = parsePairingFile(await files[0].text())
    if (parse.ok) {
      setError(null)
      onPair(parse.pairing)
    } else {
      setError(parse.error)
    }
  }
  return (
    <div className="space-y-1">
      <label htmlFor={`${idPrefix}-pairing`} className="block text-xs font-medium text-muted-foreground">
        Pair from provisioning file (from <code className="font-mono">wod db</code>)
      </label>
      <input
        id={`${idPrefix}-pairing`}
        type="file"
        accept="application/json,.json"
        onChange={(e) => void read(e.target.files)}
        data-testid={`${idPrefix}-pairing-input`}
        className="block w-full text-xs text-muted-foreground file:mr-2 file:cursor-pointer file:rounded-md file:border-0 file:bg-muted file:px-2 file:py-1 file:text-xs file:font-medium"
      />
      {error && (
        <p role="alert" className="text-xs text-destructive" data-testid={`${idPrefix}-pairing-error`}>
          {error}
        </p>
      )}
    </div>
  )
}

export function TursoConnectForm({ saved, onConnected }: TursoConnectFormProps) {
  const [url, setUrl] = useState(saved?.url ?? '')
  const [token, setToken] = useState('')
  const [pairingLabel, setPairingLabel] = useState<string | null>(null)
  const [busy, setBusy] = useState<null | 'connect' | 'test'>(null)
  const [error, setError] = useState<string | null>(null)
  const [testMessage, setTestMessage] = useState<string | null>(null)

  const finish = onConnected ?? (typeof window !== 'undefined' ? () => window.location.reload() : undefined)

  /** The saved token is reused only for the exact saved URL — a changed URL
   *  must come with its own token so a typo can't leak the secret elsewhere. */
  const resolveToken = (): string | null => {
    const cleanUrl = url.trim()
    if (!cleanUrl) {
      setError('A database URL is required.')
      return null
    }
    if (token.trim()) return token.trim()
    if (saved && cleanUrl === saved.url && saved.authToken) return saved.authToken
    setError(
      saved?.authToken
        ? 'The URL differs from the saved connection — enter the auth token for this database.'
        : 'An auth token is required.',
    )
    return null
  }

  const connect = async () => {
    const authToken = resolveToken()
    if (!authToken) return
    setBusy('connect')
    setError(null)
    setTestMessage(null)
    try {
      await connectTurso({ url: url.trim(), authToken })
      toast({
        title: 'Turso Sync enabled',
        description: 'Reloading… Your local data will sync in the background.',
      })
      finish?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(null)
    }
  }

  const test = async () => {
    const authToken = resolveToken()
    if (!authToken) return
    setBusy('test')
    setError(null)
    setTestMessage(null)
    try {
      await testTursoConnection({ url: url.trim(), authToken })
      setTestMessage('Connection verified — the database is reachable and writable. Nothing was saved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-3" data-testid="turso-connect-form">
      <PairingImport
        idPrefix="turso"
        onPair={(pairing) => {
          setUrl(pairing.url)
          setToken(pairing.authToken)
          setError(null)
          setTestMessage(null)
          setPairingLabel(
            [pairing.database, pairing.schemaVersion !== undefined ? `file schema v${pairing.schemaVersion}` : undefined]
              .filter(Boolean)
              .join(' · ') || null,
          )
        }}
      />
      {pairingLabel && (
        <p className="text-xs text-muted-foreground" data-testid="turso-pairing-label">
          Provisioned database: <span className="font-mono">{pairingLabel}</span> — verify with Test Connection, then
          Enable Sync. The live database is checked again before anything is saved.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="turso-url" className="block text-xs font-medium text-muted-foreground mb-1">
            Database URL
          </label>
          <input
            id="turso-url"
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="libsql://your-db.turso.io"
            className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs outline-none focus:border-primary font-mono"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={busy !== null}
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="turso-token" className="block text-xs font-medium text-muted-foreground mb-1">
            Auth token
          </label>
          <input
            id="turso-token"
            type="password"
            autoComplete="off"
            placeholder={saved ? '•••••••• (saved token — reused only for the same URL)' : ''}
            className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs outline-none focus:border-primary font-mono"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            disabled={busy !== null}
          />
        </div>
      </div>

      <p className="flex items-start gap-1.5 text-xs text-muted-foreground leading-relaxed" data-testid="turso-token-warning">
        <Lock className="size-3.5 mt-0.5 shrink-0" />
        <span>
          The token is saved in this browser's localStorage, so any code on this site can read it.
          Use a token scoped to this one database, and never a token with write access elsewhere.
        </span>
      </p>

      {error && (
        <p role="alert" className="flex items-start gap-1.5 text-xs text-destructive" data-testid="turso-connect-error">
          <AlertCircle className="size-3.5 mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
      {testMessage && (
        <p className="flex items-start gap-1.5 text-xs text-emerald-600" data-testid="turso-test-ok">
          <CheckCircle2 className="size-3.5 mt-0.5 shrink-0" />
          <span>{testMessage}</span>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={test} disabled={busy !== null} data-testid="turso-test-button" className="gap-2">
          {busy === 'test' ? <RefreshCw className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
          <span>{busy === 'test' ? 'Testing…' : 'Test Connection'}</span>
        </Button>
        <Button size="sm" onClick={connect} disabled={busy !== null} data-testid="turso-connect-button" className="gap-2">
          {busy === 'connect' ? <RefreshCw className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
          <span>{busy === 'connect' ? 'Enabling…' : saved ? 'Update Connection' : 'Enable Sync'}</span>
        </Button>
        <span className="text-xs text-muted-foreground">
          Sync merges and backs up your local data in the background. Your local copy stays the one you edit.
        </span>
      </div>
    </div>
  )
}



/** Canonical probe result → one status line. The live database — never the
 *  pairing file's snapshot — is the truth shown here. */
function TargetStatusLine({ status }: { status: TargetStatus }) {
  const meta = {
    current: { label: 'Compatible', className: 'text-emerald-600' },
    older: { label: 'Older schema', className: 'text-amber-600' },
    newer: { label: 'Newer schema', className: 'text-destructive' },
    empty: { label: 'Empty database', className: 'text-amber-600' },
    unknown: { label: 'Foreign database', className: 'text-destructive' },
    unreachable: { label: 'Unreachable', className: 'text-destructive' },
  }[status.state]
  const detail =
    status.state === 'current'
      ? `Canonical schema v${status.schemaVersion}, up to date at rev ${status.rev}.`
      : status.reason
  return (
    <p className="flex items-start gap-1.5 text-xs leading-relaxed" data-testid={`restore-status-${status.state}`}>
      {status.state === 'current' ? (
        <CheckCircle2 className="size-3.5 mt-0.5 shrink-0 text-emerald-600" />
      ) : (
        <AlertCircle className={cn('size-3.5 mt-0.5 shrink-0', meta.className)} />
      )}
      <span className={meta.className}>
        <span className="font-semibold">{meta.label}.</span>{' '}
        <span className="text-muted-foreground">{detail}</span>
      </span>
    </p>
  )
}

/** Explicit isolated restore: pair a DIFFERENT, already-provisioned target,
 *  export unsent edits, then replay it into a unique local database. The old
 *  database, its unsent edits and the saved settings all survive any failure. */
function RestoreSection() {
  const [url, setUrl] = useState('')
  const [token, setToken] = useState('')
  const [status, setStatus] = useState<TargetStatus | null>(null)
  const [phase, setPhase] = useState<string | null>(null)
  const [exportNote, setExportNote] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<null | 'probe' | 'export' | 'restore'>(null)
  const [pendingCount, setPendingCount] = useState<number | null>(null)

  useEffect(() => {
    let live = true
    readUnsentEdits().then((groups) => { if (live) setPendingCount(groups.length) }).catch(() => undefined)
    return () => { live = false }
  }, [])

  const hasCandidate = url.trim() !== '' && token.trim() !== ''

  const check = async () => {
    setBusy('probe')
    setError(null)
    setStatus(null)
    try {
      setStatus(await probeRestoreTarget({ url: url.trim(), authToken: token }))
    } finally {
      setBusy(null)
    }
  }

  const exportEdits = async () => {
    setBusy('export')
    setError(null)
    try {
      const filename = await exportSafeData()
      const note = `Exported ${filename} — unsent edits, a full local snapshot, and content-source settings. No tokens included.`
      setExportNote(note)
      toast({
        title: 'Safe export downloaded',
        description: filename,
      })
      const groups = await readUnsentEdits()
      setPendingCount(groups.length)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error('[DataSection] Safe export failed:', err)
      setError(message)
      toast({
        title: 'Export failed',
        description: message,
        variant: 'destructive',
      })
    } finally {
      setBusy(null)
    }
  }

  const runRestore = async () => {
    setBusy('restore')
    setConfirming(false)
    setError(null)
    try {
      await restoreFromTarget({ url: url.trim(), authToken: token }, setPhase)
      toast({
        title: 'Restore complete',
        description: 'The restored database is now your data. Reloading…',
      })
      setTimeout(() => window.location.reload(), 600)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setPhase(null)
      setBusy(null)
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4" data-testid="restore-section">
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-lg bg-muted text-foreground shrink-0">
          <ArchiveRestore className="size-5" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-foreground">Restore from a backup database</h3>
          <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
            Point this at a different, already-provisioned database (for example one retained by{' '}
            <code className="font-mono">wod db backup</code>) to replace this browser's data with its contents.
            The remote database is never modified, and your current data is kept in a separate local database
            that stays on disk.
          </p>
        </div>
      </div>

      <PairingImport
        idPrefix="restore"
        onPair={(pairing) => {
          setUrl(pairing.url)
          setToken(pairing.authToken)
          setStatus(null)
          setError(null)
          setExportNote(null)
        }}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="restore-url" className="block text-xs font-medium text-muted-foreground mb-1">
            Backup database URL
          </label>
          <input
            id="restore-url"
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="libsql://your-restore-target.turso.io"
            className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs outline-none focus:border-primary font-mono"
            value={url}
            onChange={(e) => { setUrl(e.target.value); setStatus(null) }}
            disabled={busy !== null}
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="restore-token" className="block text-xs font-medium text-muted-foreground mb-1">
            Auth token
          </label>
          <input
            id="restore-token"
            type="password"
            autoComplete="off"
            placeholder="Database-scoped token for the backup database"
            className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs outline-none focus:border-primary font-mono"
            value={token}
            onChange={(e) => { setToken(e.target.value); setStatus(null) }}
            disabled={busy !== null}
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-1.5 text-xs text-destructive" data-testid="restore-error">
          <AlertCircle className="size-3.5 mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
      {status && <TargetStatusLine status={status} />}
      {phase && (
        <p aria-live="polite" className="text-xs text-muted-foreground" data-testid="restore-phase">
          {phase}
        </p>
      )}
      {exportNote && (
        <p role="status" aria-live="polite" className="text-xs text-muted-foreground" data-testid="restore-export-note">
          {exportNote}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => void check()}
          disabled={!hasCandidate || busy !== null}
          data-testid="restore-check-button"
          className="gap-2"
        >
          {busy === 'probe' ? <RefreshCw className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
          <span>{busy === 'probe' ? 'Checking…' : 'Check database'}</span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void exportEdits()}
          disabled={busy !== null}
          aria-busy={busy === 'export'}
          data-testid="restore-export-button"
          className="gap-2"
        >
          {busy === 'export' ? <RefreshCw className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
          <span>
            {busy === 'export'
              ? 'Exporting…'
              : pendingCount === null || pendingCount === 0
                ? 'Export data (safe file)'
                : `Export data — ${pendingCount} unsent ${pendingCount === 1 ? 'edit' : 'edits'}`}
          </span>
        </Button>
        {!confirming ? (
          <Button
            variant="destructive"
            size="sm"
            onClick={() => { setConfirming(true); setError(null) }}
            disabled={!hasCandidate || busy !== null}
            data-testid="restore-button"
            className="gap-2"
          >
            <ArchiveRestore className="size-3.5" />
            <span>Restore this database…</span>
          </Button>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground max-w-72">
              Your current data is exported and kept locally. The restored copy opens with sync disabled so the archive stays unchanged.
            </span>
            <Button variant="destructive" size="sm" autoFocus onClick={() => void runRestore()} disabled={busy !== null} data-testid="restore-confirm-button">
              {busy === 'restore' ? <RefreshCw className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              <span>{busy === 'restore' ? 'Restoring…' : 'Confirm restore'}</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={busy !== null} data-testid="restore-cancel-button">
              Cancel
            </Button>
          </span>
        )}
      </div>
    </div>
  )
}
function isClearableLazyCachedNote(note: Note): boolean {
  if (note.retention !== 'cached') return false
  if (note.seedOrigin === 'user' || note.feedOrigin === 'user') return false
  return true
}

function LazyBodyCacheSection() {
  const [cachedCount, setCachedCount] = useState<number | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refreshCachedCount = useCallback(async () => {
    try {
      await whenStorageReady().catch(() => undefined)
      const allNotes = await storage.readonly('notes').getAll()
      const count = allNotes.filter(isClearableLazyCachedNote).length
      setCachedCount(count)
    } catch {
      setCachedCount(0)
    }
  }, [])

  useEffect(() => {
    void refreshCachedCount()
  }, [refreshCachedCount])

  const handleClearCache = async () => {
    if (busy) return
    setBusy(true)
    setConfirming(false)
    setError(null)
    try {
      await whenStorageReady().catch(() => undefined)
      const result = await storage.transaction(['notes'], 'readwrite', async (tx) => {
        const notesStore = tx.readwrite('notes')
        const allNotes = await notesStore.getAll()
        const toReset: Note[] = []
        let preservedPinned = 0
        let preservedUser = 0

        for (const note of allNotes) {
          if (isClearableLazyCachedNote(note)) {
            const { bodyVersion: _drop, ...rest } = note
            toReset.push({
              ...rest,
              sourceRevision: note.sourceRevision + 1,
              retention: 'indexed',
              rawContent: '',
              blocks: {},
            })
          } else if (note.retention === 'schedule-pinned' || note.retention === 'session-pinned') {
            preservedPinned += 1
          } else if (
            note.seedOrigin === 'user' ||
            note.feedOrigin === 'user' ||
            (note.seedOrigin !== 'seed' && note.feedOrigin !== 'feed' && !note.retention)
          ) {
            preservedUser += 1
          }
        }

        if (toReset.length > 0) {
          await notesStore.putMany(toReset)
        }

        const remainingCached = allNotes.length > 0
          ? (await notesStore.getAll()).filter(isClearableLazyCachedNote).length
          : 0

        return {
          cleared: toReset.length,
          remainingCached,
          preservedPinned,
          preservedUser,
        }
      })

      setCachedCount(result.remainingCached)
      const summary = `Cleared ${result.cleared} cached lazy ${result.cleared === 1 ? 'body' : 'bodies'}. Preserved ${result.preservedPinned} pinned and ${result.preservedUser} user-owned ${result.preservedUser === 1 ? 'note' : 'notes'}.`
      setStatusMessage(summary)
      toast({
        title: 'Lazy body cache cleared',
        description: summary,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(message)
      toast({
        title: 'Could not clear lazy body cache',
        description: message,
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="rounded-xl border border-border bg-card p-5 space-y-3"
      data-testid={TEST_IDS.LAZY_BODY_CACHE_SECTION}
      aria-busy={busy}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Feed Lazy Body Cache</h3>
          <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
            Cached feed workout bodies stay stored locally until you unsubscribe or clear them here.
            Clearing resets cached feed notes back to indexed metadata while keeping{' '}
            <code className="font-mono">schedule-pinned</code>, <code className="font-mono">session-pinned</code>,
            and all user-owned notes intact.
          </p>
        </div>
        <span className="text-xs font-medium tabular-nums px-2 py-0.5 rounded bg-muted text-foreground shrink-0">
          {cachedCount === null
            ? 'Checking…'
            : `${cachedCount} cached ${cachedCount === 1 ? 'body' : 'bodies'}`}
        </span>
      </div>

      {error && (
        <p role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
          <AlertCircle className="size-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {statusMessage && (
        <p
          role="status"
          aria-live="polite"
          data-testid={TEST_IDS.CLEAR_LAZY_CACHE_STATUS}
          className="flex items-start gap-1.5 text-xs text-emerald-700 dark:text-emerald-300"
        >
          <CheckCircle2 className="size-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {!confirming ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || cachedCount === null || cachedCount === 0}
            data-testid={TEST_IDS.CLEAR_LAZY_CACHE_BTN}
            onClick={() => {
              setConfirming(true)
              setError(null)
            }}
            className="gap-1.5"
          >
            {busy ? <RefreshCw className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            <span className="tabular-nums">
              Clear Lazy Body Cache{cachedCount !== null ? ` (${cachedCount})` : ''}
            </span>
          </Button>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground max-w-md">
              Reset {cachedCount ?? 0} cached feed {(cachedCount ?? 0) === 1 ? 'body' : 'bodies'} to indexed metadata? Pinned and user-owned notes will not be touched.
            </span>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              autoFocus
              disabled={busy}
              data-testid={TEST_IDS.CLEAR_LAZY_CACHE_CONFIRM_BTN}
              onClick={() => void handleClearCache()}
              className="gap-1.5"
            >
              {busy ? <RefreshCw className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              <span>{busy ? 'Clearing…' : 'Confirm clear'}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              data-testid={TEST_IDS.CLEAR_LAZY_CACHE_CANCEL_BTN}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </span>
        )}
      </div>
    </div>
  )
}

const portableContentProvider = new IndexedDBContentProvider()

const EMPTY_LOCAL_FEED_COPY = 'Nothing published yet — mark a notebook Public to publish it.'

export function PortabilityAndFeedPublishSection({ isApiBuild }: { isApiBuild: boolean }) {
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [publishDialogOpen, setPublishDialogOpen] = useState(false)
  const [publicNotebooks, setPublicNotebooks] = useState<number | null>(null)

  const refreshPublicNotebooks = useCallback(async () => {
    try {
      const status = await getOutboundFeedStatus()
      setPublicNotebooks(status.publicNotebooks)
    } catch {
      setPublicNotebooks(null)
    }
  }, [])

  useEffect(() => {
    void refreshPublicNotebooks()
  }, [refreshPublicNotebooks, publishDialogOpen])

  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (busyAction) return
    setBusyAction(key)
    try {
      await fn()
    } catch (err) {
      toast({
        title: 'Operation failed',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      })
    } finally {
      setBusyAction(null)
      void refreshPublicNotebooks()
    }
  }

  // Same predicate for the local feed card's empty state and its Export action:
  // zero public notebooks make exportFeedRepositoryZip throw.
  const hasPublicNotebooks = (publicNotebooks ?? 0) > 0
  const localFeedExportTitle = hasPublicNotebooks ? undefined : EMPTY_LOCAL_FEED_COPY

  return (
    <div
      className="rounded-xl border border-border bg-card p-5 space-y-4"
      data-testid="portability-and-feed-publish-section"
      aria-busy={busyAction !== null}
    >
      <div>
        <h3 className="text-sm font-semibold text-foreground">Portable Notes (.md + .jsonl / .csv) &amp; Feed Publishing</h3>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
          Import or export canonical YAML-frontmatter Markdown notes and companion Session/Event telemetry (.jsonl or .csv), or publish your public notebooks as a WOD Wiki Feed.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={busyAction !== null}
          data-testid="data-export-notes-jsonl"
          onClick={() =>
            void runAction('export-jsonl', async () => {
              await exportAllNotes(portableContentProvider, { telemetryFormat: 'jsonl' })
              toast({ title: 'Exported Notes (.md + .jsonl)' })
            })
          }
          className="gap-1.5"
        >
          <Download className="size-3.5" />
          <span>Export Notes (.md + .jsonl)</span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={busyAction !== null}
          data-testid="data-export-notes-csv"
          onClick={() =>
            void runAction('export-csv', async () => {
              await exportAllNotes(portableContentProvider, { telemetryFormat: 'csv' })
              toast({ title: 'Exported Notes (.md + .csv)' })
            })
          }
          className="gap-1.5"
        >
          <Download className="size-3.5" />
          <span>Export Notes (.md + .csv)</span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={busyAction !== null}
          data-testid="data-import-portable"
          onClick={() =>
            void runAction('import', async () => {
              const file = await pickFile('.md,.markdown,.jsonl,.csv,.zip')
              if (!file) return
              const res = await importFromZip(file, portableContentProvider)
              toast({
                title: `Imported ${res.imported} note(s), ${res.sessionsImported ?? 0} session(s)`,
                description: res.errors.length > 0 ? res.errors.slice(0, 2).join('; ') : 'Import complete.',
              })
            })
          }
          className="gap-1.5"
        >
          <ArchiveRestore className="size-3.5" />
          <span>Import (.md / .jsonl / .csv / .zip)</span>
        </Button>
      </div>
      <div className="border-t border-border pt-3 flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={busyAction !== null}
          data-testid={TEST_IDS.PUBLISH_FEED_OPEN_BTN}
          onClick={() => setPublishDialogOpen(true)}
          className="gap-1.5"
        >
          <Upload className="size-3.5" />
          <span>Publish Feed…</span>
        </Button>
        {isApiBuild ? (
          <Button
            variant="outline"
            size="sm"
            disabled={busyAction !== null}
            data-testid="data-publish-server-feed"
            onClick={() =>
              void runAction('pub-server', async () => {
                const res = await publishSelfHostedFeed()
                toast({
                  title: `Published Server Feed v${res.report.manifest.version}`,
                  description: `Serving ${res.report.totalNotes} note(s) at ${res.feedUrl}`,
                })
              })
            }
          >
            Publish Self-Hosted Feed (/feed/)
          </Button>
        ) : (
          <>
            {publicNotebooks === 0 && (
              <p
                id={TEST_IDS.LOCAL_FEED_EXPORT_EMPTY_NOTE}
                data-testid={TEST_IDS.LOCAL_FEED_EXPORT_EMPTY_NOTE}
                className="w-full text-xs text-muted-foreground"
              >
                {EMPTY_LOCAL_FEED_COPY}
              </p>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={busyAction !== null || !hasPublicNotebooks}
              title={localFeedExportTitle}
              aria-describedby={publicNotebooks === 0 ? TEST_IDS.LOCAL_FEED_EXPORT_EMPTY_NOTE : undefined}
              aria-busy={busyAction === 'pub-zip'}
              data-testid="data-export-feed-repo-zip"
              onClick={() =>
                void runAction('pub-zip', async () => {
                  const report = await exportFeedRepositoryZip()
                  toast({
                    title: 'Exported wod-wiki-feed-repository.zip',
                    description: `${report.notebooks.length} notebook(s), ${report.totalNotes} note(s), ${report.totalPublicSessions} public session(s).`,
                  })
                })
              }
              className="gap-1.5"
            >
              {busyAction === 'pub-zip' ? (
                <RefreshCw className="size-3.5 animate-spin" />
              ) : (
                <Download className="size-3.5" />
              )}
              <span>{busyAction === 'pub-zip' ? 'Exporting…' : 'Export Feed Repository (.zip)'}</span>
            </Button>
            {supportsDirectoryPicker() && (
              <Button
                variant="outline"
                size="sm"
                disabled={busyAction !== null || !hasPublicNotebooks}
                title={localFeedExportTitle}
                aria-describedby={publicNotebooks === 0 ? TEST_IDS.LOCAL_FEED_EXPORT_EMPTY_NOTE : undefined}
                data-testid="data-export-feed-repo-folder"
                onClick={() =>
                  void runAction('pub-folder', async () => {
                    const report = await exportFeedRepositoryToDirectory()
                    if (report) {
                      toast({
                        title: 'Wrote wod-wiki-feed-repository to folder',
                        description: `${report.notebooks.length} notebook(s), ${report.totalNotes} note(s) written.`,
                      })
                    }
                  })
                }
              >
                Export Feed Repo to Folder
              </Button>
            )}
          </>
        )}
      </div>
      <PublishFeedDialog open={publishDialogOpen} onOpenChange={setPublishDialogOpen} />
    </div>
  )
}


export function DataSection() {
  const [settings] = useState<DataSettingsRead>(readDataSettings)

  const onTurso = settings?.state === 'turso'
  const isApiBuild = storageBackend === 'api'

  const disableSync = () => {
    if (!onTurso) return
    switchToIndexedDb()
    window.location.reload()
  }

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-foreground">Storage</h2>
          <p className="text-sm text-muted-foreground">
            {storageBackend === 'api'
              ? 'This deployment uses its API server for storage and queries.'
              : 'Notes, results, workouts, and queries stay in this browser. Optional Turso Sync backs up your data and syncs other browsers in the background.'}
          </p>
        </div>

        {isApiBuild ? (
          <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground" data-testid="storage-option-api">
            This deployment stores data on its server; storage is managed by the deployment.
          </div>
        ) : (
          <>
            {settings?.state === 'invalid' && (
              <div
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive flex items-start gap-2"
                data-testid="data-settings-invalid-banner"
              >
                <AlertCircle className="size-4 mt-0.5 shrink-0" />
                <div className="space-y-1">
                  <div className="font-semibold">Turso Sync settings are invalid; sync is off</div>
                  <p className="text-xs text-muted-foreground">
                    {settings.error} Fix the connection below or turn off Turso Sync to keep working from
                    your local copy. Neither copy was deleted.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      switchToIndexedDb()
                      window.location.reload()
                    }}
                    data-testid="data-settings-invalid-disable"
                    className="mt-1"
                  >
                    Turn off Turso Sync
                  </Button>
                </div>
              </div>
            )}

            {/* This browser + Turso Sync — one combined, always-selected card.
                Local IndexedDB is the store; the Turso subsection backs it up. */}
            <div
              data-testid="storage-option-browser"
              className="rounded-xl border border-primary ring-2 ring-primary/20 bg-primary/5 p-4 sm:p-5 space-y-4 text-left"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-primary text-primary-foreground shrink-0">
                    <Database className="size-5" />
                  </div>
                  <div>
                    <div className="font-semibold text-foreground text-sm">This Browser</div>
                    <div className="text-xs text-muted-foreground mt-1 leading-relaxed">
                      Private local storage (IndexedDB). Everything is stored in this browser and
                      reads and writes are local — Turso Sync, when enabled, backs it up to your
                      database in the background.
                    </div>
                  </div>
                </div>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-primary text-primary-foreground shrink-0">
                  Always on
                </span>
              </div>

              {/* Divider between the local store and its sync add-on */}
              <div aria-hidden="true" className="border-t border-border" />

              {/* Turso Sync — status, disable, enable/update form */}
              <div
                data-testid="storage-option-turso"
                className="space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">Turso Sync</h3>
                    <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed font-mono break-all">
                      {settings?.state === 'turso'
                        ? `Backing up to ${settings.url} in the background.`
                        : 'Off — fill out the form below to back up your local data to your own Turso database in the background.'}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0',
                      onTurso ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {onTurso ? 'Sync on' : 'Sync off'}
                  </span>
                </div>

                {onTurso && (
                  <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-muted/30 p-3">
                    <Button variant="outline" size="sm" onClick={disableSync} data-testid="turso-sync-disable" className="gap-2">
                      <CloudOff className="size-3.5" />
                      <span>Turn off Turso Sync</span>
                    </Button>
                    <span className="text-xs text-muted-foreground">
                      Turning off sync keeps everything in this browser. Nothing is deleted from your
                      Turso database.
                    </span>
                  </div>
                )}

                <TursoConnectForm
                  saved={settings?.state === 'turso' ? { url: settings.url, authToken: settings.authToken } : undefined}
                />
              </div>
            </div>

            <RestoreSection />

            <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground" data-testid="storage-option-self-hosted">
              <Server className="mb-2 size-5" aria-hidden="true" />
              <p className="font-medium text-foreground">API server mode</p>
              <p className="mt-1 text-xs">Run the API deployment with your local or cloud-hosted database. This browser build uses IndexedDB; API deployments run storage and queries on their server.</p>
            </div>
          </>
        )}
      </section>
      <LazyBodyCacheSection />
      <PortabilityAndFeedPublishSection isApiBuild={isApiBuild} />

    </div>
  )
}
