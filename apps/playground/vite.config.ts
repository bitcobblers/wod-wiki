import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { resolve } from 'path';
import fs from 'fs';
const CODEMIRROR_SINGLETON_DEPS = [
  '@codemirror/autocomplete',
  '@codemirror/commands',
  '@codemirror/lang-markdown',
  '@codemirror/language',
  '@codemirror/lint',
  '@codemirror/search',
  '@codemirror/state',
  '@codemirror/theme-one-dark',
  '@codemirror/view',
  '@lezer/common',
  '@lezer/highlight',
  '@lezer/lr',
  '@lezer/markdown',
];

const pkg = JSON.parse(fs.readFileSync(resolve(import.meta.dirname, './package.json'), 'utf-8'));

// Auto-detect Tailscale SSL certs for HTTPS (required for Chromecast)
const projectRoot = resolve(import.meta.dirname, '../..');
const certFiles = fs.readdirSync(projectRoot).filter(f => f.endsWith('.ts.net.crt'));
const keyFiles = fs.readdirSync(projectRoot).filter(f => f.endsWith('.ts.net.key'));
const https = !process.env.VITE_NO_HTTPS && certFiles.length > 0 && keyFiles.length > 0
    ? { cert: fs.readFileSync(resolve(projectRoot, certFiles[0])), key: fs.readFileSync(resolve(projectRoot, keyFiles[0])) }
    : undefined;

const hmrHost = certFiles.length > 0 ? certFiles[0].replace('.crt', '') : undefined;


// Dev plugin: intercept receiver URLs and serve the RPC version through Vite's
// transform pipeline so that @vitejs/plugin-react injects its JSX preamble.
const receiverRedirectPlugin: Plugin = {
    name: 'receiver-redirect',
    configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
            const isReceiverUrl =
                req.url === '/receiver-rpc.html' ||
                req.url === '/receiver-rpc' ||
                req.url === '/receiver.html' ||
                req.url === '/receiver';
            if (isReceiverUrl) {
                try {
                    const htmlPath = resolve(import.meta.dirname, 'receiver-rpc.html');
                    const rawHtml = fs.readFileSync(htmlPath, 'utf-8');
                    const html = await server.transformIndexHtml('/receiver-rpc.html', rawHtml, req.originalUrl ?? '');
                    res.setHeader('Content-Type', 'text/html');
                    res.statusCode = 200;
                    res.end(html);
                } catch (err) {
                    next(err);
                }
                return;
            }
            next();
        });
    },
};

