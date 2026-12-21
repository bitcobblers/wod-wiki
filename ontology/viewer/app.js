/* WOD Wiki 8-Layer Ontology Explorer runtime (zero framework dependencies).
 * Implements META-first constellation, live PR Impact simulator, stable focus,
 * #g=v2 hash persistence, mobile bottom-sheet drawer, and Arctic Frost theme.
 */
(function () {
  'use strict';

  const LAYER_META = [
    {
      slug: 'patterns',
      rank: 'L1',
      title: 'Patterns',
      desc: 'UFO stereotypes & reusable ontology pattern mixins governing identity and projections.',
    },
    {
      slug: 'workflow',
      rank: 'L2',
      title: 'Workflow',
      desc: 'End-to-end human & co-driver agent capabilities wired to domain models, views, and journeys.',
    },
    {
      slug: 'domain',
      rank: 'L3',
      title: 'Domain',
      desc: 'Canonical WOD Wiki nouns: Notes, Schedules, Sessions, Metrics, WQL, Principals & AccessGrants.',
    },
    {
      slug: 'view',
      rank: 'L4',
      title: 'View',
      desc: 'All 44 first-class VIEW_REGISTRY screens binding routes, screen modules, TEST_IDS, and WebMCP tools.',
    },
    {
      slug: 'qa',
      rank: 'L5',
      title: 'QA & Verification',
      shortTitle: 'QA',
      desc: '7-seam testing pyramid (T0–T3), 26 E2E journeys, and ADR-0014 canonical scenarios.',
    },
    {
      slug: 'architecture',
      rank: 'L6',
      title: 'Architecture',
      shortTitle: 'Arch',
      desc: '8 workspace packages, 3 apps, 7 HostSurfaces, 4 StorageAdapters, and ADRs 0001–0016.',
    },
    {
      slug: 'code',
      rank: 'L7',
      title: 'Code (Derived)',
      shortTitle: 'Code',
      desc: 'Build-derived package subpath boundaries, screen modules, TEST_IDS prefixes, and agent tools.',
    },
    {
      slug: 'delivery',
      rank: 'L8',
      title: 'Delivery & Gates',
      shortTitle: 'Delivery',
      desc: 'CI workflows & jobs, contract QualityGates, artifacts, DeploymentTargets, AgentSkills & DB migrations.',
    },
  ];

  const PAGE_SIZE = 24;

  const state = {
    graph: null,
    byId: new Map(),
    out: new Map(),
    inc: new Map(),
    tab: 'meta',
    query: '',
    selectedId: null,
    kindFilter: null,
    visibleLimits: {},
    impactQuery: '',
    impactResult: null,
    annotations: [],
    lastDeletedAnn: null,
    lastTriggerEl: null,
  };

  // --- Theme toggle (<html class="dark"> per DESIGN.md Root-Host Dark Mode Rule)
  function initTheme() {
    const saved = localStorage.getItem('wod-ontology-theme');
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = saved ? saved === 'dark' : prefersDark;
    document.documentElement.classList.toggle('dark', isDark);
    updateThemeButton();
  }

  function updateThemeButton() {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    const isDark = document.documentElement.classList.contains('dark');
    btn.setAttribute('aria-pressed', String(isDark));
    btn.setAttribute('aria-label', isDark ? 'Switch to Mineral light theme' : 'Switch to Arctic Frost dark theme');
    btn.title = isDark ? 'Switch to Mineral light' : 'Switch to Arctic Frost dark';
    btn.innerHTML = isDark
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
  }

  function toggleTheme() {
    document.documentElement.classList.add('theme-switching');
    const nextDark = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', nextDark);
    localStorage.setItem('wod-ontology-theme', nextDark ? 'dark' : 'light');
    updateThemeButton();
    void document.documentElement.offsetHeight;
    document.documentElement.classList.remove('theme-switching');
  }

  // --- Utilities
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function announce(msg) {
    const live = document.getElementById('live-announcer');
    if (live) {
      live.textContent = '';
      window.setTimeout(() => {
        live.textContent = msg;
      }, 20);
    }
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('visible');
    announce(msg);
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.classList.remove('visible'), 2600);
  }

  // --- #g=v2 Hash Persistence (selection, tab, impact query, annotations)
  function readHashState() {
    const raw = window.location.hash.replace(/^#/, '');
    if (!raw || !raw.includes('g=v2')) return;
    const params = new URLSearchParams(raw);
    const tab = params.get('tab');
    if (tab && (tab === 'meta' || tab === 'all' || LAYER_META.some((l) => l.slug === tab))) {
      state.tab = tab;
    }
    const node = params.get('node');
    if (node) state.selectedId = node;
    const q = params.get('q');
    if (q) state.query = q;
    const impact = params.get('impact');
    if (impact) state.impactQuery = impact;
    const annRaw = params.get('ann');
    if (annRaw) {
      try {
        const parsed = JSON.parse(decodeURIComponent(annRaw));
        if (Array.isArray(parsed)) state.annotations = parsed;
      } catch {
        /* ignore malformed hash annotations */
      }
    }
  }

  function writeHashState() {
    const params = new URLSearchParams();
    params.set('g', 'v2');
    if (state.tab && state.tab !== 'meta') params.set('tab', state.tab);
    if (state.selectedId) params.set('node', state.selectedId);
    if (state.query.trim()) params.set('q', state.query.trim());
    if (state.impactQuery.trim()) params.set('impact', state.impactQuery.trim());
    if (state.annotations.length > 0) {
      params.set('ann', encodeURIComponent(JSON.stringify(state.annotations)));
    }
    const nextHash = '#' + params.toString();
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
  }

  // --- Graph Indexing & Client-Side Impact Traversal
  function indexGraph(graph) {
    state.graph = graph;
    state.byId.clear();
    state.out.clear();
    state.inc.clear();
    for (const n of graph.nodes) {
      state.byId.set(n.id, n);
    }
    for (const e of graph.edges) {
      if (!state.out.has(e.source)) state.out.set(e.source, []);
      state.out.get(e.source).push(e);
      if (!state.inc.has(e.target)) state.inc.set(e.target, []);
      state.inc.get(e.target).push(e);
    }
  }

  function degreeOf(id) {
    return (state.out.get(id)?.length ?? 0) + (state.inc.get(id)?.length ?? 0);
  }

  function neighborhoodIds(id) {
    const set = new Set([id]);
    for (const e of state.out.get(id) ?? []) set.add(e.target);
    for (const e of state.inc.get(id) ?? []) set.add(e.source);
    return set;
  }

  function computeClientImpact(rawQuery) {
    const t = rawQuery.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!t || !state.graph) return null;
    const seeds = new Map();
    if (state.byId.has(t)) seeds.set(t, state.byId.get(t));
    if (state.byId.has('code:mod:' + t)) seeds.set('code:mod:' + t, state.byId.get('code:mod:' + t));

    for (const n of state.graph.nodes) {
      const m = n.meta || {};
      if (n.kind === 'view' && (m.routePattern === t || n.id === 'view:' + t || m.routeKey === t)) {
        seeds.set(n.id, n);
      } else if (n.kind === 'package' && typeof m.path === 'string' && (t === m.path || t.startsWith(m.path + '/'))) {
        seeds.set(n.id, n);
      } else if (m.path === t || m.specMd === t || m.playwrightSpec === t || m.journeyId === t) {
        seeds.set(n.id, n);
      } else if (n.label.toLowerCase() === t.toLowerCase()) {
        seeds.set(n.id, n);
      }
    }

    const visited = new Set(seeds.keys());
    let frontier = Array.from(seeds.keys());
    const maxHops = 4;
    for (let depth = 1; depth <= maxHops; depth++) {
      const next = [];
      for (const cur of frontier) {
        const edges = [...(state.out.get(cur) ?? []), ...(state.inc.get(cur) ?? [])];
        for (const e of edges) {
          const nbId = e.source === cur ? e.target : e.source;
          const nb = state.byId.get(nbId);
          if (!nb || nb.level === 'patterns') continue;
          if (!visited.has(nbId) && visited.size < 450) {
            visited.add(nbId);
            next.push(nbId);
          }
        }
      }
      frontier = next;
      if (frontier.length === 0) break;
    }

    const nodes = Array.from(visited).map((id) => state.byId.get(id)).filter(Boolean);
    return {
      query: t,
      seeds: Array.from(seeds.values()),
      views: nodes.filter((n) => n.kind === 'view'),
      workflows: nodes.filter((n) => n.kind === 'workflow'),
      journeys: nodes.filter((n) => n.kind === 'tier3-journey'),
      gates: nodes.filter((n) => n.kind === 'quality-gate'),
      skills: nodes.filter((n) => n.kind === 'agent-skill'),
      targets: nodes.filter((n) => n.kind === 'deploy-target'),
    };
  }

  // --- Rendering
  function updateHeaderControls() {
    const copyBtn = document.getElementById('copy-brief-btn');
    if (copyBtn) {
      const count = state.annotations.length;
      copyBtn.disabled = count === 0;
      copyBtn.className = count > 0 ? 'btn btn-primary' : 'btn';
      copyBtn.innerHTML =
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>' +
        '<span>Copy Change Brief</span>' +
        (count > 0 ? '<span class="count-pill">' + count + '</span>' : '');
    }

    const resetBtn = document.getElementById('reset-btn');
    if (resetBtn) {
      const hasState = Boolean(state.selectedId || state.query.trim() || state.kindFilter || state.impactResult || state.tab !== 'meta');
      resetBtn.disabled = !hasState;
    }
  }

  function renderTabs() {
    const nav = document.getElementById('layer-tabs');
    if (!nav || !state.graph) return;
    const byLayer = state.graph.stats.byLayer || {};

    const items = [
      { slug: 'meta', label: 'Overview', count: LAYER_META.length, dot: null },
      { slug: 'all', label: 'All Layers', count: state.graph.nodes.length, dot: null },
      ...LAYER_META.map((l) => ({
        slug: l.slug,
        label: l.rank + ' ' + (l.shortTitle || l.title),
        count: byLayer[l.slug] ?? 0,
        dot: l.slug,
      })),
    ];

    nav.innerHTML = items
      .map((item) => {
        const selected = state.tab === item.slug;
        return (
          '<button type="button" class="tab-btn" role="tab" aria-selected="' +
          String(selected) +
          '" data-tab="' +
          esc(item.slug) +
          '">' +
          (item.dot ? '<span class="tab-dot dot-' + esc(item.dot) + '" aria-hidden="true"></span>' : '') +
          '<span>' +
          esc(item.label) +
          '</span><span class="tab-count">' +
          item.count +
          '</span></button>'
        );
      })
      .join('');
  }

  function renderActiveStrip() {
    const strip = document.getElementById('active-strip');
    if (!strip) return;
    const chips = [];
    if (state.selectedId && state.byId.has(state.selectedId)) {
      const node = state.byId.get(state.selectedId);
      const nbCount = neighborhoodIds(state.selectedId).size;
      chips.push(
        '<span class="filter-chip">Neighborhood: ' +
          esc(node.label) +
          ' (' +
          nbCount +
          ' nodes)' +
          '<button type="button" data-action="clear-selection" aria-label="Clear selected node ' +
          esc(node.label) +
          '">&times;</button></span>',
      );
    }
    if (state.query.trim()) {
      chips.push(
        '<span class="filter-chip">Search: "' +
          esc(state.query.trim()) +
          '"<button type="button" data-action="clear-search" aria-label="Clear search query">&times;</button></span>',
      );
    }
    if (state.kindFilter) {
      chips.push(
        '<span class="filter-chip">Kind: ' +
          esc(state.kindFilter) +
          '<button type="button" data-action="clear-kind" aria-label="Clear kind filter">&times;</button></span>',
      );
    }
    strip.innerHTML = chips.join('');
  }

  function buildSpineSvg() {
    const byLayer = state.graph.stats.byLayer || {};
    const crossCounts = new Map();
    for (const e of state.graph.edges) {
      const s = state.byId.get(e.source);
      const t = state.byId.get(e.target);
      if (!s || !t || s.level === t.level) continue;
      const key = s.level + '->' + t.level;
      crossCounts.set(key, (crossCounts.get(key) ?? 0) + 1);
    }

    const colW = 112;
    const gap = 14;
    const padX = 16;
    const totalW = padX * 2 + LAYER_META.length * colW + (LAYER_META.length - 1) * gap;
    const boxY = 58;
    const boxH = 68;
    const svgH = 156;

    const pos = new Map();
    LAYER_META.forEach((l, i) => {
      const x = padX + i * (colW + gap);
      pos.set(l.slug, { x, cx: x + colW / 2, idx: i });
    });

    const arcs = [];
    for (const [key, count] of crossCounts.entries()) {
      const [src, tgt] = key.split('->');
      const p1 = pos.get(src);
      const p2 = pos.get(tgt);
      if (!p1 || !p2) continue;
      const span = Math.abs(p2.idx - p1.idx);
      const peakY = Math.max(8, boxY - 12 - span * 6);
      const midX = (p1.cx + p2.cx) / 2;
      const strokeW = Math.min(3.5, 1 + Math.log10(count + 1));
      arcs.push(
        '<path d="M ' +
          p1.cx +
          ' ' +
          boxY +
          ' Q ' +
          midX +
          ' ' +
          peakY +
          ' ' +
          p2.cx +
          ' ' +
          boxY +
          '" fill="none" stroke="var(--border)" stroke-width="' +
          strokeW.toFixed(2) +
          '" opacity="0.85"><title>' +
          esc(src + ' -> ' + tgt + ': ' + count + ' edges') +
          '</title></path>',
      );
    }

    const boxes = LAYER_META.map((l) => {
      const p = pos.get(l.slug);
      const count = byLayer[l.slug] ?? 0;
      return (
        '<g class="spine-node" data-open-layer="' +
        esc(l.slug) +
        '" role="button" tabindex="0" aria-label="Open ' +
        esc(l.rank + ' ' + l.title + ' (' + count + ' nodes)') +
        '" style="cursor:pointer">' +
        '<rect x="' +
        p.x +
        '" y="' +
        boxY +
        '" width="' +
        colW +
        '" height="' +
        boxH +
        '" rx="10" fill="var(--background)" stroke="var(--layer-' +
        esc(l.slug) +
        ')" stroke-width="1.5"/>' +
        '<text x="' +
        p.cx +
        '" y="' +
        (boxY + 22) +
        '" text-anchor="middle" font-family="var(--font-mono)" font-size="12" font-weight="700" fill="var(--layer-' +
        esc(l.slug) +
        ')">' +
        esc(l.rank) +
        '</text>' +
        '<text x="' +
        p.cx +
        '" y="' +
        (boxY + 41) +
        '" text-anchor="middle" font-family="var(--font-sans)" font-size="12.5" font-weight="700" fill="var(--foreground)">' +
        esc(l.title.split(' ')[0]) +
        '</text>' +
        '<text x="' +
        p.cx +
        '" y="' +
        (boxY + 58) +
        '" text-anchor="middle" font-family="var(--font-mono)" font-size="12" fill="var(--muted-foreground)">' +
        count +
        ' nodes</text></g>'
      );
    });

    return (
      '<svg class="spine-svg" viewBox="0 0 ' +
      totalW +
      ' ' +
      svgH +
      '" role="img" aria-label="8-Layer WOD Wiki Ontology Spine from L1 Patterns to L8 Delivery">' +
      arcs.join('') +
      boxes.join('') +
      '</svg>'
    );
  }

  function renderImpactBucket(title, items) {
    if (items.length === 0) {
      return (
        '<div class="impact-bucket"><h4><span>' +
        esc(title) +
        '</span><span class="count-pill">0</span></h4>' +
        '<p class="node-summary">No nodes reached within 4 hops.</p></div>'
      );
    }
    return (
      '<div class="impact-bucket"><h4><span>' +
      esc(title) +
      '</span><span class="count-pill">' +
      items.length +
      '</span></h4><ul class="impact-link-list">' +
      items
        .slice(0, 8)
        .map(
          (n) =>
            '<li><button type="button" class="impact-link-btn" data-select-node="' +
            esc(n.id) +
            '">' +
            esc(n.label) +
            '</button></li>',
        )
        .join('') +
      (items.length > 8
        ? '<li class="node-id" style="padding:4px 8px">+' + (items.length - 8) + ' more</li>'
        : '') +
      '</ul></div>'
    );
  }

  function renderMetaConstellation(container) {
    const byLayer = state.graph.stats.byLayer || {};
    const inCount = {};
    const outCount = {};
    for (const e of state.graph.edges) {
      const s = state.byId.get(e.source);
      const t = state.byId.get(e.target);
      if (!s || !t || s.level === t.level) continue;
      outCount[s.level] = (outCount[s.level] ?? 0) + 1;
      inCount[t.level] = (inCount[t.level] ?? 0) + 1;
    }

    const impactHtml = state.impactResult
      ? state.impactResult.seeds.length === 0
        ? '<div class="empty-state" style="margin-top:12px"><h3>No matching seed for "' +
          esc(state.impactResult.query) +
          '"</h3><p>Try a route like <code>/day/:date</code>, a file path like <code>packages/storage/src/sql/storage.ts</code>, or a node ID like <code>domain:Note</code>.</p></div>'
        : '<div class="impact-results">' +
          renderImpactBucket('Views', state.impactResult.views) +
          renderImpactBucket('E2E Journeys', state.impactResult.journeys) +
          renderImpactBucket('Quality Gates', state.impactResult.gates) +
          renderImpactBucket('Agent Skills', state.impactResult.skills) +
          renderImpactBucket('Deploy Targets', state.impactResult.targets) +
          '</div>'
      : '';

    const rowsHtml = LAYER_META.map((l) => {
      const nodes = byLayer[l.slug] ?? 0;
      const inc = inCount[l.slug] ?? 0;
      const out = outCount[l.slug] ?? 0;
      return (
        '<button type="button" class="layer-row" data-open-layer="' +
        esc(l.slug) +
        '">' +
        '<span class="layer-rank tone-' +
        esc(l.slug) +
        '">' +
        esc(l.rank) +
        '</span>' +
        '<span class="layer-name">' +
        esc(l.title) +
        '</span>' +
        '<span class="layer-desc">' +
        esc(l.desc) +
        '</span>' +
        '<span class="layer-metrics">' +
        nodes +
        ' nodes</span>' +
        '<span class="layer-bridges-stat">&larr; ' +
        inc +
        ' &middot; ' +
        out +
        ' &rarr;</span>' +
        '</button>'
      );
    }).join('');

    container.innerHTML =
      '<div class="constellation-intro"><div>' +
      '<h2>8-Layer Semantic Spine &amp; Delivery Control Plane</h2>' +
      '<p>Trace how WOD Wiki workflows, domain models, views, QA seams, packages, and Layer 8 CI/delivery gates connect. Select any layer below or run a PR blast-radius check.</p>' +
      '</div></div>' +
      '<section class="impact-panel" aria-label="PR Impact Simulator">' +
      '<div class="impact-header"><h3>PR Blast-Radius &amp; Gate Simulator</h3>' +
      (state.impactResult
        ? '<button type="button" class="btn btn-quiet" data-action="clear-impact">Clear impact</button>'
        : '') +
      '</div>' +
      '<form class="impact-form" id="impact-form">' +
      '<label for="impact-input" class="sr-only">Route, file path, or node ID for impact analysis</label>' +
      '<input id="impact-input" class="impact-input" type="text" value="' +
      esc(state.impactQuery) +
      '" placeholder="Enter route (/day/:date), file (packages/storage/src/sql/storage.ts), or node ID...">' +
      '<button type="submit" class="btn btn-primary">Trace Impact</button>' +
      '</form>' +
      '<div class="preset-row"><span class="preset-label">Try:</span>' +
      '<button type="button" class="preset-chip" data-impact-preset="/day/:date">/day/:date</button>' +
      '<button type="button" class="preset-chip" data-impact-preset="packages/storage/src/sql/storage.ts">packages/storage/src/sql/storage.ts</button>' +
      '<button type="button" class="preset-chip" data-impact-preset="domain:AccessGrant">domain:AccessGrant</button>' +
      '<button type="button" class="preset-chip" data-impact-preset="view:run">view:run</button>' +
      '</div>' +
      impactHtml +
      '</section>' +
      '<section class="spine-card" aria-label="Visual 8-Layer Architecture Map">' +
      buildSpineSvg() +
      '</section>' +
      '<section class="layer-list" aria-label="Ontology Layers">' +
      rowsHtml +
      '</section>';
  }

  function matchesSearch(node, q) {
    if (!q) return true;
    const m = node.meta ? Object.values(node.meta).flat().join(' ') : '';
    return (node.id + ' ' + node.label + ' ' + (node.summary || '') + ' ' + node.kind + ' ' + m)
      .toLowerCase()
      .includes(q);
  }

  function renderLanes(container) {
    const q = state.query.trim().toLowerCase();
    const nbSet = state.selectedId && state.byId.has(state.selectedId) ? neighborhoodIds(state.selectedId) : null;
    const layersToRender = state.tab === 'all' ? LAYER_META : LAYER_META.filter((l) => l.slug === state.tab);

    let totalRendered = 0;
    const sections = [];

    for (const layer of layersToRender) {
      let nodes = state.graph.nodes.filter((n) => n.level === layer.slug);
      if (nbSet) nodes = nodes.filter((n) => nbSet.has(n.id));
      if (q) nodes = nodes.filter((n) => matchesSearch(n, q));

      const availableKinds = Array.from(new Set(nodes.map((n) => n.kind))).sort();
      if (state.kindFilter && state.tab !== 'all') {
        nodes = nodes.filter((n) => n.kind === state.kindFilter);
      }

      if (nodes.length === 0) continue;
      totalRendered += nodes.length;

      const limit = state.visibleLimits[layer.slug] ?? (state.tab === 'all' ? 12 : PAGE_SIZE);
      const visibleNodes = nodes.slice(0, limit);
      const remaining = nodes.length - visibleNodes.length;

      const kindFilterHtml =
        state.tab !== 'all' && availableKinds.length > 1
          ? '<div class="kind-pills">' +
            '<button type="button" class="kind-filter-btn" data-kind="" aria-pressed="' +
            String(!state.kindFilter) +
            '">All (' +
            state.graph.nodes.filter((n) => n.level === layer.slug && (!nbSet || nbSet.has(n.id)) && matchesSearch(n, q)).length +
            ')</button>' +
            availableKinds
              .map(
                (k) =>
                  '<button type="button" class="kind-filter-btn" data-kind="' +
                  esc(k) +
                  '" aria-pressed="' +
                  String(state.kindFilter === k) +
                  '">' +
                  esc(k) +
                  '</button>',
              )
              .join('') +
            '</div>'
          : '';

      const cardsHtml = visibleNodes
        .map((n) => {
          const isSelected = state.selectedId === n.id;
          const ufo = n.meta && typeof n.meta.ufo_stereotype === 'string' ? n.meta.ufo_stereotype : null;
          const deg = degreeOf(n.id);
          return (
            '<button type="button" class="node-card" data-select-node="' +
            esc(n.id) +
            '" aria-pressed="' +
            String(isSelected) +
            '">' +
            '<div class="node-meta-row">' +
            '<span class="layer-badge tone-' +
            esc(n.level) +
            '">' +
            esc(layer.rank + ' · ' + n.kind) +
            '</span>' +
            (ufo ? '<span class="stereo-pill">' + esc(ufo) + '</span>' : '') +
            '</div>' +
            '<span class="node-label">' +
            esc(n.label) +
            '</span>' +
            '<span class="node-id">' +
            esc(n.id) +
            '</span>' +
            (n.summary ? '<p class="node-summary">' + esc(n.summary) + '</p>' : '') +
            '<div class="node-footer"><span>' +
            deg +
            (deg === 1 ? ' edge' : ' edges') +
            '</span><span>' +
            (isSelected ? 'Selected' : 'Inspect') +
            '</span></div>' +
            '</button>'
          );
        })
        .join('');

      sections.push(
        '<section class="lane" aria-labelledby="lane-h-' +
          esc(layer.slug) +
          '">' +
          '<div class="lane-header">' +
          '<div class="lane-title-wrap">' +
          '<h2 class="lane-title" id="lane-h-' +
          esc(layer.slug) +
          '">' +
          esc(layer.rank + ' ' + layer.title) +
          '</h2>' +
          '<span class="count-pill">' +
          nodes.length +
          '</span>' +
          '</div>' +
          kindFilterHtml +
          '</div>' +
          '<div class="node-grid">' +
          cardsHtml +
          '</div>' +
          (remaining > 0
            ? '<div class="show-more-wrap"><button type="button" class="btn" data-show-more="' +
              esc(layer.slug) +
              '">Show ' +
              Math.min(PAGE_SIZE, remaining) +
              ' more (' +
              remaining +
              ' remaining)</button></div>'
            : '') +
          '</section>',
      );
    }

    if (totalRendered === 0) {
      container.innerHTML =
        '<div class="empty-state">' +
        '<h3>No matching ontology nodes</h3>' +
        '<p>No nodes matched your current search or filter criteria.</p>' +
        '<button type="button" class="btn btn-primary" data-action="reset-all">Reset filters</button>' +
        '</div>';
      return;
    }

    container.innerHTML = sections.join('');
  }

  function renderInspector() {
    const aside = document.getElementById('inspector');
    const backdrop = document.getElementById('drawer-backdrop');
    if (!aside) return;

    const isMobile = window.matchMedia('(max-width: 900px)').matches;
    const node = state.selectedId ? state.byId.get(state.selectedId) : null;

    if (!node) {
      aside.classList.remove('drawer-open');
      aside.removeAttribute('role');
      aside.removeAttribute('aria-modal');
      if (backdrop) backdrop.classList.remove('visible');
      aside.innerHTML =
        '<div class="inspector-empty">' +
        '<h3 style="margin:0 0 8px;color:var(--foreground)">Node Inspector</h3>' +
        '<p style="margin:0">Select any node across the 8 layers to trace its cross-layer neighborhood, inspect metadata, or record a change proposal.</p>' +
        '<ul>' +
        '<li>Press <code>/</code> to focus search</li>' +
        '<li>Press <code>Esc</code> to clear selection</li>' +
        '<li>Click any connected edge to walk the graph</li>' +
        '</ul>' +
        '</div>';
      return;
    }

    if (isMobile) {
      aside.classList.add('drawer-open');
      aside.setAttribute('role', 'dialog');
      aside.setAttribute('aria-modal', 'true');
      aside.setAttribute('aria-label', 'Inspector for ' + node.label);
      if (backdrop) backdrop.classList.add('visible');
    } else {
      aside.classList.remove('drawer-open');
      aside.removeAttribute('role');
      aside.removeAttribute('aria-modal');
      if (backdrop) backdrop.classList.remove('visible');
    }

    const outEdges = state.out.get(node.id) ?? [];
    const incEdges = state.inc.get(node.id) ?? [];
    const totalEdges = outEdges.length + incEdges.length;

    const edgeItems = [
      ...outEdges.map((e) => ({ dir: '&rarr;', pred: e.predicate, targetId: e.target })),
      ...incEdges.map((e) => ({ dir: '&larr;', pred: e.predicate, targetId: e.source })),
    ];

    const docAnchor = node.label.replace(/[^A-Za-z0-9_-]/g, '');
    const nodeAnnotations = state.annotations.filter((a) => a.nodeId === node.id);

    aside.innerHTML =
      '<div class="inspector-head">' +
      '<div>' +
      '<span class="layer-badge tone-' +
      esc(node.level) +
      '">' +
      esc(node.level + ' · ' + node.kind) +
      '</span>' +
      '<h3 style="margin-top:8px">' +
      esc(node.label) +
      '</h3>' +
      '<div class="node-id">' +
      esc(node.id) +
      '</div>' +
      '</div>' +
      '<button type="button" class="btn btn-icon btn-quiet" data-action="clear-selection" aria-label="Close inspector and clear selection">' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>' +
      '</button>' +
      '</div>' +
      (node.summary ? '<p style="margin:6px 0 0;font-size:0.875rem;color:var(--muted-foreground)">' + esc(node.summary) + '</p>' : '') +
      '<div class="inspector-links">' +
      '<a class="btn" href="./docs/index.html#' +
      esc(docAnchor) +
      '">Schema Docs</a>' +
      '<a class="btn" href="./diagrams/index.html#' +
      esc(node.level) +
      '">Layer Diagram</a>' +
      '</div>' +
      '<h4>Connected Edges (' +
      totalEdges +
      ')</h4>' +
      (totalEdges === 0
        ? '<p class="node-summary">No connected edges.</p>'
        : '<div class="edge-list">' +
          edgeItems
            .map((item) => {
              const target = state.byId.get(item.targetId);
              return (
                '<button type="button" class="edge-btn" data-select-node="' +
                esc(item.targetId) +
                '">' +
                '<span class="edge-pred">' +
                item.dir +
                ' ' +
                esc(item.pred) +
                '</span>' +
                '<span>' +
                esc(target ? target.label : item.targetId) +
                '</span></button>'
              );
            })
            .join('') +
          '</div>') +
      (node.meta
        ? '<h4>Metadata</h4><pre class="meta-pre">' + esc(JSON.stringify(node.meta, null, 2)) + '</pre>'
        : '') +
      '<div class="annotator">' +
      '<h4 style="margin-top:0">Change Proposal (#g=v2)</h4>' +
      '<label for="ann-input" class="sr-only">Proposal note for ' +
      esc(node.label) +
      '</label>' +
      '<input id="ann-input" class="annotator-input" type="text" placeholder="Describe proposed change for this node...">' +
      '<div class="ann-actions">' +
      '<button type="button" class="btn" data-ann-kind="modify">Propose Edit</button>' +
      '<button type="button" class="btn" data-ann-kind="connect">Add Edge</button>' +
      '<button type="button" class="btn btn-danger" data-ann-kind="delete">Draft Delete</button>' +
      (state.lastDeletedAnn
        ? '<button type="button" class="btn btn-quiet" data-action="undo-ann">Undo</button>'
        : '') +
      '</div>' +
      (nodeAnnotations.length > 0
        ? '<div class="ann-list">' +
          nodeAnnotations
            .map(
              (a) =>
                '<div class="ann-item"><div><span class="ann-tag">' +
                esc(a.kind.toUpperCase()) +
                '</span> ' +
                esc(a.note) +
                '</div><button type="button" class="btn btn-quiet btn-icon" data-remove-ann="' +
                esc(a.id) +
                '" aria-label="Remove proposal note">&times;</button></div>',
            )
            .join('') +
          '</div>'
        : '') +
      '</div>';
  }

  function renderAll(options) {
    const opts = options || {};
    renderTabs();
    renderActiveStrip();
    updateHeaderControls();

    const main = document.getElementById('workspace-main');
    const layout = document.getElementById('layout-root');
    if (main && state.graph) {
      if (state.tab === 'meta' && !state.query.trim() && !state.selectedId) {
        if (layout) layout.classList.add('no-inspector');
        renderMetaConstellation(main);
      } else {
        if (layout) layout.classList.remove('no-inspector');
        renderLanes(main);
      }
    }
    renderInspector();
    writeHashState();

    if (opts.restoreFocusNodeId) {
      const card = document.querySelector('[data-select-node="' + CSS.escape(opts.restoreFocusNodeId) + '"]');
      if (card && typeof card.focus === 'function') card.focus();
    }
  }

  // --- Actions
  function selectNode(nodeId, triggerEl) {
    if (state.selectedId === nodeId) {
      clearSelection();
      return;
    }
    state.lastTriggerEl = triggerEl || null;
    state.selectedId = nodeId;
    const node = state.byId.get(nodeId);
    if (node && state.tab === 'meta') {
      state.tab = node.level;
    }
    renderAll({ restoreFocusNodeId: window.matchMedia('(max-width: 900px)').matches ? null : nodeId });
    if (node) announce('Selected ' + node.label + ' with ' + degreeOf(node.id) + ' connected edges.');
  }

  function clearSelection() {
    const prevTrigger = state.lastTriggerEl;
    state.selectedId = null;
    state.lastTriggerEl = null;
    renderAll();
    announce('Selection cleared.');
    if (prevTrigger && document.contains(prevTrigger)) prevTrigger.focus();
  }

  function resetAll() {
    state.tab = 'meta';
    state.query = '';
    state.selectedId = null;
    state.kindFilter = null;
    state.impactQuery = '';
    state.impactResult = null;
    state.visibleLimits = {};
    const search = document.getElementById('search-input');
    if (search) search.value = '';
    renderAll();
    showToast('Filters and selection reset.');
  }

  function addAnnotation(kind) {
    if (!state.selectedId) return;
    const input = document.getElementById('ann-input');
    const note = input ? input.value.trim() : '';
    const text = note || (kind === 'delete' ? 'Propose deprecating/removing node' : 'Update node definition');
    state.annotations.push({
      id: 'ann-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      nodeId: state.selectedId,
      kind,
      note: text,
    });
    if (input) input.value = '';
    state.lastDeletedAnn = null;
    renderAll();
    showToast('Added ' + kind + ' proposal (' + state.annotations.length + ' total).');
  }

  function copyChangeBrief() {
    if (state.annotations.length === 0) {
      showToast('Add a node proposal in the inspector first.');
      return;
    }
    const lines = [
      '# WOD Wiki Ontology Change Brief (#g=v2)',
      'URL: ' + window.location.href,
      '',
      ...state.annotations.map((a, i) => i + 1 + '. [' + a.kind.toUpperCase() + '] `' + a.nodeId + '`: ' + a.note),
    ];
    const payload = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(payload)
        .then(() => showToast('Copied AI Change Brief (' + state.annotations.length + ' proposals).'))
        .catch(() => showToast('Brief ready (' + state.annotations.length + ' proposals).'));
    } else {
      showToast('Brief ready (' + state.annotations.length + ' proposals).');
    }
  }

  // --- Event Binding (delegated; #search-input never unmounts)
  function bindEvents() {
    const search = document.getElementById('search-input');
    if (search) {
      search.value = state.query;
      search.addEventListener('input', (e) => {
        state.query = e.target.value;
        if (state.query.trim() && state.tab === 'meta') {
          state.tab = 'all';
        }
        renderAll();
      });
    }

    const themeBtn = document.getElementById('theme-toggle');
    if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

    const resetBtn = document.getElementById('reset-btn');
    if (resetBtn) resetBtn.addEventListener('click', resetAll);

    const copyBtn = document.getElementById('copy-brief-btn');
    if (copyBtn) copyBtn.addEventListener('click', copyChangeBrief);

    const backdrop = document.getElementById('drawer-backdrop');
    if (backdrop) backdrop.addEventListener('click', clearSelection);

    document.addEventListener('click', (e) => {
      const target = e.target.closest('button, [data-open-layer]');
      if (!target) return;

      if (target.dataset.tab) {
        state.tab = target.dataset.tab;
        state.kindFilter = null;
        renderAll();
        return;
      }
      if (target.dataset.openLayer) {
        state.tab = target.dataset.openLayer;
        state.kindFilter = null;
        renderAll();
        return;
      }
      if (target.dataset.selectNode) {
        selectNode(target.dataset.selectNode, target);
        return;
      }
      if (target.dataset.kind !== undefined) {
        state.kindFilter = target.dataset.kind || null;
        renderAll();
        return;
      }
      if (target.dataset.showMore) {
        const slug = target.dataset.showMore;
        const cur = state.visibleLimits[slug] ?? (state.tab === 'all' ? 12 : PAGE_SIZE);
        state.visibleLimits[slug] = cur + PAGE_SIZE;
        renderAll();
        return;
      }
      if (target.dataset.impactPreset) {
        state.impactQuery = target.dataset.impactPreset;
        state.impactResult = computeClientImpact(state.impactQuery);
        renderAll();
        return;
      }
      if (target.dataset.annKind) {
        addAnnotation(target.dataset.annKind);
        return;
      }
      if (target.dataset.removeAnn) {
        const idx = state.annotations.findIndex((a) => a.id === target.dataset.removeAnn);
        if (idx !== -1) {
          state.lastDeletedAnn = state.annotations.splice(idx, 1)[0];
          renderAll();
          showToast('Proposal removed. Click Undo to restore.');
        }
        return;
      }
      const action = target.dataset.action;
      if (action === 'clear-selection') clearSelection();
      else if (action === 'clear-search') {
        state.query = '';
        if (search) search.value = '';
        renderAll();
      } else if (action === 'clear-kind') {
        state.kindFilter = null;
        renderAll();
      } else if (action === 'clear-impact') {
        state.impactQuery = '';
        state.impactResult = null;
        renderAll();
      } else if (action === 'reset-all') {
        resetAll();
      } else if (action === 'undo-ann' && state.lastDeletedAnn) {
        state.annotations.push(state.lastDeletedAnn);
        state.lastDeletedAnn = null;
        renderAll();
        showToast('Restored proposal.');
      }
    });

    document.addEventListener('submit', (e) => {
      if (e.target && e.target.id === 'impact-form') {
        e.preventDefault();
        const inp = document.getElementById('impact-input');
        state.impactQuery = inp ? inp.value.trim() : '';
        state.impactResult = computeClientImpact(state.impactQuery);
        renderAll();
      }
    });

    document.addEventListener('keydown', (e) => {
      const tag = document.activeElement ? document.activeElement.tagName : '';
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        if (search) search.focus();
      } else if (e.key === 'Escape') {
        if (state.selectedId) {
          clearSelection();
        } else if (state.query.trim()) {
          state.query = '';
          if (search) search.value = '';
          renderAll();
        }
      } else if (e.key === 'Enter' && document.activeElement && document.activeElement.dataset.openLayer) {
        state.tab = document.activeElement.dataset.openLayer;
        state.kindFilter = null;
        renderAll();
      }
    });

    window.addEventListener('resize', () => {
      if (state.selectedId) renderInspector();
    });
  }

  async function boot() {
    initTheme();
    readHashState();
    bindEvents();

    const statsEl = document.getElementById('brand-stats');
    try {
      const res = await fetch('./graph-index.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const graph = await res.json();
      indexGraph(graph);
      if (state.impactQuery) {
        state.impactResult = computeClientImpact(state.impactQuery);
      }
      if (statsEl) {
        statsEl.textContent =
          graph.stats.totalNodes +
          ' nodes · ' +
          graph.stats.totalEdges +
          ' edges · 8 layers · schema ' +
          graph.schemaVersion;
      }
      renderAll();
    } catch (err) {
      const main = document.getElementById('workspace-main');
      if (main) {
        main.innerHTML =
          '<div class="empty-state"><h3>Unable to load graph-index.json</h3><p>' +
          esc(err.message) +
          '</p></div>';
      }
    }
  }

  boot();
})();
