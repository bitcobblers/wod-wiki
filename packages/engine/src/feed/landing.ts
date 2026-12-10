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
  description?: string;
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

const PREVIEW_NOTE_LIMIT = 5;

function noteHtml(note: LandingNote): string {
  const date = isoDate(note.date);
  const sessionsTag =
    note.publicSessions && note.publicSessions > 0
      ? `<span class="note-badge">+${note.publicSessions} session${note.publicSessions === 1 ? '' : 's'}</span>`
      : '';
  const datePart = date ? `<span class="note-date">${escapeHtml(date)}</span>` : '';
  const rightMeta = [sessionsTag, datePart].filter(Boolean).join('');
  return `      <li class="note-row"><span class="title">${escapeHtml(note.title)}</span>${rightMeta ? `<span class="note-meta">${rightMeta}</span>` : ''}</li>`;
}

function notebookHtml(notebook: LandingNotebook, fallbackHref: string): string {
  const headNotes = notebook.notes.slice(0, PREVIEW_NOTE_LIMIT).map(noteHtml).join('\n');
  const restNotes = notebook.notes.slice(PREVIEW_NOTE_LIMIT);
  const desc = notebook.description
    ? `<p class="notebook-desc">${escapeHtml(notebook.description)}</p>`
    : '';
  const notesBody =
    notebook.notes.length === 0
      ? '<p class="meta">No notes in this notebook yet.</p>'
      : `<ul class="note-list">
${headNotes}
      </ul>${
        restNotes.length > 0
          ? `
      <details class="more-notes no-print">
        <summary>Show all ${notebook.notes.length} notes (${restNotes.length} more)</summary>
        <ul class="note-list note-list-more">
${restNotes.map(noteHtml).join('\n')}
        </ul>
      </details>`
          : ''
      }`;
  return `    <article class="notebook-card">
      <div class="notebook-head">
        <h3>${escapeHtml(notebook.label)}</h3>
        <span class="notebook-count">${notebook.notes.length} note${notebook.notes.length === 1 ? '' : 's'}</span>
      </div>
      ${desc}
      <div class="notebook-actions">
        <a class="btn btn-outline btn-sm" href="${escapeHtml(fallbackHref)}" data-subscribe-notebook="${escapeHtml(notebook.id)}">Review Notebook in WOD Wiki</a>
        <details class="qr-disclosure no-print">
          <summary class="btn btn-ghost btn-sm">Scan QR on phone</summary>
          <div class="qr-disclosure-body">
            <div class="qr-plate qr-plate-sm" data-qr-notebook="${escapeHtml(notebook.id)}" data-qr-label="QR code to subscribe to ${escapeHtml(notebook.label)}"></div>
            <p class="qr-caption">Scan to subscribe to ${escapeHtml(notebook.label)}</p>
          </div>
        </details>
      </div>
${notesBody}
    </article>`;
}

function brandMarkSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true" class="brand-mark">
  <rect x="0" y="0" width="32" height="32" rx="8" fill="#49698d" />
  <rect x="0.5" y="0.5" width="31" height="31" rx="7.5" fill="none" stroke="#fcfbf8" stroke-opacity="0.16" stroke-width="1" />
  <g transform="translate(3.2 3.2) scale(0.8)">
    <path d="M10.5 6.5H7a1.5 1.5 0 0 0-1.5 1.5v16A1.5 1.5 0 0 0 7 25.5h3.5" fill="none" stroke="#fcfbf8" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M21.5 6.5H25a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5h-3.5" fill="none" stroke="#fcfbf8" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M12.5 10.6a1.1 1.1 0 0 1 1.66-.95l7.9 4.86a1.15 1.15 0 0 1 0 1.98l-7.9 4.86a1.1 1.1 0 0 1-1.66-.95V10.6Z" fill="#d6e4f0" />
  </g>