// Dev plugin: serve the seed corpus straight from disk.
//
// Vite's public-dir handler caches its file listing at startup, so a corpus
// regenerated while the server runs (every `bun run build:app`, every
// `scripts/sync-seed.ts`) 404s until the server restarts — the app then sees
// the SPA shell where the manifest should be and the seed sync dies with a
// JSON parse error. Reading the file per request keeps dev honest.
const seedFilesPlugin: Plugin = {
    name: 'seed-files',
    configureServer(server) {
        const seedRoot = resolve(import.meta.dirname, 'public/seed');
        server.middlewares.use((req, res, next) => {
            const match = req.url?.match(/^\/seed\/([^?#]+)$/);
            if (!match) return next();
            const filePath = resolve(seedRoot, decodeURIComponent(match[1]));
            // Stay inside the seed directory — no path traversal.
            if (!filePath.startsWith(seedRoot + '/')) return next();
            if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return next();
            res.setHeader('Content-Type', filePath.endsWith('.json') ? 'application/json' : 'text/html; charset=utf-8');
            res.statusCode = 200;
            res.end(fs.readFileSync(filePath));
        });
    },
};

/**
 * Read the seed manifest versions stamped by scripts/sync-seed.ts (which runs
 * before vite in both dev and build): one entry per seed source —
 * `public/seed/<sourceId>/manifest.json`. A source with no manifest is
 * absent — the runtime then always consults that manifest instead of
 * trusting the skip-fetch fast path.
 */
function seedManifestVersions(): Record<string, number> {
    const seedDir = resolve(import.meta.dirname, 'public/seed');
    const versions: Record<string, number> = {};
    if (!fs.existsSync(seedDir)) return versions;
    for (const entry of fs.readdirSync(seedDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        try {
            const parsed = JSON.parse(fs.readFileSync(resolve(seedDir, entry.name, 'manifest.json'), 'utf-8')) as { version?: unknown };
            if (typeof parsed.version === 'number' && parsed.version > 0) versions[entry.name] = parsed.version;
        } catch {
            // Absent/unreadable manifest → source not fast-pathable.
        }
    }
    return versions;
}

function resolveGitSha(root: string): string {
    const envSha = (process.env.VITE_GIT_SHA || process.env.GITHUB_SHA || '').trim();
    if (envSha) return envSha.slice(0, 12);
    try {
        return execSync('git rev-parse --short HEAD', { cwd: root, encoding: 'utf-8' }).trim() || 'dev';
    } catch {
        return 'dev';
    }
}

const appVersion = process.env.VITE_APP_VERSION || pkg.version;
const appGitSha = resolveGitSha(projectRoot);
const appBuiltAt = new Date().toISOString();

const versionManifestPlugin: Plugin = {
    name: 'version-manifest',
    generateBundle() {
        this.emitFile({
            type: 'asset',
            fileName: 'version.json',
            source: `${JSON.stringify({ version: appVersion, gitSha: appGitSha, builtAt: appBuiltAt }, null, 2)}\n`,
        });
    },
};

// Inject the Google Cast sender SDK preload into the Playground web HTML shell
// so first-tap Chrome user activation isn't lost waiting on script download.
// Omitted for self-hosted API builds (VITE_STORAGE=api) and opt-out builds
// (VITE_CAST_PRELOAD=false) to avoid unsolicited external requests offline.
const shouldPreloadCastSender =
    process.env.VITE_STORAGE !== 'api' &&
    process.env.VITE_CAST_PRELOAD !== 'false';

const castPreloadPlugin: Plugin = {
    name: 'cast-sender-preload',
    transformIndexHtml(_html, ctx) {
        if (!shouldPreloadCastSender || ctx.path.includes('receiver')) {
            return [];
        }
        return [
            {
                tag: 'script',
                injectTo: 'head',
                children: `(function(){window.__onGCastApiAvailable=function(isAvailable,error){window.__wodCastApiAvailableResult={isAvailable:Boolean(isAvailable),error:error};if(typeof window.__wodCastApiAvailableListener==='function'){window.__wodCastApiAvailableListener(Boolean(isAvailable),error);}};var src='https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';function loadCast(){if(document.querySelector('script[src*="cast_sender.js"]'))return;var s=document.createElement('script');s.async=true;s.src=src;s.onerror=function(){window.__wodCastScriptError=true;if(typeof window.__wodCastApiAvailableListener==='function'){window.__wodCastApiAvailableListener(false,'Failed to load cast_sender.js');}};document.head.appendChild(s);}function scheduleCast(){if(typeof requestIdleCallback==='function'){requestIdleCallback(loadCast,{timeout:2000});}else{setTimeout(loadCast,1500);}}if(document.readyState==='complete'){scheduleCast();}else{window.addEventListener('load',scheduleCast,{once:true});}})();`,
            },
        ];
    },
};

const nonBlockingCssPlugin: Plugin = {
    name: 'non-blocking-app-css',
    apply: 'build',
    transformIndexHtml: {
        order: 'post',
        handler(html, ctx) {
            if (ctx.path.includes('receiver')) {
                return html;
            }
            const styleTags: string[] = [];
            const stripped = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>\s*/gi, (_match, href: string) => {
                styleTags.push(
                    `<link rel="preload" as="style" crossorigin href="${href}">`,
                    `<link rel="stylesheet" crossorigin href="${href}" media="print" data-app-css="1" onload="this.media='all';this.dataset.loaded='1'" onerror="this.media='all';this.dataset.loaded='1'">`,
                    `<noscript><link rel="stylesheet" crossorigin href="${href}"></noscript>`,
                );
                return '';
            });
            if (styleTags.length === 0) {
                return html;
            }
            return stripped.replace(/(<script\b[^>]*type="module")/i, `${styleTags.join('\n  ')}\n  $1`);
        },
    },
};

export default defineConfig({
    root: import.meta.dirname,
    envDir: projectRoot,
    base: process.env.VITE_BASE_PATH || '/',
    define: {
        // CI pipelines stamp the deployed artifact's version via VITE_APP_VERSION
        // (tagged version on main/prod, X.Y.Z-pr.N on PR previews); local dev
        // and library builds fall back to package.json.
        __APP_VERSION__: JSON.stringify(appVersion),
        __GIT_SHA__: JSON.stringify(appGitSha),
        __BUILT_AT__: JSON.stringify(appBuiltAt),
        // Optional Amazon Associates tag stamped at build time from GitHub variable ASSOCIATE_TAG.
        __ASSOCIATE_TAG__: JSON.stringify((process.env.ASSOCIATE_TAG || process.env.VITE_ASSOCIATE_TAG || '').trim()),
        // Seed version stamps (docs/prototypes/seed-data-unification.md §
        // Version check): read from the manifests the seed compiler just
        // wrote (generate runs before vite in both dev and build) — one
        // entry per seed source. Absent sources are not fast-pathable; the
        // runtime then always consults their manifest.
        __FEED_VERSIONS__: JSON.stringify(seedManifestVersions()),
    },
    plugins: [react(), receiverRedirectPlugin, seedFilesPlugin, versionManifestPlugin, castPreloadPlugin, nonBlockingCssPlugin],
    resolve: {
        dedupe: ['react', 'react-dom', ...CODEMIRROR_SINGLETON_DEPS],
        alias: [
            { find: "url", replacement: resolve(import.meta.dirname, "../../scripts/empty-shim.ts") },
            { find: "node:url", replacement: resolve(import.meta.dirname, "../../scripts/empty-shim.ts") },
            { find: "path", replacement: resolve(import.meta.dirname, "../../scripts/empty-shim.ts") },
            { find: "node:path", replacement: resolve(import.meta.dirname, "../../scripts/empty-shim.ts") },
            { find: "fs", replacement: resolve(import.meta.dirname, "../../scripts/empty-shim.ts") },
            { find: "node:fs", replacement: resolve(import.meta.dirname, "../../scripts/empty-shim.ts") },
            { find: "child_process", replacement: resolve(import.meta.dirname, "../../scripts/empty-shim.ts") },
            { find: "node:child_process", replacement: resolve(import.meta.dirname, "../../scripts/empty-shim.ts") },
            { find: "crypto", replacement: resolve(import.meta.dirname, "../../scripts/empty-shim.ts") },
            { find: "node:crypto", replacement: resolve(import.meta.dirname, "../../scripts/empty-shim.ts") },
            // Workspace source aliases — instant HMR for packages/* edits with
            // zero build step. Most-specific first; dirs expand to their subtree.
            { find: '@bitcobblers/wod-wiki-lang/react', replacement: resolve(import.meta.dirname, '../../packages/lang/src/react.ts') },
            { find: /^@bitcobblers\/wod-wiki-ui\/styles\.css$/, replacement: resolve(import.meta.dirname, '../../packages/ui/src/styles.css') },
            { find: /^@bitcobblers\/wod-wiki-ui\/primitives$/, replacement: resolve(import.meta.dirname, '../../packages/ui/src/primitives/index.ts') },
            { find: /^@bitcobblers\/wod-wiki-ui\/extensions$/, replacement: resolve(import.meta.dirname, '../../packages/ui/src/extensions/index.ts') },
            { find: '@bitcobblers/wod-wiki-core', replacement: resolve(import.meta.dirname, '../../packages/core/src') },
            { find: '@bitcobblers/wod-wiki-lang', replacement: resolve(import.meta.dirname, '../../packages/lang/src') },
            { find: '@bitcobblers/wod-wiki-wql', replacement: resolve(import.meta.dirname, '../../packages/wql/src') },
            { find: '@bitcobblers/wod-wiki-engine/agent', replacement: resolve(import.meta.dirname, '../../packages/engine/src/agent/index.ts') },
            { find: '@bitcobblers/wod-wiki-engine/react', replacement: resolve(import.meta.dirname, '../../packages/engine/src/react.ts') },
            { find: '@bitcobblers/wod-wiki-engine', replacement: resolve(import.meta.dirname, '../../packages/engine/src') },
            { find: '@bitcobblers/wod-wiki-ui', replacement: resolve(import.meta.dirname, '../../packages/ui/src') },
            { find: '@bitcobblers/wod-wiki-storage/access', replacement: resolve(import.meta.dirname, '../../packages/storage/src/access/index.ts') },
            { find: '@bitcobblers/wod-wiki-storage', replacement: resolve(import.meta.dirname, '../../packages/storage/src') },
            // `@/` -> ./src for app-support library imports (hooks, clock,
            // runtime views); application code itself lives under ./app.
            { find: /^@\/testing(\/.*)?$/, replacement: resolve(import.meta.dirname, 'tests/testing$1') },
            { find: '@', replacement: resolve(import.meta.dirname, 'src') },
        ],
    },
    server: {
        host: '0.0.0.0',
        ...(https ? { https } : {}),
        hmr: hmrHost ? { host: hmrHost } : true,
        // VITE_STORAGE=api dev sessions proxy the storage API to the local
        // wod-wiki-api server.
        proxy: {
            '/api': { target: 'http://localhost:3001', changeOrigin: true },
        },
    },
    build: {
        chunkSizeWarningLimit: 2000,
        outDir: 'dist',
        emptyOutDir: true,
        sourcemap: true,
        modulePreload: false,
        rollupOptions: {
            input: {
                main: resolve(import.meta.dirname, 'index.html'),
                // receiver-rpc.html is intentionally NOT built here: the Cast
                // Android TV engine is Chromium 92, and this pipeline emits
                // whole-app vendor chunks with no legacy JS lowering. The
                // receiver ships from vite.receiver.config.ts (chrome92
                // target + legacy CSS) — see _verify.yml "Build receiver".
            },
            output: {
                manualChunks(id) {
                    if (!id.includes('node_modules')) return undefined;
                    // Lezer parser runtime — tiny, shared with headless lang/wql
                    if (id.includes('@lezer')) {
                        return 'vendor-lezer';
                    }
                    // CodeMirror editor UI — large, stable, zero React deps; cache separately
                    if (id.includes('@codemirror') || id.includes('codemirror')) {
                        return 'vendor-codemirror';
                    }
                    // Keep core React + router together so lazy route chunks share one
                    // stable runtime without pulling heavy route-specific deps (recharts,
                    // jszip, @libsql) into the initial landing bundle.
                    if (
                        /\/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|clsx|tailwind-merge|use-sync-external-store|react-is)\//.test(id)
                    ) {
                        return 'vendor-react';
                    }
                    if (
                        /\/node_modules\/(recharts|d3-[^/]+|@reduxjs\/toolkit|react-redux|reselect|redux|decimal\.js-light|es-toolkit|immer|victory-vendor)\//.test(id)
                    ) {
                        return 'vendor-recharts';
                    }
                    if (/\/node_modules\/(@ui-sdk|@radix-ui|@floating-ui|nuqs)\//.test(id)) {
                        return 'vendor-ui';
                    }
                    return undefined;
                },
            },
        },
    },
    css: {
        devSourcemap: true,
    },
    optimizeDeps: {
        exclude: ['@lezer/common'],
    },
});
