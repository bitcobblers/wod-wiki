import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  FolderOutput,
  Globe,
  RefreshCw,
  Server,
  Upload,
} from 'lucide-react';
import { EditorDialog } from '@bitcobblers/wod-wiki-ui';
import { Badge, Button, Input, Label } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  SEED_SCHEMA,
  isValidCloudUsername,
  normalizeCloudUsername,
  resolveCloudFeedUrl,
  resolveCloudNotebookUrl,
  resolveSubscribeUrl,
  type PublishFeedReport,
  type PublishTarget,
  type PublishTargetKind,
} from '@bitcobblers/wod-wiki-engine';
import { toast } from '@/hooks/use-toast';
import { TEST_IDS } from '@/lib/testIds';
import { cn } from '@/lib/utils';
import {
  exportFeedRepositoryToDirectory,
  exportFeedRepositoryZip,
  formatPublishFailureToast,
  formatPublishSuccessToast,
  getOutboundFeedStatus,
  publishSelfHostedFeed,
  supportsDirectoryPicker,
  type OutboundFeedStatus,
  type ServerFeedPublishResult,
} from '@/hooks/useWorkbenchServices';

export interface PublishFeedDialogDeps {
  getOutboundFeedStatus?: typeof getOutboundFeedStatus;
  publishSelfHostedFeed?: typeof publishSelfHostedFeed;
  exportFeedRepositoryZip?: typeof exportFeedRepositoryZip;
  exportFeedRepositoryToDirectory?: typeof exportFeedRepositoryToDirectory;
  supportsDirectoryPicker?: typeof supportsDirectoryPicker;
  copyText?: (text: string) => Promise<void>;
}

export interface PublishFeedDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Optional single-notebook slug scope (e.g. when opened from `/notebook/:slug`). */
  notebookSlug?: string;
  /** Called after a successful publish or export. */
  onPublished?: (report: PublishFeedReport) => void;
  /** Optional dependency overrides for unit tests and Storybook. */
  deps?: PublishFeedDialogDeps;
}

const TARGET_TAB_TEST_IDS: Record<PublishTargetKind, string> = {
  'self-hosted': TEST_IDS.PUBLISH_FEED_TAB_SELF_HOSTED,
  'github-zip': TEST_IDS.PUBLISH_FEED_TAB_GITHUB_ZIP,
  cloud: TEST_IDS.PUBLISH_FEED_TAB_CLOUD,
};

function targetIcon(kind: PublishTargetKind) {
  if (kind === 'self-hosted') return <Server className="size-3.5 shrink-0" aria-hidden="true" />;
  if (kind === 'github-zip') return <Globe className="size-3.5 shrink-0" aria-hidden="true" />;
  return <Cloud className="size-3.5 shrink-0" aria-hidden="true" />;
}

async function defaultCopyText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
  }
}

function formatTimestamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toLocaleString();
}

function SchemaV10ArtifactsSummary({
  mode,
  report,
}: {
  mode: 'self-hosted' | 'github-zip';
  report: PublishFeedReport | null;
}) {
  const schemaVersion = report?.manifest.schema ?? SEED_SCHEMA;
  const headNotebooks = Object.values(report?.head?.notebooks ?? {});
  const totalPages = headNotebooks.reduce((sum, nb) => sum + (nb.pages ?? 0), 0);
  const deltaNotebooks = headNotebooks.filter((nb) => Boolean(nb.latestDelta)).length;

  return (
    <div
      data-testid={TEST_IDS.PUBLISH_FEED_ARTIFACTS_SUMMARY}
      className="rounded-md border border-border/70 bg-muted/20 p-3 space-y-2 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-foreground">
          {mode === 'self-hosted'
            ? 'Incremental Feed Artifacts (/feed/)'
            : 'Static Feed Artifacts (dist/)'}
        </span>
        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
          SEED_SCHEMA = {schemaVersion}
        </span>
      </div>
      <ul className="grid gap-1 sm:grid-cols-2 text-muted-foreground">
        <li>
          <code className="font-mono text-foreground">head.json</code> — version digest
          {mode === 'self-hosted' ? ' + dynamic-delta' : ' & ETag'}
        </li>
        <li>
          <code className="font-mono text-foreground">indexes/</code> — sharded{' '}
          <code className="font-mono">meta.json</code> + <code className="font-mono">p&lt;k&gt;.json</code>
        </li>
        <li>
          <code className="font-mono text-foreground">deltas/</code> — rolling{' '}
          <code className="font-mono">v&lt;n&gt;.json</code> patches
        </li>
        <li>
          <code className="font-mono text-foreground">records/@vN.json</code> — immutable lazy bodies
        </li>
      </ul>
      {report && (
        <p className="text-[11px] text-foreground border-t border-border/60 pt-1.5 tabular-nums">
          Built v{report.manifest.version} (Schema v{schemaVersion}): {report.notebooks.length} notebook(s) ·{' '}
          {report.totalNotes} note(s) · {report.totalPublicSessions} public session(s)
          {headNotebooks.length > 0
            ? ` · ${totalPages} sharded page(s) · ${deltaNotebooks} delta(s)`
            : ''}
        </p>
      )}
    </div>
  );
}