</svg>`;
}

export function renderFeedLandingHtml(data: FeedLandingData): string {
  const { manifest, totalMs, passMs, fileCount, notebooks, appOrigin = APP_ORIGIN } = data;
  const safeAppOrigin = appOrigin.replace(/\/+$/, '');
  const fallbackHref = `${safeAppOrigin}/feed`;
  const totalBytes = manifest.chunks.reduce((s, c) => s + c.bytes, 0);
  const totalNotes = notebooks.reduce((s, n) => s + n.notes.length, 0);
  const updatedDate = isoDate(Date.parse(manifest.builtAt));
  const summaryMeta = [
    `${notebooks.length} notebook${notebooks.length === 1 ? '' : 's'}`,
    `${totalNotes} note${totalNotes === 1 ? '' : 's'}`,
    updatedDate ? `Updated ${updatedDate}` : '',
  ].filter(Boolean).join(' · ');
  const dirtyBadge = manifest.dirty
    ? ' <strong class="warn">(dirty working tree — not reproducible from <code>' + escapeHtml(manifest.commit ?? '') + '</code>)</strong>'
    : '';
  const feedTitle = manifest.name?.trim() || 'Published Feed';
  const title = manifest.name ? `${manifest.name} — WOD Wiki Feed` : 'WOD Wiki Feed';
  const metaDesc =
    manifest.description?.trim() ||
    `Subscribe to ${feedTitle} in WOD Wiki — ${notebooks.length} notebook${notebooks.length === 1 ? '' : 's'} and ${totalNotes} plain-text Markdown note${totalNotes === 1 ? '' : 's'}.`;
  const description = manifest.description ? `<p class="desc">${escapeHtml(manifest.description)}</p>` : '';
  const versionLabel = manifest.versionLabel?.trim();
  const versionDisplay =
    versionLabel && versionLabel !== `v${manifest.version}`
      ? `v${manifest.version} <code>${escapeHtml(versionLabel)}</code>`
      : `v${manifest.version}`;
  const commitStr = manifest.commit?.trim();
  const commitRow = commitStr ? `\n  <dt>commit</dt><dd><code>${escapeHtml(commitStr)}</code></dd>` : '';
  const hasPassTimings =
    passMs.scan > 0 || passMs.blockIndex > 0 || passMs.parseGate > 0 || passMs.blockEfforts > 0;
  const buildReportHtml = hasPassTimings
    ? `
<h3>Build report</h3>
<dl>
  <dt>total</dt><dd>${totalMs} ms</dd>
  <dt>corpus scan + partition</dt><dd>${passMs.scan} ms (${fileCount} files)</dd>
  <dt>block-index derivation</dt><dd>${passMs.blockIndex} ms</dd>
  <dt>block syntax gate</dt><dd>${passMs.parseGate} ms</dd>
  <dt>block-efforts derivation</dt><dd>${passMs.blockEfforts} ms</dd>
  <dt>chunk writes</dt><dd>${passMs.write} ms</dd>
