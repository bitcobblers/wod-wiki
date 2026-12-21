#!/usr/bin/env bun
/**
 * Builds the WOD Wiki 8-Layer Ontology Explorer Portal into `.cache/ontology-portal/`
 * (ephemeral build output — never committed to git per ADR-0013 / ADR-0016).
 *
 * Emits:
 *   - index.html             WOD Wiki Geological Field Notebook 8-Layer Explorer
 *   - styles.css & app.js    Shared Mineral / Arctic Frost tokens & runtime
 *   - graph-index.json       Canonical 0-dangling-edge 8-layer GraphIndex
 *   - docs/index.html        Clean HTML LinkML Schema Reference (zero raw Markdown)
 *   - diagrams/index.html    Interactive native SVG + fence-stripped Mermaid diagrams for all 8 layers
 *   - artifacts/index.html   Downloadable JSON, TypeScript & LinkML schema manifests (zero 403s)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'yaml';
import {
  GRAPH_LAYERS,
  buildGraphIndexFromSources,
  type GraphIndex,
  type GraphLayer,
} from '../packages/tools/src/graph/graphQuery';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const VIEWER_SRC = path.join(REPO_ROOT, 'ontology', 'viewer');
const SCHEMA_DIR = path.join(REPO_ROOT, 'ontology', 'schemas');

const outArgIdx = process.argv.indexOf('--out');
const OUT_DIR =
  outArgIdx !== -1 && process.argv[outArgIdx + 1]
    ? path.resolve(REPO_ROOT, process.argv[outArgIdx + 1]!)
    : path.join(REPO_ROOT, '.cache', 'ontology-portal');
const INCLUDE_LINKML_ARTIFACTS = process.argv.includes('--include-linkml-artifacts');

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

function walkYaml(dir: string, acc: string[] = []): string[] {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkYaml(full, acc);
    else if (entry.name.endsWith('.yaml')) acc.push(full);
  }
  return acc.sort();
}

const FENCE_MARK_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4v16M12 4v16M19 4v16M3 9h18M3 15h18"/></svg>`;

function sharedTopbar(activePage: 'explorer' | 'docs' | 'diagrams' | 'artifacts', prefix: string, includeSearch: boolean): string {
  return `<a class="skip-link" href="#main-content">Skip to content</a>
<header class="topbar">
  <div class="topbar-inner">
    <a class="brand-lockup" href="${prefix}index.html">
      <span class="brand-mark">${FENCE_MARK_SVG}</span>
      <span class="brand-title-group">
        <h1 class="brand-title">WOD Wiki Ontology</h1>
        <span class="brand-stats" id="brand-stats">8-Layer Semantic Spine &amp; Delivery Control Plane</span>
      </span>
    </a>
    ${
      includeSearch
        ? `<div class="search-shell">
      <span class="search-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg></span>
      <label for="search-input" class="sr-only">Search ontology classes, workflows, views, journeys, gates, and files</label>
      <input id="search-input" class="search-input" type="search" placeholder="Search nodes, routes, gates, files..." autocomplete="off" spellcheck="false">
      <kbd class="search-kbd" aria-hidden="true">/</kbd>
    </div>`
        : ''
    }
    <nav class="topbar-nav" aria-label="Portal sections">
      ${
        includeSearch
          ? `<button type="button" id="reset-btn" class="btn btn-quiet" disabled>Reset</button>`
          : ''
      }
      <a class="btn btn-quiet" href="${prefix}index.html"${activePage === 'explorer' ? ' aria-current="page"' : ''}>Explorer</a>
      <a class="btn btn-quiet" href="${prefix}docs/index.html"${activePage === 'docs' ? ' aria-current="page"' : ''}>Schema Docs</a>
      <a class="btn btn-quiet" href="${prefix}diagrams/index.html"${activePage === 'diagrams' ? ' aria-current="page"' : ''}>Diagrams</a>
      <a class="btn btn-quiet" href="${prefix}artifacts/index.html"${activePage === 'artifacts' ? ' aria-current="page"' : ''}>Artifacts</a>
      ${
        includeSearch
          ? `<button type="button" id="copy-brief-btn" class="btn" disabled>Copy Change Brief</button>`
          : ''
      }
      <button type="button" id="theme-toggle" class="btn btn-icon btn-quiet" aria-label="Toggle color theme"></button>
    </nav>
  </div>
</header>`;
}

function themeInlineScript(): string {
  return `<script>
(function(){
  var saved=localStorage.getItem('wod-ontology-theme');
  var dark=saved?saved==='dark':(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark',dark);
})();
</script>`;
}

function subpageThemeScript(): string {
  return `<script>
(function(){
  var btn=document.getElementById('theme-toggle');
  function sync(){
    if(!btn) return;
    var dark=document.documentElement.classList.contains('dark');
    btn.setAttribute('aria-pressed',String(dark));
    btn.setAttribute('aria-label',dark?'Switch to Mineral light theme':'Switch to Arctic Frost dark theme');
    btn.innerHTML=dark
      ?'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
      :'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
  }
  sync();
  if(btn) btn.addEventListener('click',function(){
    document.documentElement.classList.add('theme-switching');
    var next=!document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark',next);
    localStorage.setItem('wod-ontology-theme',next?'dark':'light');
    sync();
    void document.documentElement.offsetHeight;
    document.documentElement.classList.remove('theme-switching');
  });
})();
</script>`;
}

function renderExplorerHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="WOD Wiki 8-Layer Ontology Explorer — trace workflows, domain models, views, QA seams, packages, code symbols, and CI/delivery gates.">
  <title>WOD Wiki Ontology — 8-Layer Explorer</title>
  ${themeInlineScript()}
  <link rel="stylesheet" href="./styles.css">
</head>
<body>
  ${sharedTopbar('explorer', './', true)}
  <nav class="tabs-bar" aria-label="Ontology layers">
    <div class="tabs-inner" id="layer-tabs" role="tablist"></div>
  </nav>
  <div class="active-strip" id="active-strip"></div>
  <main class="layout no-inspector" id="layout-root">
    <div id="main-content" tabindex="-1">
      <div id="workspace-main"></div>
    </div>
    <div class="drawer-backdrop" id="drawer-backdrop"></div>
    <aside class="inspector" id="inspector" aria-label="Node inspector"></aside>
  </main>
  <div id="toast" class="toast" role="status" aria-live="polite"></div>
  <div id="live-announcer" class="sr-only" aria-live="polite"></div>
  <script src="./app.js" defer></script>
</body>
</html>
`;
}

interface ParsedSchemaClass {
  name: string;
  layer: string;
  description: string;
  ufo: string;
  isA?: string;
  attributes: Array<{ name: string; range: string; required: boolean; multivalued: boolean; description: string }>;
  sourceFile: string;
}

interface ParsedSchemaEnum {
  name: string;
  layer: string;
  description: string;
  values: Array<{ name: string; description: string }>;
  sourceFile: string;
}

function parseLinkmlSchemas(): { classes: ParsedSchemaClass[]; enums: ParsedSchemaEnum[] } {
  const classes: ParsedSchemaClass[] = [];
  const enums: ParsedSchemaEnum[] = [];
  const files = walkYaml(SCHEMA_DIR);

  for (const file of files) {
    const rel = path.relative(REPO_ROOT, file).replace(/\\/g, '/');
    const doc = yaml.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown> | null;
    if (!doc || typeof doc !== 'object') continue;

    const rawClasses = (doc.classes ?? {}) as Record<string, Record<string, unknown>>;
    for (const [name, def] of Object.entries(rawClasses)) {
      if (def.tree_root === true) continue;
      const subsets = Array.isArray(def.in_subset) ? def.in_subset : [];
      const layer = typeof subsets[0] === 'string' ? subsets[0] : path.basename(file, '.yaml');
      const ann = (def.annotations ?? {}) as Record<string, unknown>;
      const attrs = (def.attributes ?? {}) as Record<string, Record<string, unknown>>;
      classes.push({
        name,
        layer,
        description: String(def.description ?? '').trim(),
        ufo: typeof ann.ufo_stereotype === 'string' ? ann.ufo_stereotype : '',
        isA: typeof def.is_a === 'string' ? def.is_a : undefined,
        attributes: Object.entries(attrs).map(([attrName, attrDef]) => ({
          name: attrName,
          range: String(attrDef?.range ?? 'string'),
          required: Boolean(attrDef?.required),
          multivalued: Boolean(attrDef?.multivalued),
          description: String(attrDef?.description ?? '').trim(),
        })),
        sourceFile: rel,
      });
    }

    const rawEnums = (doc.enums ?? {}) as Record<string, Record<string, unknown>>;
    for (const [name, def] of Object.entries(rawEnums)) {
      const subsets = Array.isArray(def.in_subset) ? def.in_subset : [];
      const layer = typeof subsets[0] === 'string' ? subsets[0] : path.basename(file, '.yaml');
      const pvs = (def.permissible_values ?? {}) as Record<string, Record<string, unknown>>;
      enums.push({
        name,
        layer,
        description: String(def.description ?? '').trim(),
        values: Object.entries(pvs).map(([pvName, pvDef]) => ({
          name: pvName,
          description: String(pvDef?.description ?? '').trim(),
        })),
        sourceFile: rel,
      });
    }
  }

  return { classes, enums };
}

function renderDocsHtml(classes: ParsedSchemaClass[], enums: ParsedSchemaEnum[]): string {
  const classNames = new Set(classes.map((c) => c.name));
  const enumNames = new Set(enums.map((e) => e.name));

  const formatRange = (range: string): string => {
    if (classNames.has(range) || enumNames.has(range)) {
      return `<a href="#${esc(range)}"><code>${esc(range)}</code></a>`;
    }
    return `<code>${esc(range)}</code>`;
  };

  const classRows = classes
    .map(
      (c) => `<tr id="${esc(c.name)}">
        <td><strong>${esc(c.name)}</strong>${c.isA ? `<div class="node-id">extends <a href="#${esc(c.isA)}">${esc(c.isA)}</a></div>` : ''}</td>
        <td><span class="layer-badge tone-${esc(c.layer)}">${esc(c.layer)}</span>${c.ufo ? `<div class="node-id" style="margin-top:4px">${esc(c.ufo)}</div>` : ''}</td>
        <td>${esc(c.description)}<div class="node-id" style="margin-top:4px">${esc(c.sourceFile)}</div></td>
        <td>${
          c.attributes.length === 0
            ? '<span class="node-id">Inherited slots</span>'
            : c.attributes
                .map(
                  (a) =>
                    `<div class="node-id"><code>${esc(a.name)}</code>: ${formatRange(a.range)}${a.multivalued ? '[]' : ''}${a.required ? ' (required)' : ''}</div>`,
                )
                .join('')
        }</td>
      </tr>`,
    )
    .join('');

  const enumRows = enums
    .map(
      (e) => `<tr id="${esc(e.name)}">
        <td><strong>${esc(e.name)}</strong></td>
        <td><span class="layer-badge tone-${esc(e.layer)}">${esc(e.layer)}</span></td>
        <td>${esc(e.description)}</td>
        <td>${e.values.map((v) => `<code style="margin-right:6px">${esc(v.name)}</code>`).join(' ')}</td>
      </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="WOD Wiki 8-Layer LinkML Schema Reference — classes, enums, slots, and constraints.">
  <title>WOD Wiki Ontology — Schema Reference</title>
  ${themeInlineScript()}
  <link rel="stylesheet" href="../styles.css">
</head>
<body>
  ${sharedTopbar('docs', '../', false)}
  <main class="doc-shell" id="main-content">
    <div class="doc-header">
      <h1>LinkML Schema Reference</h1>
      <p>Compiled directly from <code>ontology/schemas/*.yaml</code> (${classes.length} classes, ${enums.length} enumerations across 8 layers). Every cross-reference below is a live anchor.</p>
    </div>

    <div class="doc-section">
      <h2>Classes (${classes.length})</h2>
      <div class="doc-table-wrap">
        <table class="doc-table">
          <thead><tr><th>Class</th><th>Layer / UFO</th><th>Description</th><th>Slots</th></tr></thead>
          <tbody>${classRows}</tbody>
        </table>
      </div>
    </div>

    <div class="doc-section">
      <h2>Enumerations (${enums.length})</h2>
      <div class="doc-table-wrap">
        <table class="doc-table">
          <thead><tr><th>Enumeration</th><th>Layer</th><th>Description</th><th>Permissible Values</th></tr></thead>
          <tbody>${enumRows}</tbody>
        </table>
      </div>
    </div>
  </main>
  ${subpageThemeScript()}
</body>
</html>
`;
}

function buildMermaidForLayer(graph: GraphIndex, layer: GraphLayer | 'full'): string {
  const lines = ['flowchart LR'];
  const nodes =
    layer === 'full'
      ? GRAPH_LAYERS.map((l) => ({
          id: l,
          label: `${l.toUpperCase()} (${graph.stats.byLayer?.[l] ?? 0})`,
        }))
      : graph.nodes.filter((n) => n.level === layer).slice(0, 28);

  if (layer === 'full') {
    for (const n of nodes) {
      lines.push(`  ${n.id}["${n.label}"]`);
    }
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const counts = new Map<string, number>();
    for (const e of graph.edges) {
      const s = byId.get(e.source);
      const t = byId.get(e.target);
      if (!s || !t || s.level === t.level) continue;
      const k = `${s.level}|${t.level}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    for (const [k, c] of counts.entries()) {
      const [s, t] = k.split('|');
      lines.push(`  ${s} -->|${c}| ${t}`);
    }
    return lines.join('\n') + '\n';
  }

  const nodeIdSet = new Set(nodes.map((n) => n.id));
  const safe = (id: string) => id.replace(/[^A-Za-z0-9_]/g, '_');
  for (const n of nodes) {
    lines.push(`  ${safe(n.id)}["${n.label.replace(/"/g, "'")}"]`);
  }
  let edgeCount = 0;
  for (const e of graph.edges) {
    if (nodeIdSet.has(e.source) && nodeIdSet.has(e.target) && edgeCount < 45) {
      lines.push(`  ${safe(e.source)} -->|${e.predicate}| ${safe(e.target)}`);
      edgeCount += 1;
    }
  }
  return lines.join('\n') + '\n';
}

function buildNativeSvgForLayer(graph: GraphIndex, layer: GraphLayer | 'full'): string {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  if (layer === 'full') {
    const colW = 114;
    const gap = 14;
    const pad = 16;
    const w = pad * 2 + GRAPH_LAYERS.length * colW + (GRAPH_LAYERS.length - 1) * gap;
    const h = 190;
    const pos = new Map<string, { x: number; cx: number; idx: number }>();
    GRAPH_LAYERS.forEach((l, i) => {
      const x = pad + i * (colW + gap);
      pos.set(l, { x, cx: x + colW / 2, idx: i });
    });
    const counts = new Map<string, number>();
    for (const e of graph.edges) {
      const s = byId.get(e.source);
      const t = byId.get(e.target);
      if (!s || !t || s.level === t.level) continue;
      const k = `${s.level}|${t.level}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const paths: string[] = [];
    for (const [k, c] of counts.entries()) {
      const [s, t] = k.split('|');
      const p1 = pos.get(s!);
      const p2 = pos.get(t!);
      if (!p1 || !p2) continue;
      const span = Math.abs(p2.idx - p1.idx);
      const peakY = Math.max(12, 76 - span * 8);
      paths.push(
        `<path d="M ${p1.cx} 82 Q ${(p1.cx + p2.cx) / 2} ${peakY} ${p2.cx} 82" fill="none" stroke="var(--field-border)" stroke-width="${Math.min(3.2, 1 + Math.log10(c + 1)).toFixed(2)}" opacity="0.75"><title>${esc(`${s} -> ${t}: ${c} edges`)}</title></path>`,
      );
    }
    const boxes = GRAPH_LAYERS.map((l, i) => {
      const p = pos.get(l)!;
      const count = graph.stats.byLayer?.[l] ?? 0;
      return `<g>
        <rect x="${p.x}" y="82" width="${colW}" height="76" rx="10" fill="var(--background)" stroke="var(--layer-${l})" stroke-width="1.75"/>
        <text x="${p.cx}" y="106" text-anchor="middle" font-family="var(--font-mono)" font-size="12" font-weight="700" fill="var(--layer-${l})">L${i + 1}</text>
        <text x="${p.cx}" y="126" text-anchor="middle" font-family="var(--font-sans)" font-size="13" font-weight="700" fill="var(--foreground)">${esc(l)}</text>
        <text x="${p.cx}" y="146" text-anchor="middle" font-family="var(--font-mono)" font-size="12" fill="var(--muted-foreground)">${count} nodes</text>
      </g>`;
    });
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Full 8-layer ontology topology diagram">${paths.join('')}${boxes.join('')}</svg>`;
  }

  const layerNodes = graph.nodes.filter((n) => n.level === layer).slice(0, 24);
  const cols = 3;
  const cellW = 290;
  const cellH = 66;
  const gapX = 24;
  const gapY = 18;
  const pad = 16;
  const rows = Math.max(1, Math.ceil(layerNodes.length / cols));
  const w = pad * 2 + cols * cellW + (cols - 1) * gapX;
  const h = pad * 2 + rows * cellH + (rows - 1) * gapY;

  const rects = layerNodes.map((n, idx) => {
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    const x = pad + c * (cellW + gapX);
    const y = pad + r * (cellH + gapY);
    const label = n.label.length > 32 ? n.label.slice(0, 31) + '…' : n.label;
    const sub = n.id.length > 36 ? n.id.slice(0, 35) + '…' : n.id;
    return `<g>
      <rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="10" fill="var(--background)" stroke="var(--layer-${layer})" stroke-width="1.4"/>
      <text x="${x + 12}" y="${y + 24}" font-family="var(--font-sans)" font-size="13" font-weight="700" fill="var(--foreground)">${esc(label)}</text>
      <text x="${x + 12}" y="${y + 44}" font-family="var(--font-mono)" font-size="12" fill="var(--muted-foreground)">${esc(sub)}</text>
    </g>`;
  });

  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="${esc(layer)} layer entity diagram">${rects.join('')}</svg>`;
}

function renderDiagramsHtml(graph: GraphIndex): string {
  const keys: Array<GraphLayer | 'full'> = ['full', ...GRAPH_LAYERS];
  const diagramsDir = path.join(OUT_DIR, 'diagrams');
  ensureDir(diagramsDir);

  const panels = keys.map((key) => {
    const mmd = buildMermaidForLayer(graph, key);
    fs.writeFileSync(path.join(diagramsDir, `${key}.mmd`), mmd, 'utf8');
    const svg = buildNativeSvgForLayer(graph, key);
    const title = key === 'full' ? 'Full 8-Layer Spine' : `${key[0]!.toUpperCase()}${key.slice(1)} Layer`;
    return `<section class="doc-section" id="${esc(key)}">
      <div class="diagram-toolbar">
        <h2 style="margin:0">${esc(title)}</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <a class="btn" href="./${esc(key)}.mmd" download>Download .mmd</a>
        </div>
      </div>
      <div class="diagram-stage">${svg}</div>
    </section>`;
  });

  const navBtns = keys
    .map(
      (k) =>
        `<a class="tab-btn" href="#${esc(k)}">${k === 'full' ? 'Full 8-Layer Spine' : esc(k)}</a>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="WOD Wiki 8-Layer Ontology Diagrams — offline-safe native SVG architecture maps and clean Mermaid .mmd downloads.">
  <title>WOD Wiki Ontology — Diagrams</title>
  ${themeInlineScript()}
  <link rel="stylesheet" href="../styles.css">
</head>
<body>
  ${sharedTopbar('diagrams', '../', false)}
  <nav class="tabs-bar" aria-label="Diagram layers">
    <div class="tabs-inner">${navBtns}</div>
  </nav>
  <main class="doc-shell" id="main-content">
    <div class="doc-header">
      <h1>8-Layer Architecture &amp; Layer Diagrams</h1>
      <p>Rendered directly as accessible native SVG with zero broken Mermaid fences, plus downloadable fence-free <code>.mmd</code> sources for every layer including <code>#patterns</code> and <code>#delivery</code>.</p>
    </div>
    ${panels.join('\n')}
  </main>
  ${subpageThemeScript()}
</body>
</html>
`;
}

function renderArtifactsHtml(graph: GraphIndex): string {
  const artifactsDir = path.join(OUT_DIR, 'artifacts');
  ensureDir(artifactsDir);

  const schemaManifest = {
    schemaVersion: graph.schemaVersion,
    generatedAt: graph.generatedAt,
    layers: graph.layers,
    stats: graph.stats,
    sourceFiles: walkYaml(SCHEMA_DIR).map((f) => path.relative(REPO_ROOT, f).replace(/\\/g, '/')),
  };
  fs.writeFileSync(path.join(artifactsDir, 'ontology-manifest.json'), JSON.stringify(schemaManifest, null, 2), 'utf8');
  fs.writeFileSync(path.join(artifactsDir, 'graph-index.json'), JSON.stringify(graph, null, 2), 'utf8');

  const files: Array<{ name: string; href: string; mime: string; size: number; desc: string }> = [
    {
      name: 'graph-index.json',
      href: './graph-index.json',
      mime: 'application/json',
      size: fs.statSync(path.join(artifactsDir, 'graph-index.json')).size,
      desc: 'Canonical 8-layer compiled GraphIndex (0 dangling edges) consumed by `wod graph` and `wod_graph_query`.',
    },
    {
      name: 'ontology-manifest.json',
      href: './ontology-manifest.json',
      mime: 'application/json',
      size: fs.statSync(path.join(artifactsDir, 'ontology-manifest.json')).size,
      desc: 'Layer order, node/edge statistics, and LinkML schema source inventory.',
    },
  ];

  if (INCLUDE_LINKML_ARTIFACTS) {
    // Emit LinkML artifacts using static-host-safe extensions (.json, .txt) so
    // reverse proxies / WAFs that block .py or .ts never return HTTP 403.
    const rootManifest = path.join(SCHEMA_DIR, 'wod_ontology.yaml');
    const qaSchema = path.join(SCHEMA_DIR, 'qa.yaml');
    const linkmlOutputs: Array<{ file: string; mime: string; args: string[]; desc: string }> = [
      {
        file: 'wod_ontology.schema.json',
        mime: 'application/json',
        args: ['run', '--with', 'linkml', 'gen-json-schema', rootManifest],
        desc: 'Compiled JSON Schema (draft-2019-09) for the full 8-layer LinkML ontology.',
      },
      {
        file: 'wod_ontology.d.ts.txt',
        mime: 'text/plain',
        args: ['run', '--with', 'linkml', 'gen-typescript', rootManifest],
        desc: 'Generated TypeScript definitions (served as .txt for proxy-safe download).',
      },
      {
        file: 'qa_models.py.txt',
        mime: 'text/plain',
        args: ['run', '--with', 'linkml', 'gen-pydantic', qaSchema],
        desc: 'Generated Pydantic models for wod-wiki/qa (served as .txt for proxy-safe download).',
      },
    ];
    for (const item of linkmlOutputs) {
      const stdout = execFileSync('uv', item.args, { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
      const target = path.join(artifactsDir, item.file);
      fs.writeFileSync(target, stdout, 'utf8');
      files.push({
        name: item.file,
        href: `./${item.file}`,
        mime: item.mime,
        size: fs.statSync(target).size,
        desc: item.desc,
      });
    }
  }

  const rows = files
    .map(
      (f) => `<tr>
        <td><a href="${esc(f.href)}" download><code>${esc(f.name)}</code></a></td>
        <td><code>${esc(f.mime)}</code></td>
        <td style="font-family:var(--font-mono);font-variant-numeric:tabular-nums">${(f.size / 1024).toFixed(1)} KB</td>
        <td>${esc(f.desc)}</td>
      </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Downloadable WOD Wiki 8-Layer Ontology JSON artifacts and LinkML generation commands.">
  <title>WOD Wiki Ontology — Artifacts</title>
  ${themeInlineScript()}
  <link rel="stylesheet" href="../styles.css">
</head>
<body>
  ${sharedTopbar('artifacts', '../', false)}
  <main class="doc-shell" id="main-content">
    <div class="doc-header">
      <h1>Compiled Ontology Artifacts</h1>
      <p>Every downloadable artifact listed here is verified present at build time (zero 403/404 dead links). Typed JSON Schema, TypeScript, and Pydantic outputs are generated on demand via <code>bash ontology/validate.sh</code>.</p>
    </div>
    <div class="doc-table-wrap">
      <table class="doc-table">
        <thead><tr><th>Artifact</th><th>Media Type</th><th>Size</th><th>Description</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="doc-section">
      <h2>On-Demand LinkML Codegen Commands</h2>
      <pre class="meta-pre">uv run --with linkml gen-json-schema ontology/schemas/wod_ontology.yaml &gt; wod_ontology.schema.json
uv run --with linkml gen-typescript ontology/schemas/wod_ontology.yaml &gt; wod_ontology.d.ts
uv run --with linkml gen-pydantic ontology/schemas/qa.yaml &gt; qa_models.py</pre>
    </div>
  </main>
  ${subpageThemeScript()}
</body>
</html>
`;
}

function main(): void {
  const { index, warnings } = buildGraphIndexFromSources(REPO_ROOT);
  if (warnings.length > 0) {
    console.error(`[build-ontology-portal] Refusing to publish with ${warnings.length} graph warning(s):`);
    for (const w of warnings) console.error(`  - ${w}`);
    process.exit(1);
  }

  let sourceSha: string | undefined;
  try {
    sourceSha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }).trim();
  } catch {
    sourceSha = undefined;
  }
  if (sourceSha) index.sourceSha = sourceSha;

  ensureDir(OUT_DIR);
  ensureDir(path.join(OUT_DIR, 'docs'));
  ensureDir(path.join(OUT_DIR, 'diagrams'));
  ensureDir(path.join(OUT_DIR, 'artifacts'));

  const indexJson = JSON.stringify(index);
  fs.copyFileSync(path.join(VIEWER_SRC, 'styles.css'), path.join(OUT_DIR, 'styles.css'));
  fs.copyFileSync(path.join(VIEWER_SRC, 'app.js'), path.join(OUT_DIR, 'app.js'));
  // Emit both canonical graph-index.json and ontology-graph-index.json alias
  // required by wod-wiki/qa's ontology_router.py for PR & nightly diff routing.
  fs.writeFileSync(path.join(OUT_DIR, 'graph-index.json'), indexJson, 'utf8');
  fs.writeFileSync(path.join(OUT_DIR, 'ontology-graph-index.json'), indexJson, 'utf8');
  fs.writeFileSync(path.join(OUT_DIR, 'index.html'), renderExplorerHtml(), 'utf8');

  const { classes, enums } = parseLinkmlSchemas();
  fs.writeFileSync(path.join(OUT_DIR, 'docs', 'index.html'), renderDocsHtml(classes, enums), 'utf8');
  fs.writeFileSync(path.join(OUT_DIR, 'diagrams', 'index.html'), renderDiagramsHtml(index), 'utf8');
  const artifactsHtml = renderArtifactsHtml(index);
  fs.writeFileSync(path.join(OUT_DIR, 'artifacts', 'index.html'), artifactsHtml, 'utf8');

  // Post-build smoke check: every artifact href resolves on disk and zero .mmd files contain Markdown fences.
  for (const m of artifactsHtml.matchAll(/href="\.\/([^"]+)"/g)) {
    const file = path.join(OUT_DIR, 'artifacts', m[1]!);
    if (!fs.existsSync(file)) {
      throw new Error(`Broken artifact link in artifacts/index.html: ./${m[1]}`);
    }
  }
  for (const entry of fs.readdirSync(path.join(OUT_DIR, 'diagrams'))) {
    if (!entry.endsWith('.mmd')) continue;
    const raw = fs.readFileSync(path.join(OUT_DIR, 'diagrams', entry), 'utf8');
    if (raw.includes('```')) {
      throw new Error(`Unstripped Markdown code fence found in diagrams/${entry}`);
    }
  }

  console.log(
    `[build-ontology-portal] Built 8-layer portal -> ${path.relative(REPO_ROOT, OUT_DIR)} ` +
      `(${index.stats.totalNodes} nodes, ${index.stats.totalEdges} edges, ${classes.length} classes, ${enums.length} enums)`,
  );
}

main();