export function PublishFeedDialog({
  open,
  onOpenChange,
  notebookSlug,
  onPublished,
  deps,
}: PublishFeedDialogProps) {
  const fetchStatus = deps?.getOutboundFeedStatus ?? getOutboundFeedStatus;
  const runServerPublish = deps?.publishSelfHostedFeed ?? publishSelfHostedFeed;
  const runZipExport = deps?.exportFeedRepositoryZip ?? exportFeedRepositoryZip;
  const runFolderExport = deps?.exportFeedRepositoryToDirectory ?? exportFeedRepositoryToDirectory;
  const canPickFolder = (deps?.supportsDirectoryPicker ?? supportsDirectoryPicker)();
  const copyText = deps?.copyText ?? defaultCopyText;

  const [status, setStatus] = useState<OutboundFeedStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [selectedTab, setSelectedTab] = useState<PublishTargetKind>('github-zip');
  const [feedName, setFeedName] = useState('My Published Feed');
  const [feedDescription, setFeedDescription] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [cloudHandleInput, setCloudHandleInput] = useState('');
  const [busyAction, setBusyAction] = useState<null | 'server' | 'zip' | 'folder' | 'cloud'>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [lastPublishResult, setLastPublishResult] = useState<ServerFeedPublishResult | null>(null);
  const [lastPublishReport, setLastPublishReport] = useState<PublishFeedReport | null>(null);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    setError(null);
    try {
      const next = await fetchStatus();
      setStatus(next);
      setSelectedTab(
        next.activeTarget ??
          (next.mode === 'cloud' ? 'cloud' : next.mode === 'self-hosted' ? 'self-hosted' : 'github-zip'),
      );
      if (next.username) {
        setCloudHandleInput((prev) => prev || next.username || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingStatus(false);
    }
  }, [fetchStatus]);

  useEffect(() => {
    if (open) {
      void loadStatus();
    }
  }, [open, loadStatus]);

  const targets: PublishTarget[] = useMemo(() => {
    if (status?.targets?.length) return status.targets;
    return [
      { kind: 'github-zip', label: 'GitHub Pages (.zip)', available: true, active: true },
      { kind: 'self-hosted', label: 'Self-Hosted Server', available: false },
      { kind: 'cloud', label: 'Cloud (@username)', available: false },
    ];
  }, [status]);

  const activeTargetObj = useMemo(
    () => targets.find((t) => t.kind === selectedTab) ?? targets[0]!,
    [targets, selectedTab],
  );

  const cloudOrigin = useMemo(() => {
    const fromTarget = targets.find((t) => t.kind === 'cloud')?.origin;
    if (fromTarget) return fromTarget;
    if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null') {
      return window.location.origin;
    }
    return 'https://wod.wiki';
  }, [targets]);

  const normalizedCloudHandle = normalizeCloudUsername(cloudHandleInput);
  const cloudHandleValid = normalizedCloudHandle.length > 0 && isValidCloudUsername(normalizedCloudHandle);

  const cloudFeedUrlPreview = useMemo(() => {
    if (!cloudHandleValid) return null;
    try {
      return resolveCloudFeedUrl(cloudOrigin, normalizedCloudHandle);
    } catch {
      return null;
    }
  }, [cloudOrigin, normalizedCloudHandle, cloudHandleValid]);

  const cloudNotebookUrlPreview = useMemo(() => {
    if (!cloudHandleValid) return null;
    try {
      return resolveCloudNotebookUrl(cloudOrigin, normalizedCloudHandle, notebookSlug ?? 'benchmarks');
    } catch {
      return null;
    }
  }, [cloudOrigin, normalizedCloudHandle, cloudHandleValid, notebookSlug]);

  const cloudSubscribeUrlPreview = useMemo(() => {
    if (!cloudFeedUrlPreview) return null;
    try {
      return resolveSubscribeUrl(cloudOrigin, cloudFeedUrlPreview);
    } catch {
      return null;
    }
  }, [cloudOrigin, cloudFeedUrlPreview]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await copyText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      toast({ title: 'Copy failed', description: 'Could not access clipboard.', variant: 'destructive' });
    }
  };

  const publishOpts = {
    name: feedName.trim() || 'My Published Feed',
    ...(feedDescription.trim() ? { description: feedDescription.trim() } : {}),
    ...(repoUrl.trim() ? { repositoryUrl: repoUrl.trim() } : {}),
    ...(notebookSlug ? { notebookSlug } : {}),
  };

  const handleServerPublish = async (modeKey: 'server' | 'cloud') => {
    if (busyAction) return;
    setBusyAction(modeKey);
    setError(null);
    try {
      const res = await runServerPublish(publishOpts);
      setLastPublishResult(res);
      setLastPublishReport(res.report);
      toast(formatPublishSuccessToast(modeKey, {
        version: res.report.manifest.version,
        totalNotes: res.report.totalNotes,
        totalPublicSessions: res.report.totalPublicSessions,
        feedUrl: res.feedUrl,
      }));
      onPublished?.(res.report);
      await loadStatus();
    } catch (err) {
      const descriptor = formatPublishFailureToast(modeKey, err);
      setError(descriptor.description);
      toast(descriptor);
    } finally {
      setBusyAction(null);
    }
  };

  const handleZipExport = async () => {
    if (busyAction) return;
    setBusyAction('zip');
    setError(null);
    try {
      const report = await runZipExport(publishOpts);
      setLastPublishReport(report);
      toast(formatPublishSuccessToast('zip', {
        notebookCount: report.notebooks.length,
        totalNotes: report.totalNotes,
        totalPublicSessions: report.totalPublicSessions,
      }));
      onPublished?.(report);
      await loadStatus();
    } catch (err) {
      const descriptor = formatPublishFailureToast('zip', err);
      setError(descriptor.description);
      toast(descriptor);
    } finally {
      setBusyAction(null);
    }
  };

  const handleFolderExport = async () => {
    if (busyAction) return;
    setBusyAction('folder');
    setError(null);
    try {
      const report = await runFolderExport(publishOpts);
      if (report) {
        setLastPublishReport(report);
        toast(formatPublishSuccessToast('folder', {
          notebookCount: report.notebooks.length,
          totalNotes: report.totalNotes,
          totalPublicSessions: report.totalPublicSessions,
        }));
        onPublished?.(report);
        await loadStatus();
      }
    } catch (err) {
      const descriptor = formatPublishFailureToast('folder', err);
      setError(descriptor.description);
      toast(descriptor);
    } finally {
      setBusyAction(null);
    }
  };

  const statusBadge = (() => {
    if (loadingStatus && !status) {
      return { label: 'Checking…', tone: 'bg-muted text-muted-foreground' };
    }
    if (!status?.hasPublicContent) {
      return { label: 'No public notebooks', tone: 'bg-muted text-muted-foreground' };
    }
    if (status.dirty) {
      return {
        label: status.activeTarget === 'github-zip' ? 'Not yet exported' : 'Unpublished changes',
        tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30',
      };
    }
    return {
      label: status.publishedVersion ? `Up to date (v${status.publishedVersion})` : 'Up to date',
      tone: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30',
    };
  })();

  const selfHostedFeedUrl = lastPublishResult?.feedUrl ?? status?.feedUrl ?? targets.find((t) => t.kind === 'self-hosted')?.feedUrl;
  const selfHostedSubscribeUrl =
    lastPublishResult?.subscribeUrl ??
    status?.subscribeUrl ??
    targets.find((t) => t.kind === 'self-hosted')?.subscribeUrl;

  const formattedLastExported = formatTimestamp(status?.lastExportedAt ?? status?.builtAt);

  return (
    <EditorDialog
      open={open}
      onClose={() => onOpenChange(false)}
      title={notebookSlug ? `Publish Feed · ${notebookSlug}` : 'Publish Feed'}
      description="Publish your public notebooks via a self-hosted server, a GitHub Pages repository archive, or Cloud @username routing."
      presentation="sheet"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            Only notebooks marked <strong>Public</strong> (and opted-in public sessions) are included.
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-4" data-testid={TEST_IDS.PUBLISH_FEED_DIALOG}>
        {/* Status summary banner */}
        <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className={cn('text-xs font-medium', statusBadge.tone)}
                data-testid={TEST_IDS.PUBLISH_FEED_STATUS_BADGE}
              >
                {status?.dirty === false && status.hasPublicContent ? (
                  <CheckCircle2 className="mr-1 size-3" aria-hidden="true" />
                ) : null}
                {statusBadge.label}
              </Badge>
              {status && (
                <span className="text-xs text-muted-foreground">
                  {status.publicNotebooks} notebook(s) · {status.publicNotes} note(s) · {status.publicSessions} public session(s) · Schema v{lastPublishReport?.manifest.schema ?? SEED_SCHEMA}
                </span>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void loadStatus()}
              disabled={loadingStatus || busyAction !== null}
              className="h-7 px-2 text-xs gap-1"
            >
              <RefreshCw className={cn('size-3', loadingStatus && 'animate-spin')} aria-hidden="true" />
              <span>Refresh</span>
            </Button>
          </div>

          {formattedLastExported && (
            <p className="text-xs text-muted-foreground" data-testid={TEST_IDS.PUBLISH_FEED_LAST_EXPORTED}>
              Last {status?.activeTarget === 'github-zip' ? 'exported' : 'published'}: {formattedLastExported}
              {status?.manifestSha256 ? (
                <span className="ml-2 font-mono text-[11px] opacity-80">
                  ({status.manifestSha256.slice(0, 8)})
                </span>
              ) : null}
            </p>
          )}

          {status && status.changes.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5" data-testid={TEST_IDS.PUBLISH_FEED_CHANGES_LIST}>
              {status.changes.map((c) => (
                <span
                  key={`${c.notebookId}-${c.status}`}
                  className="inline-flex items-center gap-1 rounded bg-background px-1.5 py-0.5 text-[11px] font-mono border border-border"
                >
                  <span className="uppercase text-[10px] text-muted-foreground">{c.status}</span>
                  <span>{c.notebookId.replace(/^notebook\./, '')}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Three-plane target tabs (active hosting mode first) */}
        <div role="tablist" aria-label="Publish target" className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
          {targets.map((target) => {
            const isSelected = selectedTab === target.kind;
            return (
              <button
                key={target.kind}
                type="button"
                role="tab"
                aria-selected={isSelected}
                data-testid={TARGET_TAB_TEST_IDS[target.kind]}
                onClick={() => {
                  setSelectedTab(target.kind);
                  setError(null);
                }}
                className={cn(
                  'flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors',
                  isSelected
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                )}
              >
                <span className="flex items-center gap-1.5 min-w-0 truncate">
                  {targetIcon(target.kind)}
                  <span className="truncate">{target.label}</span>
                </span>
                {target.active && (
                  <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary-foreground shrink-0">
                    Active
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Shared feed metadata fields */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="publish-feed-name" className="text-xs">
              Feed name
            </Label>
            <Input
              id="publish-feed-name"
              data-testid={TEST_IDS.PUBLISH_FEED_NAME_INPUT}
              value={feedName}
              onChange={(e) => setFeedName(e.target.value)}
              placeholder="My Published Feed"
              disabled={busyAction !== null}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="publish-feed-desc" className="text-xs">
              Description (optional)
            </Label>
            <Input
              id="publish-feed-desc"
              data-testid={TEST_IDS.PUBLISH_FEED_DESC_INPUT}
              value={feedDescription}
              onChange={(e) => setFeedDescription(e.target.value)}
              placeholder="Weekly workouts & benchmarks"
              disabled={busyAction !== null}
              className="h-8 text-xs"
            />
          </div>
        </div>

        {error && (
          <p
            data-testid={TEST_IDS.PUBLISH_DIALOG_ERROR}
            className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 p-2.5 text-xs text-destructive"
          >
            <AlertCircle className="size-3.5 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}

        {/* Plane 1: Self-Hosted Server */}
        {selectedTab === 'self-hosted' && (
          <div className="rounded-lg border border-border bg-card p-4 space-y-3" role="tabpanel">
            <div>
              <h4 className="text-sm font-semibold text-foreground">Self-Hosted Server (`/feed/`)</h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Compile your public notebooks directly to this server&apos;s `/feed/` endpoint with CORS enabled
                and incremental <code className="font-mono">head.json</code>, sharded{' '}
                <code className="font-mono">indexes/</code>, rolling <code className="font-mono">deltas/</code>, and
                immutable <code className="font-mono">records/@vN.json</code>.
              </p>
            </div>

            <SchemaV10ArtifactsSummary mode="self-hosted" report={lastPublishReport} />

            {activeTargetObj.available ? (
              <>
                {selfHostedFeedUrl && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <code className="flex-1 truncate rounded border border-border bg-muted/40 px-2.5 py-1.5 text-xs font-mono">
                        {selfHostedFeedUrl}
                      </code>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid={TEST_IDS.PUBLISH_FEED_COPY_URL_BTN}
                        onClick={() => void handleCopy('server-url', selfHostedFeedUrl)}
                        className="gap-1.5 shrink-0"
                      >
                        {copiedKey === 'server-url' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                        <span>{copiedKey === 'server-url' ? 'Copied' : 'Copy URL'}</span>
                      </Button>
                    </div>
                    {selfHostedSubscribeUrl && (
                      <div className="flex items-center gap-2">
                        <code className="flex-1 truncate rounded border border-border bg-muted/40 px-2.5 py-1.5 text-xs font-mono text-muted-foreground">
                          {selfHostedSubscribeUrl}
                        </code>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          data-testid={TEST_IDS.PUBLISH_FEED_COPY_SUBSCRIBE_BTN}
                          onClick={() => void handleCopy('server-sub', selfHostedSubscribeUrl)}
                          className="gap-1.5 shrink-0"
                        >
                          {copiedKey === 'server-sub' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                          <span>{copiedKey === 'server-sub' ? 'Copied' : 'Subscribe Link'}</span>
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busyAction !== null || !status?.hasPublicContent}
                    data-testid={TEST_IDS.PUBLISH_FEED_SERVER_SUBMIT_BTN}
                    onClick={() => void handleServerPublish('server')}
                    className="gap-1.5"
                  >
                    {busyAction === 'server' ? (
                      <RefreshCw className="size-3.5 animate-spin" />
                    ) : (
                      <Upload className="size-3.5" />
                    )}
                    <span>{busyAction === 'server' ? 'Publishing…' : 'Publish Snapshot'}</span>
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground leading-relaxed">
                {activeTargetObj.unavailableReason ??
                  'Start `wod server` or deploy the API server to publish directly to `/feed/`.'}
              </p>
            )}
          </div>
        )}

        {/* Plane 2: Web / GitHub Pages (.zip + README.md) */}
        {selectedTab === 'github-zip' && (
          <div className="rounded-lg border border-border bg-card p-4 space-y-3" role="tabpanel">
            <div>
              <h4 className="text-sm font-semibold text-foreground">GitHub Pages Repository (.zip / Folder)</h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Export a complete repository directory with a subscriber <code className="font-mono">README.md</code>, a
                step-by-step <code className="font-mono">PUBLISHING.md</code> guide,{' '}
                <code className="font-mono">.github/workflows/publish-feed.yml</code>, and pre-compiled{' '}
                <code className="font-mono">dist/</code> incremental feed artifacts (<code className="font-mono">head.json</code>,
                sharded <code className="font-mono">indexes/</code>, rolling <code className="font-mono">deltas/</code>, and
                immutable <code className="font-mono">records/@vN.json</code>).
              </p>
            </div>

            <SchemaV10ArtifactsSummary mode="github-zip" report={lastPublishReport} />

            <div className="space-y-1">
              <Label htmlFor="publish-feed-repo" className="text-xs">
                GitHub repository URL (optional — personalizes README commands &amp; live feed URL)
              </Label>
              <Input
                id="publish-feed-repo"
                data-testid={TEST_IDS.PUBLISH_FEED_REPO_INPUT}
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="https://github.com/username/my-wod-feed"
                disabled={busyAction !== null}
                className="h-8 text-xs font-mono"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={busyAction !== null || !status?.hasPublicContent}
                title={!status?.hasPublicContent ? 'Nothing published yet — mark a notebook Public to publish it.' : undefined}
                aria-busy={busyAction === 'zip'}
                data-testid={TEST_IDS.PUBLISH_FEED_ZIP_EXPORT_BTN}
                onClick={() => void handleZipExport()}
                className="gap-1.5"
              >
                {busyAction === 'zip' ? (
                  <RefreshCw className="size-3.5 animate-spin" />
                ) : (
                  <Download className="size-3.5" />
                )}
                <span>{busyAction === 'zip' ? 'Exporting…' : 'Export Feed Repository (.zip)'}</span>
              </Button>
              {canPickFolder && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busyAction !== null || !status?.hasPublicContent}
                  title={!status?.hasPublicContent ? 'Nothing published yet — mark a notebook Public to publish it.' : undefined}
                  aria-busy={busyAction === 'folder'}
                  data-testid={TEST_IDS.PUBLISH_FEED_FOLDER_EXPORT_BTN}
                  onClick={() => void handleFolderExport()}
                  className="gap-1.5"
                >
                  <FolderOutput className="size-3.5" />
                  <span>{busyAction === 'folder' ? 'Writing…' : 'Export to Folder'}</span>
                </Button>
              )}
            </div>
            {status && !status.hasPublicContent && (
              <p className="text-xs text-muted-foreground">
                Nothing published yet — mark a notebook Public to publish it.
              </p>
            )}

            <ol className="list-decimal list-inside space-y-1 rounded-md border border-border/70 bg-muted/20 p-3 text-xs text-muted-foreground">
              <li>Create a public GitHub repository and push or upload the unzipped directory.</li>
              <li>Enable <strong>Settings → Pages → GitHub Actions</strong> (or serve <code className="font-mono">dist/</code> directly).</li>
              <li>Share your live URL (<code className="font-mono">https://&lt;user&gt;.github.io/&lt;repo&gt;/</code>) or open the included <code className="font-mono">PUBLISHING.md</code> for full commands.</li>
            </ol>
          </div>
        )}

        {/* Plane 3: Cloud-Hosted (@username) */}
        {selectedTab === 'cloud' && (
          <div className="rounded-lg border border-border bg-card p-4 space-y-3" role="tabpanel">
            <div>
              <h4 className="text-sm font-semibold text-foreground">Cloud-Hosted Feed (`@username` Routing)</h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Namespace-safe account URLs for hosted feeds and notebooks under <code className="font-mono">/@username/</code>.
              </p>
            </div>

            <div className="space-y-1">
              <Label htmlFor="publish-feed-cloud-username" className="text-xs">
                Account handle (`@username`)
              </Label>
              <Input
                id="publish-feed-cloud-username"
                data-testid={TEST_IDS.PUBLISH_FEED_CLOUD_USERNAME_INPUT}
                value={cloudHandleInput}
                onChange={(e) => setCloudHandleInput(e.target.value)}
                placeholder="@coach-alex"
                disabled={busyAction !== null}
                className="h-8 text-xs font-mono"
              />
              {cloudHandleInput.trim().length > 0 && !cloudHandleValid && (
                <p className="text-[11px] text-destructive">
                  Use 1–39 lowercase letters, digits, or hyphens (cannot start/end with hyphen or use a reserved route).
                </p>
              )}
            </div>

            {cloudFeedUrlPreview && (
              <div className="space-y-2 rounded-md border border-border/70 bg-muted/20 p-2.5">
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Cloud Feed URL</span>
                  <div className="flex items-center gap-2">
                    <code
                      className="flex-1 truncate rounded border border-border bg-background px-2 py-1 text-xs font-mono"
                      data-testid={TEST_IDS.PUBLISH_FEED_CLOUD_URL_PREVIEW}
                    >
                      {cloudFeedUrlPreview}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleCopy('cloud-feed', cloudFeedUrlPreview)}
                      className="h-7 px-2 text-xs gap-1 shrink-0"
                    >
                      {copiedKey === 'cloud-feed' ? <Check className="size-3" /> : <Copy className="size-3" />}
                      <span>{copiedKey === 'cloud-feed' ? 'Copied' : 'Copy'}</span>
                    </Button>
                  </div>
                </div>

                {cloudNotebookUrlPreview && (
                  <div className="space-y-1">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      Notebook URL{notebookSlug ? ` (${notebookSlug})` : ' (example)'}
                    </span>
                    <div className="flex items-center gap-2">
                      <code
                        className="flex-1 truncate rounded border border-border bg-background px-2 py-1 text-xs font-mono text-muted-foreground"
                        data-testid={TEST_IDS.PUBLISH_FEED_CLOUD_NOTEBOOK_URL_PREVIEW}
                      >
                        {cloudNotebookUrlPreview}
                      </code>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleCopy('cloud-nb', cloudNotebookUrlPreview)}
                        className="h-7 px-2 text-xs gap-1 shrink-0"
                      >
                        {copiedKey === 'cloud-nb' ? <Check className="size-3" /> : <Copy className="size-3" />}
                        <span>{copiedKey === 'cloud-nb' ? 'Copied' : 'Copy'}</span>
                      </Button>
                    </div>
                  </div>
                )}

                {cloudSubscribeUrlPreview && (
                  <div className="flex items-center justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleCopy('cloud-sub', cloudSubscribeUrlPreview)}
                      className="h-7 px-2 text-xs gap-1"
                    >
                      {copiedKey === 'cloud-sub' ? <Check className="size-3" /> : <Copy className="size-3" />}
                      <span>{copiedKey === 'cloud-sub' ? 'Copied Subscribe Link' : 'Copy Subscribe Link'}</span>
                    </Button>
                  </div>
                )}
              </div>
            )}

            {activeTargetObj.available ? (
              <Button
                type="button"
                size="sm"
                disabled={busyAction !== null || !status?.hasPublicContent || !cloudHandleValid}
                data-testid={TEST_IDS.PUBLISH_FEED_CLOUD_SUBMIT_BTN}
                onClick={() => void handleServerPublish('cloud')}
                className="gap-1.5"
              >
                {busyAction === 'cloud' ? (
                  <RefreshCw className="size-3.5 animate-spin" />
                ) : (
                  <Cloud className="size-3.5" />
                )}
                <span>{busyAction === 'cloud' ? 'Publishing…' : 'Publish to Cloud'}</span>
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground leading-relaxed">
                {activeTargetObj.unavailableReason ??
                  'Connect to a WOD Wiki Cloud API deployment with `WOD_CLOUD_USERNAME` configured to publish directly to `/@username/feed/`.'}
              </p>
            )}
          </div>
        )}
      </div>
    </EditorDialog>
  );
}
