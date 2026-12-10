import type { SeedManifest } from '../seed/contract';
import { APP_ORIGIN, QR_SCRIPT_ID, qrInlineScript } from './qr';

export interface LandingNote {
  title: string;
  path: string;
  date?: number;
  recordPath?: string;
  content?: string;
  publicSessions?: number;
}

export interface LandingNotebook {
  id: string;
  label: string;
  notes: LandingNote[];
}

export interface FeedLandingData {
  manifest: SeedManifest;
  totalMs: number;
  passMs: { scan: number; blockIndex: number; parseGate: number; blockEfforts: number; write: number };
  fileCount: number;
  notebooks: LandingNotebook[];
  appOrigin?: string;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function isoDate(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function chunkRowHtml(c: SeedManifest['chunks'][number]): string {
  const kind = c.kind ?? 'notes';
  return `<tr><td>${escapeHtml(c.id)}</td><td>${kind}</td><td>${c.count}</td><td>${(c.bytes / 1024).toFixed(1)} KB</td><td><code>${c.sha256.slice(0, 8)}</code></td></tr>`;
}

function noteHtml(note: LandingNote): string {
  const date = isoDate(note.date);
  const dataTag = note.publicSessions && note.publicSessions > 0
    ? ` · <strong>+${note.publicSessions} session${note.publicSessions === 1 ? '' : 's'}</strong>`
    : '';
  const meta = [date, `<code>${escapeHtml(note.path)}</code>`].filter(Boolean).join(' · ');
  const source = note.content
    ? `<details><summary>source</summary><pre>${escapeHtml(note.content)}</pre></details>`
    : '';
  const record = note.recordPath ? ` · <a href="${escapeHtml(note.recordPath)}">record</a>` : '';
  return `      <li><span class="title">${escapeHtml(note.title)}</span> <span class="meta">${meta}${record}${dataTag}</span>${source}</li>`;
}

function notebookHtml(notebook: LandingNotebook, fallbackHref: string): string {
  const notes = notebook.notes.map(noteHtml).join('\n');
  return `    <section class="notebook">
      <h3>${escapeHtml(notebook.label)} <small>${escapeHtml(notebook.id)} · ${notebook.notes.length} note${notebook.notes.length === 1 ? '' : 's'}</small></h3>
      <div class="notebook-actions">
        <a class="btn btn-outline btn-sm" href="${escapeHtml(fallbackHref)}" data-subscribe-notebook="${escapeHtml(notebook.id)}">Subscribe to Notebook</a>
        <details class="qr-disclosure no-print">
          <summary class="btn btn-ghost btn-sm">Phone QR</summary>
          <div class="qr-disclosure-body">
            <div class="qr-plate qr-plate-sm" data-qr-notebook="${escapeHtml(notebook.id)}" data-qr-label="QR code to subscribe to ${escapeHtml(notebook.label)}"></div>
          </div>
        </details>
      </div>
      <ul>
${notes}
      </ul>
    </section>`;
}

export function renderFeedLandingHtml(data: FeedLandingData): string {
  const { manifest, totalMs, passMs, fileCount, notebooks, appOrigin = APP_ORIGIN } = data;
  const fallbackHref = `${appOrigin.replace(/\/+$/, '')}/feed`;
  const totalBytes = manifest.chunks.reduce((s, c) => s + c.bytes, 0);
  const totalNotes = notebooks.reduce((s, n) => s + n.notes.length, 0);
  const updatedDate = isoDate(Date.parse(manifest.builtAt));
  const summaryMeta = [
    `${notebooks.length} notebook${notebooks.length === 1 ? '' : 's'}`,
    `${totalNotes} note${totalNotes === 1 ? '' : 's'}`,
    updatedDate ? `Updated ${updatedDate}` : '',
  ].filter(Boolean).join(' · ');
  const dirtyBadge = manifest.dirty
    ? ' <strong style="color:#b45309">(dirty working tree — not reproducible from <code>' + escapeHtml(manifest.commit ?? '') + '</code>)</strong>'
    : '';
  const title = manifest.name ? `${manifest.name} — feed` : 'Feed';
  const description = manifest.description ? `<p class="desc">${escapeHtml(manifest.description)}</p>` : '';
  const repoLink = manifest.repositoryUrl
    ? `<p class="meta"><a href="${escapeHtml(manifest.repositoryUrl)}">${escapeHtml(manifest.repositoryUrl)}</a></p>`
    : '';
  const contents = notebooks.length
    ? notebooks.map((nb) => notebookHtml(nb, fallbackHref)).join('\n')
    : '    <p class="meta">This feed publishes no notebooks yet.</p>';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body { font-family: system-ui, sans-serif; max-width: 960px; margin: 2rem auto; padding: 0 1rem; color: #1f2937; line-height: 1.5; }
  h1 { font-size: 1.5rem; margin: 0 0 .5rem; }
  h2 { font-size: 1.1rem; margin-top: 2rem; }
  h3 { font-size: 1rem; margin: 1.25rem 0 .25rem; }
  .table-scroll { overflow-x: auto; max-width: 100%; }
  table { border-collapse: collapse; width: 100%; font-size: 0.9rem; font-variant-numeric: tabular-nums; }
  th, td { text-align: left; padding: 0.4rem 0.6rem; border-bottom: 1px solid #e5e7eb; white-space: nowrap; }
  code { font-size: 0.85em; overflow-wrap: anywhere; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.25rem 1rem; font-size: 0.95rem; }
  dt { font-weight: 600; }
  ul { list-style: none; padding-left: 0; margin: .5rem 0 0; }
  li { padding: .45rem 0; border-bottom: 1px solid #e5e7eb; }
  li .title { font-weight: 600; }
  .meta { color: #6b7280; font-size: 0.85rem; font-variant-numeric: tabular-nums; }
  .desc { font-size: 1rem; margin: .25rem 0 .75rem; max-width: 65ch; }
  pre { overflow-x: auto; background: #f3f4f6; padding: 0.6rem; border-radius: 0.25rem; font-size: 0.8rem; }
  summary { cursor: pointer; color: #6b7280; font-size: 0.85rem; }
  small { font-weight: 400; color: #6b7280; }
  .hero-card { border: 1px solid #e5e7eb; border-radius: 1rem; padding: 1.25rem; margin: 1rem 0 1.5rem; background: #fff; }
  .hero-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.25rem; align-items: center; }
  @media (min-width: 640px) { .hero-grid { grid-template-columns: minmax(0, 1fr) auto; gap: 1.5rem; } }
  .hero-computer { min-width: 0; }
  .hero-phone { display: flex; flex-direction: column; align-items: center; gap: .5rem; }
  .action-row { display: flex; flex-wrap: wrap; gap: .625rem; margin: .85rem 0 .65rem; }
  .notebook-actions { display: flex; flex-wrap: wrap; align-items: flex-start; gap: .5rem; margin: .5rem 0; }
  .btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: .5rem 1rem; border-radius: .5rem; font-size: .875rem; font-weight: 600; font-family: inherit; text-decoration: none; cursor: pointer; border: 1px solid #1f2937; background: transparent; color: #1f2937; line-height: 1.2; }
  .btn-primary { background: #1f2937; color: #fff; }
  .btn-outline { background: transparent; color: #1f2937; border-color: #9ca3af; }
  .btn-ghost { border-color: transparent; color: #4b5563; }
  @media (min-width: 768px) { .btn { min-height: 40px; } .btn-sm { min-height: 36px; padding: .4rem .8rem; font-size: .825rem; } }
  .qr-disclosure > summary { list-style: none; }
  .qr-disclosure > summary::-webkit-details-marker { display: none; }
  .qr-disclosure-body { padding-top: .5rem; }
  .qr-plate { background: #ffffff; padding: .75rem; border-radius: .75rem; border: 1px solid #e5e7eb; display: inline-block; }
  .qr-plate-sm { padding: .5rem; }
  .qr-svg { width: 192px; height: 192px; display: block; }
  .qr-plate-sm .qr-svg { width: 176px; height: 176px; }
  .qr-caption { margin: 0; font-size: .8rem; color: #6b7280; text-align: center; }
  .feed-url-line { margin: .35rem 0; font-size: .825rem; color: #6b7280; overflow-wrap: anywhere; }
  @media print {
    body { margin: 0 auto; max-width: 100%; color: #000; }
    .no-print, [data-copy-feed-url], .qr-disclosure, details > pre, summary { display: none !important; }
    .hero-card { border-color: #000; break-inside: avoid; }
    .hero-grid { grid-template-columns: 1fr auto; }
    .qr-svg { width: 220px; height: 220px; }
  }
</style>
</head>
<body>
<section class="hero-card">
  <div class="hero-grid">
    <div class="hero-computer">
      <h1>${escapeHtml(manifest.name ?? 'Feed')}</h1>
      ${description}
      <p class="meta">${escapeHtml(summaryMeta)}</p>
      ${repoLink}
      <div class="action-row">
        <a class="btn btn-primary" href="${escapeHtml(fallbackHref)}" data-subscribe-feed>Subscribe to Whole Feed</a>
        <button type="button" class="btn btn-outline" data-copy-feed-url>Copy Feed URL</button>
      </div>
      <p class="feed-url-line">Feed URL: <code data-feed-url></code></p>
      <p class="meta">Opens WOD Wiki in your browser to review notebooks and subscribe — no account required. <noscript>JavaScript is off — copy this page's URL into WOD Wiki.</noscript></p>
    </div>
    <div class="hero-phone">
      <div class="qr-plate">
        <div class="qr-slot" data-qr-feed data-qr-label="QR code to subscribe to ${escapeHtml(manifest.name ?? 'Feed')}"></div>
      </div>
      <p class="qr-caption">Scan on your phone to subscribe</p>
    </div>
  </div>
</section>
<p class="meta no-print"><a href="manifest.json">manifest.json</a> — the artifact subscribers import.</p>
<h2>Contents</h2>
<p class="meta">${notebooks.length} notebook${notebooks.length === 1 ? '' : 's'} · ${totalNotes} note${totalNotes === 1 ? '' : 's'}</p>
${contents}
<h2>Version</h2>
<dl>
  <dt>version</dt><dd>${manifest.version} <code>${escapeHtml(manifest.versionLabel ?? '')}</code>${dirtyBadge}</dd>
  <dt>commit</dt><dd><code>${escapeHtml(manifest.commit ?? 'unknown')}</code></dd>
  <dt>built at</dt><dd>${escapeHtml(manifest.builtAt)}</dd>
  <dt>schema</dt><dd>v${manifest.schema}</dd>
</dl>
<h2>Build report</h2>
<dl>
  <dt>total</dt><dd>${totalMs} ms</dd>
  <dt>corpus scan + partition</dt><dd>${passMs.scan} ms (${fileCount} files)</dd>
  <dt>block-index derivation</dt><dd>${passMs.blockIndex} ms</dd>
  <dt>block syntax gate</dt><dd>${passMs.parseGate} ms</dd>
  <dt>block-efforts derivation</dt><dd>${passMs.blockEfforts} ms</dd>
  <dt>chunk writes</dt><dd>${passMs.write} ms</dd>
</dl>
<h2>Chunks (${manifest.chunks.length}, ${(totalBytes / 1024).toFixed(0)} KB total)</h2>
<div class="table-scroll">
<table>
<thead><tr><th>id</th><th>kind</th><th>rows</th><th>size</th><th>sha256</th></tr></thead>
<tbody>
${manifest.chunks.map(chunkRowHtml).join('\n')}
</tbody>
</table>
</div>
<script id="${QR_SCRIPT_ID}">
${qrInlineScript(appOrigin)}
</script>
</body>
</html>
`;
}