</dl>`
    : '';
  const techLinks = [
    '<a href="manifest.json">manifest.json</a>',
    manifest.readmePath ? `<a href="${escapeHtml(manifest.readmePath)}">${escapeHtml(manifest.readmePath)}</a>` : '',
    manifest.repositoryUrl ? `<a href="${escapeHtml(manifest.repositoryUrl)}">Repository</a>` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const contents = notebooks.length
    ? `<div class="notebooks-grid">\n${notebooks.map((nb) => notebookHtml(nb, fallbackHref)).join('\n')}\n</div>`
    : '    <p class="meta">This feed publishes no notebooks yet.</p>';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light dark" />
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(metaDesc)}" />
<meta property="og:title" content="${escapeHtml(title)}" />
<meta property="og:description" content="${escapeHtml(metaDesc)}" />
<meta property="og:type" content="website" />
<style>
  :root {
    --bg: hsl(40 20% 96%);
    --fg: hsl(30 16% 15%);
    --card: hsl(40 38% 98%);
    --muted: hsl(38 18% 90%);
    --muted-fg: hsl(30 13% 37%);
    --primary: hsl(212 32% 42%);
    --primary-fg: hsl(40 38% 98%);
    --primary-hover: hsl(212 32% 35%);
    --border: hsl(36 14% 76%);
    --field-border: hsl(30 12% 50%);
    --warning: hsl(46 52% 37%);
    --ring: hsl(212 32% 42%);
    --font-sans: "Geist Sans", "SF Pro Display", "Helvetica Neue", system-ui, -apple-system, sans-serif;
    --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: hsl(222 16% 21%);
      --fg: hsl(218 22% 76%);
      --card: hsl(222 17% 28%);
      --muted: hsl(222 18% 18%);
      --muted-fg: hsl(219 14% 72%);
      --primary: hsl(210 35% 64%);
      --primary-fg: hsl(222 16% 18%);
      --primary-hover: hsl(210 35% 70%);
      --border: hsl(218 17% 30%);
      --field-border: hsl(218 17% 46%);
      --warning: hsl(38 92% 62%);
      --ring: hsl(210 35% 64%);
    }
  }
  *, *::before, *::after { box-sizing: border-box; }
  ::selection { background: var(--primary); color: var(--primary-fg); }
  :focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
  body {
    font-family: var(--font-sans);
    background: var(--bg);
    color: var(--fg);
    max-width: 960px;
    margin: 0 auto;
    padding: 1.25rem 1rem 3rem;
    line-height: 1.5;
  }
  a { color: var(--primary); text-underline-offset: 3px; }
  a:hover { color: var(--primary-hover); }
  h1 {
    font-size: clamp(1.75rem, 3.5vw, 2.25rem);
    font-weight: 700;
    line-height: 1.15;
    letter-spacing: -0.03em;
    margin: 0 0 .5rem;
    color: var(--fg);
  }
  h2 {
    font-size: 1.125rem;
    font-weight: 700;
    line-height: 1.25;
    letter-spacing: -0.02em;
    margin: 2.25rem 0 .75rem;
  }
  h3 { font-size: 1rem; font-weight: 600; line-height: 1.35; margin: 1.25rem 0 .25rem; }
  code, pre { font-family: var(--font-mono); }
  code { font-size: 0.85em; overflow-wrap: anywhere; }
  .site-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: .75rem;
    padding-bottom: 1rem;
    margin-bottom: 1.25rem;
    border-bottom: 1px solid var(--border);
  }
  .brand-link {
    display: inline-flex;
    align-items: center;
    gap: .625rem;
    color: var(--fg);
    text-decoration: none;
  }
  .brand-link:hover { color: var(--primary); }
  .brand-mark { display: block; flex-shrink: 0; }
  .wordmark { font-size: 1.05rem; letter-spacing: -0.02em; }
  .wordmark-dot { font-family: var(--font-mono); font-weight: 500; color: var(--muted-fg); }
  .header-badge {
    font-size: .75rem;
    font-weight: 600;
    letter-spacing: .05em;
    text-transform: uppercase;
    color: var(--muted-fg);
    background: var(--muted);
    padding: .25rem .625rem;
    border-radius: 9999px;
  }
  .table-scroll { overflow-x: auto; max-width: 100%; }
  table { border-collapse: collapse; width: 100%; font-size: 0.875rem; font-variant-numeric: tabular-nums; }
  th, td { text-align: left; padding: 0.45rem 0.65rem; border-bottom: 1px solid var(--border); white-space: nowrap; }
  th { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted-fg); }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.25rem 1rem; font-size: 0.9rem; font-variant-numeric: tabular-nums; }
  dt { font-weight: 600; color: var(--muted-fg); }
  dd { margin: 0; }
  .notebooks-grid { display: flex; flex-direction: column; gap: 1rem; }
  .notebook-card {
    border: 1px solid var(--border);
    border-radius: 1rem;
    padding: 1.25rem;
    background: var(--card);
  }
  .notebook-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .5rem; }
  .notebook-head h3 { margin: 0; }
  .notebook-count { font-size: .8rem; font-weight: 600; color: var(--muted-fg); font-variant-numeric: tabular-nums; }
  .notebook-desc { margin: .35rem 0 0; font-size: .9rem; color: var(--muted-fg); max-width: 65ch; }
  .note-list { list-style: none; padding-left: 0; margin: .75rem 0 0; }
  .note-list-more { margin-top: .25rem; }
  .note-row { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .5rem; padding: .5rem 0; border-bottom: 1px solid var(--border); }
  .note-row:last-child { border-bottom: none; }
  .note-row .title { font-weight: 600; }
  .note-meta { display: inline-flex; align-items: center; gap: .5rem; font-size: .825rem; color: var(--muted-fg); font-variant-numeric: tabular-nums; }
  .note-date { font-family: var(--font-mono); font-size: .8rem; }
  .note-badge { font-size: .75rem; font-weight: 600; padding: .1rem .45rem; border-radius: 9999px; background: var(--muted); color: var(--fg); }
  .more-notes { margin-top: .25rem; }
  .more-notes > summary { font-weight: 600; color: var(--primary); padding: .65rem 0; min-height: 44px; line-height: 1.4; }
  .tech-drawer { border: 1px solid var(--border); border-radius: .75rem; padding: .25rem 1rem; background: var(--card); }
  .tech-drawer[open] { padding-bottom: 1rem; }
  .tech-drawer > summary { font-weight: 600; color: var(--fg); padding: .65rem 0; min-height: 44px; line-height: 1.4; }
  .tech-drawer-body { margin-top: 1rem; }
  .tech-drawer-body h3 { margin: 1.25rem 0 .5rem; font-size: .9rem; text-transform: uppercase; letter-spacing: .04em; color: var(--muted-fg); }
  .tech-links { margin: 0 0 .75rem; font-size: .85rem; color: var(--muted-fg); }
  .meta { color: var(--muted-fg); font-size: 0.85rem; font-variant-numeric: tabular-nums; }
  .desc { font-size: 1rem; margin: .25rem 0 .75rem; max-width: 65ch; color: var(--fg); }
  .warn { color: var(--warning); }
  pre { overflow-x: auto; background: var(--muted); color: var(--fg); padding: 0.75rem; border-radius: 0.5rem; font-size: 0.8rem; border: 1px solid var(--border); }
  summary { cursor: pointer; color: var(--muted-fg); font-size: 0.85rem; }
  small { font-weight: 400; color: var(--muted-fg); }
  .hero-card {
    border: 1px solid var(--border);
    border-radius: 1rem;
    padding: 1.5rem;
    margin: 0 0 1.75rem;
    background: var(--card);
  }
  .hero-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.25rem; align-items: center; }
  @media (min-width: 640px) { .hero-grid { grid-template-columns: minmax(0, 1fr) auto; gap: 1.75rem; } }
  .hero-computer { min-width: 0; }
  .hero-phone { display: flex; flex-direction: column; align-items: center; gap: .5rem; }
  .action-row { display: flex; flex-wrap: wrap; gap: .625rem; margin: 1rem 0 .75rem; }
  .notebook-actions { display: flex; flex-wrap: wrap; align-items: flex-start; gap: .5rem; margin: .65rem 0; }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: .5rem 1rem;
    border-radius: .5rem;
    font-size: .875rem;
    font-weight: 600;
    font-family: inherit;
    text-decoration: none;
    cursor: pointer;
    border: 1px solid var(--field-border);
    background: var(--card);
    color: var(--fg);
    line-height: 1.2;
    transition: background-color 140ms ease, border-color 140ms ease;
  }
  .btn:hover { background: var(--muted); color: var(--fg); }
  .btn-primary { background: var(--primary); color: var(--primary-fg); border-color: var(--primary); }
  .btn-primary:hover { background: var(--primary-hover); border-color: var(--primary-hover); color: var(--primary-fg); }
  .btn-outline { background: var(--card); color: var(--fg); border-color: var(--field-border); }
  .btn-ghost { background: transparent; border-color: transparent; color: var(--muted-fg); }
  @media (min-width: 768px) { .btn { min-height: 40px; } .btn-sm { min-height: 36px; padding: .4rem .85rem; font-size: .825rem; } }
  .qr-disclosure > summary { list-style: none; }
  .qr-disclosure > summary::-webkit-details-marker { display: none; }
  .qr-disclosure-body { padding-top: .5rem; }
  .qr-plate { background: #ffffff; padding: .75rem; border-radius: .75rem; border: 1px solid var(--border); display: inline-block; }
  .qr-plate-sm { padding: .5rem; }
  .qr-svg { width: 192px; height: 192px; display: block; }
  .qr-plate-sm .qr-svg { width: 176px; height: 176px; }
  .qr-caption { margin: 0; font-size: .8rem; color: var(--muted-fg); text-align: center; }
  .feed-url-line { margin: .35rem 0; font-size: .825rem; color: var(--muted-fg); overflow-wrap: anywhere; }
  .page-footer { margin-top: 2.5rem; padding-top: 1.25rem; border-top: 1px solid var(--border); }
  .footer-note { margin-top: 1rem; font-size: .8rem; color: var(--muted-fg); }
  @media print {
    body { margin: 0 auto; max-width: 100%; background: #ffffff; color: #000000; padding: 0; }
    .no-print, [data-copy-feed-url], .qr-disclosure, details > pre, summary { display: none !important; }
    .hero-card { border-color: #000000; background: #ffffff; break-inside: avoid; }
    .hero-grid { grid-template-columns: 1fr auto; }
    .qr-svg { width: 220px; height: 220px; }
    .site-header { border-bottom-color: #000000; }
  }
</style>
</head>
<body>
<header class="site-header">
  <a class="brand-link" href="${escapeHtml(safeAppOrigin)}/">
    ${brandMarkSvg()}
    <span class="wordmark"><strong>WOD</strong><span class="wordmark-dot">.wiki</span></span>
  </a>
  <span class="header-badge">Published Feed</span>
</header>
<main class="page-main">
<section class="hero-card">
  <div class="hero-grid">
    <div class="hero-computer">
      <h1>${escapeHtml(manifest.name ?? 'Feed')}</h1>
      ${description}
      <p class="meta">${escapeHtml(summaryMeta)}</p>
      <div class="action-row">
        <a class="btn btn-primary" href="${escapeHtml(fallbackHref)}" data-subscribe-feed>Open Feed in WOD Wiki</a>
        <button type="button" class="btn btn-outline" data-copy-feed-url>Copy Feed URL</button>
      </div>
      <p class="feed-url-line">Feed URL: <code data-feed-url></code></p>
      <p class="meta">Review the feed README and notebooks in WOD Wiki before subscribing — runs locally in your browser with no account required. <noscript>JavaScript is off — copy this page's URL into WOD Wiki.</noscript></p>
    </div>
    <div class="hero-phone">
      <div class="qr-plate">
        <div class="qr-slot" data-qr-feed data-qr-label="QR code to subscribe to ${escapeHtml(manifest.name ?? 'Feed')}"></div>
      </div>
      <p class="qr-caption">Scan with your phone camera to subscribe</p>
    </div>
  </div>
</section>
<h2>Notebooks</h2>
<p class="meta">${notebooks.length} notebook${notebooks.length === 1 ? '' : 's'} · ${totalNotes} note${totalNotes === 1 ? '' : 's'}</p>
${contents}
</main>
<footer class="page-footer">
<details class="tech-drawer no-print">
  <summary>Technical &amp; Build Details</summary>
  <div class="tech-drawer-body">
    <p class="tech-links">${techLinks}</p>
    <h3>Version</h3>
    <dl>
      <dt>version</dt><dd>${versionDisplay}${dirtyBadge}</dd>${commitRow}
      <dt>built at</dt><dd>${escapeHtml(manifest.builtAt)}</dd>
      <dt>schema</dt><dd>v${manifest.schema}</dd>
    </dl>${buildReportHtml}
    <h3>Chunks (${manifest.chunks.length}, ${(totalBytes / 1024).toFixed(0)} KB total)</h3>
    <div class="table-scroll">
    <table>
    <thead><tr><th>id</th><th>kind</th><th>rows</th><th>size</th><th>sha256</th></tr></thead>
    <tbody>
    ${manifest.chunks.map(chunkRowHtml).join('\n')}
    </tbody>
    </table>
    </div>
  </div>
</details>
<p class="footer-note">Powered by <a href="${escapeHtml(safeAppOrigin)}/">WOD Wiki</a> — plain-text Markdown workouts, local-first in your browser.</p>
</footer>
<script id="${QR_SCRIPT_ID}">
${qrInlineScript(appOrigin)}
</script>
</body>
</html>
`;
}
