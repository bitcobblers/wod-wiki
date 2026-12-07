/**
 * FeedPublisher — runtime-agnostic compiler from IStorage to any FeedTree.
 *
 * Powers both:
 *   1. Self-hosted `wod server` (`layout: 'feed'` → `/feed/*` + dirty-check status)
 *   2. Non-self-hosted Browser IndexedDB export (`layout: 'repository'` → complete
 *      `wod-wiki-feed-repository` with `markdown/notebooks/<slug>/*.md`, companion
 *      `.jsonl` for `Session.public === true`, referenced user Property Notes,
 *      GitHub Actions workflow, AND pre-compiled `dist/` Seed artifacts).
 *   3. CLI `wod publish` (replacing the incomplete `cli/publish.ts` fork).
 */

import {
  blockContentId,
  isNonPublishableNotebook,
  isPublishableNotebookLanding,
  notebookSlugFromId,
  toNotebookId,
  parseDocumentSections,
  reconcileNoteBlocks,
  serializeNoteBundleToJsonl,
  type BlockEffort,
  type BlockEquipment,
  type BlockIndexRow,
  type BlockRevision,
  type EventRecord,
  type Note,
  type NoteBlock,
  type NoteTelemetryBundle,
  type OverridePropertyKind,
  type Session,
} from '@bitcobblers/wod-wiki-core';
import type { IStorage } from '@bitcobblers/wod-wiki-storage';
import { createReferenceIndex, extractStatementRefs, parseScript, type IEffort, type IEquipment, type ReferenceIndex } from '@bitcobblers/wod-wiki-lang';
import { notebooksOfItem, notebookSlugOfSourceId } from '@bitcobblers/wod-wiki-wql';
import {
  EFFORTS_CHUNK_ID,
  EQUIPMENT_CHUNK_ID,
  SEED_REGISTERED_WIDGETS,
  SEED_SCHEMA,
  notebookSlugForChunkId,
  type ManifestChunk,
  type NotebookIndex,
  type NotebookIndexSummary,
  type NotebookOverrideEntry,
  type SeedManifest,
  type SeedRecordRef,
  type SeedRow,
} from '../seed/contract';
import {
  listScopedPropertyOverrides,
  promoteReferencedOverridesToNotebook,
  resolveScopedPropertyCatalog,
} from '../notebook/propertyInheritance';
import { seedNoteId } from '../seed/runtime';
import { assertNotebookIndex, assertSeedManifest, assertSeedRows } from '../seed/validation';
import { composeNoteMarkdown, effortToMarkdown, equipmentToMarkdown, extractTypedTags, readFrontmatterMeta } from '../exchange';
import { VERSION } from '../version';
import { renderFeedLandingHtml, type LandingNotebook } from './landing';
import {
  MemoryFeedTree,
  decodeUtf8,
  encodeUtf8,
  sha256HexAsync,
  type FeedTree,
  type FeedTreeReader,
} from './tree';
import type { PublishTargetKind } from './publishTarget';

export const PUBLISHED_FEED_META_KEY = 'publish:local-feed';

export interface PublishedFeedCheckpoint {
  key: typeof PUBLISHED_FEED_META_KEY;
  version: number;
  builtAt: string;
  /** Timestamp of the most recent local `.zip`/folder export or server publish. */
  lastExportedAt?: string;
  /** Target plane that recorded this checkpoint (`self-hosted` | `github-zip` | `cloud`). */
  targetKind?: PublishTargetKind;
  manifestSha256: string;
  chunkShas: Record<string, string>;
}

export interface PublishFeedOptions {
  /**
   * 'feed' writes `manifest.json`, `indexes/`, `chunks/`, `markdown/`, and `index.html`
   * directly at the tree root (used by `wod server /feed/*` and `wod publish`).
   * 'repository' writes a ready-to-push `wod-wiki-feed-repository` at the tree root
   * (`markdown/`, `package.json`, `.github/workflows/publish-feed.yml`, `README.md`)
   * AND writes the compiled static feed under `dist/`.
   */
  layout?: 'feed' | 'repository';
  /** Optional single notebook slug filter (`wod publish <slug>`). */
  notebookSlug?: string;
  /** Explicit manifest version override; defaults to monotonic checkpoint version + 1. */
  version?: number;
  /** Feed display metadata. */
  name?: string;
  description?: string;
  repositoryUrl?: string;
  /** Include all user-owned notebooks even when `public` is not set (explicit CLI single-notebook publish). */
  includePrivateWhenFiltered?: boolean;
  /** Copy referenced Global Overrides (`notebook/custom`) into each published Notebook before emitting. */
  promoteGlobalOverrides?: boolean;
  /** Fixed ISO timestamp for deterministic dirty-checking. */
  builtAt?: string;
  /** Update the storage checkpoint (`publish:local-feed`) on completion (default true when layout === 'feed'). */
  recordCheckpoint?: boolean;
  /** Optional abort signal to cancel long-running feed compilation on timeout. */
  signal?: AbortSignal;
}

export interface PublishFeedReport {
  manifest: SeedManifest;
  notebooks: string[];
  totalNotes: number;
  totalPublicSessions: number;
  manifestSha256: string;
}

export interface UnpublishedFeedStatus {
  hasPublicContent: boolean;
  publishedVersion: number | null;
  builtAt: string | null;
  lastExportedAt?: string | null;
  manifestSha256?: string | null;
  targetKind?: PublishTargetKind;
  dirty: boolean;
  publicNotebooks: number;
  publicNotes: number;
  publicSessions: number;
  changes: Array<{ notebookId: string; status: 'added' | 'modified' | 'removed' }>;
}

function slugStem(raw: string, fallback: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || fallback;
}

function repoWorkflowYaml(): string {
  return `name: Publish feed

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  publish:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: oven-sh/setup-bun@v2
        with:
          bun-version: 1.4.x
      - name: Install dependencies
        run: bun install
      - name: Build seed
        run: bunx wod build . --output dist
      - uses: actions/configure-pages@v5
      - name: Upload dist
        uses: actions/upload-pages-artifact@v3
        with:
          path: dist
      - id: deployment
        uses: actions/deploy-pages@v4
`;
}

function repoPackageJson(name: string, description?: string, repositoryUrl?: string): string {
  const pkg: Record<string, unknown> = {
    name: slugStem(name, 'wod-wiki-feed'),
    version: '0.1.0',
    private: true,
    ...(description ? { description } : {}),
    ...(repositoryUrl ? { repository: { type: 'git', url: repositoryUrl } } : {}),
    scripts: {
      build: 'wod build . --output dist',
    },
    devDependencies: {
      '@bitcobblers/wod-wiki-tools': `^${VERSION}`,
    },
  };
  return JSON.stringify(pkg, null, 2) + '\n';
}

export interface FeedRepositoryReadmeOptions {
  name: string;
  description?: string;
  repositoryUrl?: string;
  notebooks?: ReadonlyArray<{ slug: string; label: string; count: number }>;
  totalNotes?: number;
  totalPublicSessions?: number;
}

function parseGitHubRepoCoords(repositoryUrl?: string): { owner: string; repo: string } | null {
  if (!repositoryUrl) return null;
  try {
    const parsed = new URL(repositoryUrl);
    if (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com') return null;
    const parts = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/');
    if (parts.length < 2 || !parts[0] || !parts[1]) return null;
    return { owner: parts[0], repo: parts[1].replace(/\.git$/i, '') };
  } catch {
    return null;
  }
}

export function buildFeedRepositoryReadme(options: FeedRepositoryReadmeOptions): string {
  const { name, description, repositoryUrl, notebooks = [], totalNotes, totalPublicSessions } = options;
  const repoSlug = slugStem(name, 'wod-wiki-feed');
  const gh = parseGitHubRepoCoords(repositoryUrl);
  const owner = gh?.owner ?? '<your-github-username>';
  const repo = gh?.repo ?? repoSlug;
  const remoteUrl = gh ? `https://github.com/${owner}/${repo}.git` : `https://github.com/${owner}/${repo}.git`;
  const liveFeedUrl = `https://${owner}.github.io/${repo}/`;
  const encodedLiveFeedUrl = encodeURIComponent(liveFeedUrl);

  const notebookLines =
    notebooks.length > 0
      ? notebooks.map((nb) => `- **${nb.label}** (\`markdown/notebooks/${nb.slug}/\`) — ${nb.count} note(s)`).join('\n')
      : '- `markdown/notebooks/<slug>/*.md` — Your published public notebooks';

  const statsNote =
    totalNotes !== undefined
      ? `\n> Snapshot summary: **${notebooks.length} notebook(s)**, **${totalNotes} note(s)**${totalPublicSessions ? `, **${totalPublicSessions} public session(s)**` : ''}.\n`
      : '';

  return `# ${name}

${description ?? 'A WOD Wiki workout feed compiled from authored Markdown notes and optional companion JSONL session logs.'}
${statsNote}
## Publish to GitHub Pages (Step-by-Step)

This directory is a complete, ready-to-publish WOD Wiki Feed repository. It includes your canonical Markdown notes, a GitHub Actions workflow (\`.github/workflows/publish-feed.yml\`), and pre-compiled static feed artifacts in \`dist/\`.

### 1. Create a GitHub Repository

1. Go to [https://github.com/new](https://github.com/new).
2. Name your repository (for example, \`${repo}\`).
3. Set visibility to **Public** (required for free GitHub Pages hosting).
4. Leave **"Add a README file"** unchecked so you can push this directory cleanly, then click **Create repository**.

### 2. Upload or Push This Directory

**Option A — Push with Git (recommended):**

Open a terminal inside this unzipped folder and run:

\`\`\`bash
git init
git add .
git commit -m "Initial WOD Wiki feed"
git branch -M main
git remote add origin ${remoteUrl}
git push -u origin main
\`\`\`

**Option B — Upload in the GitHub Web UI:**

1. On your new empty repository page, click **uploading an existing file**.
2. Drag and drop the contents of this folder (including \`markdown/\`, \`dist/\`, \`package.json\`, \`README.md\`, and \`.github/\`).
3. Commit directly to the \`main\` branch.

### 3. Enable GitHub Pages

**Option A — Automatic rebuilds with GitHub Actions (recommended):**

1. Open your repository on GitHub and go to **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. The included \`.github/workflows/publish-feed.yml\` workflow will run automatically on every push to \`main\` (or click **Actions → Publish feed → Run workflow** to trigger it immediately).

**Option B — Static hosting from \`dist/\` (zero-build):**

If you prefer not to run GitHub Actions, the \`dist/\` folder already contains the pre-compiled static feed (\`manifest.json\`, \`indexes/\`, \`chunks/\`, and \`index.html\`). Deploy \`dist/\` directly to GitHub Pages, Cloudflare Pages, Netlify, or any static web host with CORS enabled.

### 4. Get Your Live Feed URL

Once deployment finishes, your feed is live at:

- **Feed URL:** \`${liveFeedUrl}\`
- **Manifest:** \`${liveFeedUrl}manifest.json\`
- **Human-readable Landing Page & QR Code:** \`${liveFeedUrl}index.html\`

### 5. Subscribe & Share

- **Subscribe in WOD Wiki:** Open WOD Wiki → **Feeds** → **Subscribe**, and paste \`${liveFeedUrl}\`.
- **Direct Subscribe Link:** \`https://wod.wiki/subscribe?url=${encodedLiveFeedUrl}\` (or replace \`https://wod.wiki\` with your self-hosted WOD Wiki URL).
- **Share in person:** Open \`${liveFeedUrl}\` in any browser to display the built-in QR code for whole-feed or single-notebook subscriptions.

### 6. Updating Your Feed Later

You have two easy ways to publish updates:

1. **Re-export from WOD Wiki:** Open **Publish Feed** in WOD Wiki, export a fresh \`.zip\` (or write directly to your local repo folder with **Export to Folder**), copy the updated files into your repo, and run:
   \`\`\`bash
   git add .
   git commit -m "Update workout feed"
   git push
   \`\`\`
2. **Edit Markdown directly on GitHub:** Edit or add \`.md\` files under \`markdown/notebooks/<slug>/\` on GitHub and commit to \`main\`. GitHub Actions will rebuild \`dist/\` and redeploy your feed automatically.

## Included Notebooks

${notebookLines}

## Repository Layout

- \`markdown/notebooks/<slug>/*.md\` — Canonical workout & note Markdown with YAML frontmatter.
- \`markdown/notebooks/<slug>/*.jsonl\` — Optional companion Session, BlockRevision, and EventRecord telemetry (present only for Sessions explicitly marked public).
- \`dist/\` — Pre-compiled static Seed artifacts (\`manifest.json\`, \`indexes/\`, \`chunks/\`, \`index.html\`), ready for static hosting or rebuilt on push via GitHub Actions.
- \`.github/workflows/publish-feed.yml\` — GitHub Actions workflow that runs \`wod build . --output dist\` and deploys to GitHub Pages on push to \`main\`.
- \`package.json\` — Declares \`@bitcobblers/wod-wiki-tools\` and the \`build\` script for local or CI builds.
`;
}

function repoReadmeMarkdown(
  name: string,
  description?: string,
  repositoryUrl?: string,
  notebooks?: ReadonlyArray<{ slug: string; label: string; count: number }>,
  totalNotes?: number,
  totalPublicSessions?: number,
): string {
  return buildFeedRepositoryReadme({
    name,
    description,
    repositoryUrl,
    notebooks,
    totalNotes,
    totalPublicSessions,
  });
}

async function compileSeedRowForNote(params: {
  notePath: string;
  content: string;
  title: string;
  createdAt: number;
  routeId?: string;
  sourceId?: string;
  publicSessions: Session[];
  eventsBySession: ReadonlyMap<string, EventRecord[]>;
  revisionsByKey: ReadonlyMap<string, BlockRevision>;
  referenceIndex: ReferenceIndex;
}): Promise<{ row: SeedRow; uuid: string; companionBundle?: NoteTelemetryBundle }> {
  const {
    notePath,
    content,
    title,
    createdAt,
    routeId,
    sourceId,
    publicSessions,
    eventsBySession,
    revisionsByKey,
    referenceIndex,
  } = params;

  const uuid = await seedNoteId(notePath);
  let ordinal = 0;
  const blocks: Record<string, NoteBlock> = reconcileNoteBlocks(content, {
    sourceRevision: 1,
    registeredWidgets: SEED_REGISTERED_WIDGETS,
    createId: () => `seed:${notePath}:${ordinal++}`,
  });

  const sections = parseDocumentSections(content, { registeredWidgets: SEED_REGISTERED_WIDGETS });
  const blockIndex: BlockIndexRow[] = Object.values(blocks).map((block, position) => {
    const section = sections.find((s) => s.from === block.from && s.to === block.to);
    const fingerprint =
      block.kind === 'wod'
        ? blockContentId(section?.scriptBlock?.content ?? content.slice(block.from, block.to))
        : undefined;
    return {
      id: `${uuid}:${block.id}`,
      noteId: uuid,
      blockId: block.id,
      blockVersion: 1,
      sourceRevision: 1,
      from: block.from,
      to: block.to,
      position,
      dataType: block.kind,
      ...(fingerprint ? { blockContentId: fingerprint } : {}),
      rawContent: content.slice(block.from, block.to),
      noteTitle: title,
      createdAt,
      isStatic: true,
      ...(sourceId ? { sourceId } : {}),
      sourcePath: notePath,
      ...(routeId ? { routeId } : {}),
    };
  });

  const blockEfforts: BlockEffort[] = [];
  const blockEquipment: BlockEquipment[] = [];

  for (const proj of blockIndex) {
    if (proj.dataType !== 'wod' || !proj.rawContent) continue;
    const sec = parseDocumentSections(proj.rawContent, { registeredWidgets: SEED_REGISTERED_WIDGETS }).find(
      (s) => s.scriptBlock,
    );
    const parsed = parseScript(sec?.scriptBlock?.content ?? proj.rawContent, { references: referenceIndex });
    const refs = extractStatementRefs(parsed.statements);

    const seenEfforts = new Set<string>();
    for (const rawSlug of refs.efforts) {
      const canonical = referenceIndex.resolveEffort(rawSlug)?.slug;
      if (!canonical || seenEfforts.has(canonical)) continue;
      seenEfforts.add(canonical);
      blockEfforts.push({
        id: `${proj.id}:${canonical}`,
        noteId: uuid,
        blockId: proj.blockId,
        blockContentId: proj.blockContentId,
        effortSlug: canonical,
        isStatic: true,
        sourcePath: notePath,
        createdAt,
      });
    }

    const seenEquipment = new Set<string>();
    for (const rawSlug of refs.equipment) {
      const canonical = referenceIndex.resolveEquipment(rawSlug)?.slug;
      if (!canonical || seenEquipment.has(canonical)) continue;
      seenEquipment.add(canonical);
      blockEquipment.push({
        id: `${proj.id}:${canonical}`,
        noteId: uuid,
        blockId: proj.blockId,
        blockContentId: proj.blockContentId,
        equipmentSlug: canonical,
        isStatic: true,
        sourcePath: notePath,
        createdAt,
      });
    }
  }

  const wodProjections = blockIndex.filter((b) => b.dataType === 'wod');
  const remappedSessions: Session[] = [];
  const remappedEvents: EventRecord[] = [];
  const remappedRevisions: BlockRevision[] = [];
  const seenRevKeys = new Set<string>();

  for (const s of publicSessions) {
    const matchedProj =
      wodProjections.find((p) => p.blockContentId && p.blockContentId === s.blockContentId) ??
      wodProjections[0];
    if (!matchedProj || !matchedProj.blockContentId) continue;

    const mappedSession: Session = {
      ...s,
      noteId: uuid,
      blockId: matchedProj.blockId,
      blockVersion: 1,
      blockContentId: matchedProj.blockContentId,
      public: true,
    };
    remappedSessions.push(mappedSession);

    const revKey = `${s.noteId}\u0000${s.blockId}\u0000${s.blockVersion}`;
    const origRev = revisionsByKey.get(revKey);
    const targetRevKey = `${uuid}\u0000${matchedProj.blockId}\u00001`;
    if (!seenRevKeys.has(targetRevKey)) {
      seenRevKeys.add(targetRevKey);
      remappedRevisions.push({
        noteId: uuid,
        blockId: matchedProj.blockId,
        version: 1,
        kind: 'wod',
        rawContent: matchedProj.rawContent,
        savedAt: origRev?.savedAt ?? s.createdAt,
        dialect: blocks[matchedProj.blockId]?.dialect ?? origRev?.dialect ?? 'time',
        ...(blocks[matchedProj.blockId]?.sport ? { sport: blocks[matchedProj.blockId]!.sport } : {}),
      });
    }

    for (const ev of eventsBySession.get(s.id) ?? []) {
      remappedEvents.push({
        ...ev,
        noteId: uuid,
        blockId: matchedProj.blockId,
        blockVersion: 1,
        blockContentId: matchedProj.blockContentId,
      });
    }
  }

  const telemetry =
    remappedSessions.length > 0
      ? { sessions: remappedSessions, events: remappedEvents }
      : undefined;

  const companionBundle: NoteTelemetryBundle | undefined =
    remappedSessions.length > 0
      ? {
          revisions: remappedRevisions,
          sessions: remappedSessions,
          events: remappedEvents,
        }
      : undefined;

  const row: SeedRow = {
    path: notePath,
    content,
    blocks,
    blockIndex,
    blockEfforts,
    blockEquipment,
    uuid,
    commit: '',
    version: 1,
    ...(telemetry ? { telemetry } : {}),
  };

  return { row, uuid, companionBundle };
}

interface CollectedPublicData {
  notebooks: Map<string, { landing?: Note; label: string; description?: string; notes: Note[] }>;
  publicSessionsByNote: Map<string, Session[]>;
  eventsBySession: Map<string, EventRecord[]>;
  revisionsByKey: Map<string, BlockRevision>;
  efforts: IEffort[];
  equipment: IEquipment[];
  notesById: Map<string, Note>;
  storedCheckpoint?: PublishedFeedCheckpoint;
}

async function collectPublicStorageState(
  storage: IStorage,
  options: PublishFeedOptions = {},
): Promise<CollectedPublicData> {
  let allLinks: Array<{ notebookId: string; targetKind: string; targetId: string; noteId: string }> = [];
  try {
    allLinks = await storage.readonly('notebook_links').getAll();
  } catch {
    // Optional store on lightweight mocks
  }
  const [allNotes, allSessions, allEvents, allRevisions, efforts, equipment, storedMeta] = await Promise.all([
    storage.readonly('notes').getAll(),
    storage.readonly('sessions').getAll(),
    storage.readonly('events').getAll(),
    storage.readonly('block_revisions').getAll(),
    storage.readonly('efforts').getAll(),
    storage.readonly('equipment').getAll(),
    storage.readonly('meta').get(PUBLISHED_FEED_META_KEY),
  ]);

  const notesById = new Map(allNotes.map((n) => [n.id, n]));
  const landingsBySlug = new Map<string, Note>();
  for (const n of allNotes) {
    if (isPublishableNotebookLanding(n)) {
      landingsBySlug.set(notebookSlugFromId(n.id), n);
    }
  }

  const filterSlug = options.notebookSlug ? notebookSlugFromId(options.notebookSlug) : undefined;
  const notebooks = new Map<string, { landing?: Note; label: string; description?: string; notes: Note[] }>();

  for (const [slug, landing] of landingsBySlug.entries()) {
    if (filterSlug && slug !== filterSlug) continue;
    const isPublic = landing.public === true || (filterSlug === slug && options.includePrivateWhenFiltered === true);
    if (!isPublic) continue;
    const fm = readFrontmatterMeta(landing.rawContent);
    const desc = typeof fm['description'] === 'string' ? fm['description'].replace(/^"|"$/g, '') : undefined;
    notebooks.set(slug, {
      landing,
      label: landing.title || slug,
      description: desc,
      notes: [],
    });
  }

  const noteLinkSlugsByNoteId = new Map<string, Set<string>>();
  for (const link of allLinks) {
    if (link.targetKind !== 'note') continue;
    const set = noteLinkSlugsByNoteId.get(link.noteId) ?? new Set<string>();
    set.add(notebookSlugFromId(link.notebookId));
    noteLinkSlugsByNoteId.set(link.noteId, set);
  }

  for (const note of allNotes) {
    if (note.id.startsWith('notebook/') && note.notebookId === note.id) continue;
    if (isPublishableNotebookLanding(note)) continue;
    if (note.feedOrigin === 'feed' || note.seedOrigin === 'seed') {
      if (!filterSlug || !options.includePrivateWhenFiltered) continue;
    }
    const candidateSlugs = new Set<string>();
    const noteFm = readFrontmatterMeta(note.rawContent);
    const fmNotebook =
      (typeof noteFm['notebook'] === 'string' ? noteFm['notebook'] : undefined) ??
      (typeof noteFm['catalog'] === 'string' ? noteFm['catalog'] : undefined);
    if (fmNotebook) candidateSlugs.add(notebookSlugFromId(fmNotebook));
    for (const nbId of notebooksOfItem(note)) {
      candidateSlugs.add(notebookSlugFromId(nbId));
    }
    if (note.sourceId) {
      const srcSlug = notebookSlugOfSourceId(note.sourceId);
      if (srcSlug) candidateSlugs.add(srcSlug);
    }
    for (const linkedSlug of noteLinkSlugsByNoteId.get(note.id) ?? []) {
      candidateSlugs.add(linkedSlug);
    }

    for (const slug of candidateSlugs) {
      if (!slug || isNonPublishableNotebook(slug)) continue;
      if (filterSlug && slug !== filterSlug) continue;
      let group = notebooks.get(slug);
      if (!group && options.includePrivateWhenFiltered) {
        group = { label: slug, notes: [] };
        notebooks.set(slug, group);
      }
      if (!group) continue;
      if (!group.notes.some((existing) => existing.id === note.id)) {
        group.notes.push(note);
      }
    }
  }

  // Sort member notes deterministically by path/id so sha256 is stable
  for (const group of notebooks.values()) {
    group.notes.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  const publicSessionsByNote = new Map<string, Session[]>();
  const includedSessionIds = new Set<string>();
  for (const s of allSessions) {
    if (s.public !== true) continue;
    const list = publicSessionsByNote.get(s.noteId) ?? [];
    list.push(s);
    publicSessionsByNote.set(s.noteId, list);
    includedSessionIds.add(s.id);
  }
  for (const list of publicSessionsByNote.values()) {
    list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  const eventsBySession = new Map<string, EventRecord[]>();
  for (const ev of allEvents) {
    if (!includedSessionIds.has(ev.resultId)) continue;
    const list = eventsBySession.get(ev.resultId) ?? [];
    list.push(ev);
    eventsBySession.set(ev.resultId, list);
  }
  for (const list of eventsBySession.values()) {
    list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  const revisionsByKey = new Map<string, BlockRevision>();
  for (const rev of allRevisions) {
    revisionsByKey.set(`${rev.noteId}\u0000${rev.blockId}\u0000${rev.version}`, rev);
  }

  const isCheckpoint = (v: unknown): v is PublishedFeedCheckpoint =>
    typeof v === 'object' && v !== null && 'key' in v && v.key === PUBLISHED_FEED_META_KEY;
  const storedCheckpoint = isCheckpoint(storedMeta) ? storedMeta : undefined;

  return {
    notebooks,
    publicSessionsByNote,
    eventsBySession,
    revisionsByKey,
    efforts,
    equipment,
    notesById,
    storedCheckpoint,
  };
}

/** Persist the published-feed checkpoint in the `meta` store after a successful publish/export. */
export async function recordPublishedFeedCheckpoint(
  storage: IStorage,
  report: Pick<PublishFeedReport, 'manifest' | 'manifestSha256'>,
  meta?: { targetKind?: PublishTargetKind; exportedAt?: string },
): Promise<void> {
  const chunkShas: Record<string, string> = {};
  for (const c of report.manifest.chunks) chunkShas[c.id] = c.sha256;
  const exportedAt = meta?.exportedAt ?? report.manifest.builtAt;
  const cp: PublishedFeedCheckpoint = {
    key: PUBLISHED_FEED_META_KEY,
    version: report.manifest.version,
    builtAt: report.manifest.builtAt,
    lastExportedAt: exportedAt,
    ...(meta?.targetKind ? { targetKind: meta.targetKind } : {}),
    manifestSha256: report.manifestSha256,
    chunkShas,
  };
  await storage.transaction(['meta'], 'readwrite', async (tx) => {
    await tx.readwrite('meta').put(cp);
  });
}

export async function publishFeedFromStorage(
  storage: IStorage,
  tree: FeedTree,
  options: PublishFeedOptions = {},
): Promise<PublishFeedReport> {
  options.signal?.throwIfAborted();
  const t0 = Date.now();
  const layout = options.layout ?? 'feed';
  const state = await collectPublicStorageState(storage, options);
  options.signal?.throwIfAborted();

  if (state.notebooks.size === 0) {
    throw new Error('No public notebooks found to publish. Mark at least one user-owned notebook as Public first.');
  }

  const globalCatalog = await resolveScopedPropertyCatalog(storage, {
    mode: options.promoteGlobalOverrides ? 'global-first' : 'notebook-first',
  });
  const mergedEffortsBySlug = new Map<string, IEffort>(state.efforts.map((e) => [e.slug, e]));
  for (const eff of globalCatalog.efforts) mergedEffortsBySlug.set(eff.slug, eff);
  const mergedEquipBySlug = new Map<string, IEquipment>(state.equipment.map((e) => [e.slug, e]));
  for (const eq of globalCatalog.equipment) mergedEquipBySlug.set(eq.slug, eq);

  const referenceIndex = createReferenceIndex({
    efforts: [...mergedEffortsBySlug.values()],
    equipment: [...mergedEquipBySlug.values()],
  });
  const nextVersion = options.version ?? ((state.storedCheckpoint?.version ?? 0) + 1);
  const builtAt = options.builtAt ?? new Date().toISOString();
  const artifactPrefix = layout === 'repository' ? 'dist/' : '';

  const manifestChunks: ManifestChunk[] = [];
  const manifestNotebooks: NotebookIndexSummary[] = [];
  const landingNotebooks: LandingNotebook[] = [];
  const referencedUserEfforts = new Set<string>();
  const referencedUserEquipment = new Set<string>();
  const publishedOverrideEffortBySlug = new Map<string, { eff: IEffort; md: string }>();
  const publishedOverrideEquipBySlug = new Map<string, { eq: IEquipment; md: string }>();

  let totalNotes = 0;
  let totalPublicSessions = 0;

  const sortedSlugs = [...state.notebooks.keys()].sort();

  for (const notebookSlug of sortedSlugs) {
    const group = state.notebooks.get(notebookSlug)!;
    const chunkId = `notebook.${notebookSlug}`;
    const usedStems = new Set<string>();
    const rows: SeedRow[] = [];
    const records: SeedRecordRef[] = [];
    const landingNotes: LandingNotebook['notes'] = [];
    const nbReferencedEfforts = new Set<string>();
    const nbReferencedEquipment = new Set<string>();
    const nbReferencedTags = new Set<string>();

    if (layout === 'repository') {
      const readmeMd = group.landing
        ? group.landing.rawContent
        : `# ${group.label}\n\n${group.description ?? ''}\n`;
      await tree.write(`markdown/notebooks/${notebookSlug}/README.md`, encodeUtf8(readmeMd));
    }

    for (const note of group.notes) {
      let baseStem = slugStem(note.title || note.id, 'note');
      if (baseStem.toLowerCase() === 'readme') baseStem = 'note-readme';
      let stem = baseStem;
      let suffix = 2;
      while (usedStems.has(stem)) {
        stem = `${baseStem}-${suffix++}`;
      }
      usedStems.add(stem);

      const notePath = `markdown/notebooks/${notebookSlug}/${stem}.md`;
      const portableMd = composeNoteMarkdown({
        ...note,
        notebookId: `notebook/${notebookSlug}`,
      });
      // SeedRow stores the clean authored content (or portableMd when exporting repo)
      const contentForSeed = layout === 'repository' ? portableMd : note.rawContent;
      const targetNbId = toNotebookId(notebookSlug);
      const allPublicForNote = state.publicSessionsByNote.get(note.id) ?? [];
      const publicSessions = allPublicForNote.filter((sess) => {
        const userPinned = (sess.notebookIds ?? [])
          .map((id) => toNotebookId(id))
          .filter((id) => !isNonPublishableNotebook(id));
        return userPinned.length === 0 || userPinned.includes(targetNbId);
      });
      totalPublicSessions += publicSessions.length;
      const { row, uuid, companionBundle } = await compileSeedRowForNote({
        notePath,
        content: contentForSeed,
        title: note.title || stem,
        createdAt: note.date ?? note.createdAt,
        routeId: `${notebookSlug}/${stem}`,
        sourceId: `notebook:${notebookSlug}/${stem}`,
        publicSessions,
        eventsBySession: state.eventsBySession,
        revisionsByKey: state.revisionsByKey,
        referenceIndex,
      });

      for (const eff of row.blockEfforts) {
        referencedUserEfforts.add(eff.effortSlug);
        nbReferencedEfforts.add(eff.effortSlug);
      }
      for (const eq of row.blockEquipment) {
        referencedUserEquipment.add(eq.equipmentSlug);
        nbReferencedEquipment.add(eq.equipmentSlug);
      }
      for (const t of extractTypedTags(note.rawContent)) {
        nbReferencedTags.add(t.label);
      }
      for (const m of note.rawContent.matchAll(/#([a-z0-9][a-z0-9-]*)/gi)) {
        if (m[1]) nbReferencedTags.add(m[1].toLowerCase());
      }

      rows.push(row);

      // Write source .md and optional .jsonl at root (and inside dist/ for compiled records)
      await tree.write(notePath, encodeUtf8(portableMd));
      const recordRelPath = notePath.replace(/\.md$/, '.json');
      const recordBytes = encodeUtf8(JSON.stringify(row, null, 2));
      await tree.write(`${artifactPrefix}${recordRelPath}`, recordBytes);

      if (companionBundle) {
        const jsonlText = serializeNoteBundleToJsonl(companionBundle) + '\n';
        await tree.write(notePath.replace(/\.md$/, '.jsonl'), encodeUtf8(jsonlText));
        if (artifactPrefix) {
          await tree.write(`${artifactPrefix}${notePath.replace(/\.md$/, '.jsonl')}`, encodeUtf8(jsonlText));
        }
      }

      records.push({
        uuid,
        path: notePath,
        recordPath: recordRelPath,
        commit: '',
        version: note.sourceRevision ?? 1,
        sha256: await sha256HexAsync(recordBytes),
        title: note.title || stem,
        ...(note.date !== undefined ? { date: note.date } : {}),
      });

      landingNotes.push({
        title: note.title || stem,
        path: notePath,
        date: note.date,
        recordPath: recordRelPath,
        content: note.rawContent,
        publicSessions: publicSessions.length,
      });
    }

    assertSeedRows(rows);
    const chunkBytes = encodeUtf8(JSON.stringify(rows));
    const chunkSha = await sha256HexAsync(chunkBytes);
    const chunkRelPath = `chunks/${chunkId}.${chunkSha.slice(0, 8)}.json`;
    await tree.write(`${artifactPrefix}${chunkRelPath}`, chunkBytes);

    manifestChunks.push({
      id: chunkId,
      path: chunkRelPath,
      sha256: chunkSha,
      bytes: chunkBytes.byteLength,
      count: rows.length,
      kind: 'notes',
    });
    totalNotes += rows.length;

    if (options.promoteGlobalOverrides === true) {
      await promoteReferencedOverridesToNotebook(storage, {
        notebookId: `notebook/${notebookSlug}`,
        effortSlugs: nbReferencedEfforts,
        equipmentSlugs: nbReferencedEquipment,
        tagSlugs: nbReferencedTags,
      });
    }

    const rawNbOverrides = (
      await listScopedPropertyOverrides(storage, { notebookId: `notebook/${notebookSlug}` })
    ).filter((ov) => ov.seedOrigin !== 'seed');
    rawNbOverrides.sort((a, b) =>
      a.kind !== b.kind ? (a.kind < b.kind ? -1 : 1) : a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0,
    );
    const nbOverrideEntries: NotebookOverrideEntry[] = [];
    const overrideCounts: Partial<Record<OverridePropertyKind, number>> = {};
    for (const ov of rawNbOverrides) {
      overrideCounts[ov.kind] = (overrideCounts[ov.kind] ?? 0) + 1;
      nbOverrideEntries.push({
        kind: ov.kind,
        slug: ov.slug,
        label: ov.label,
        rawContent: ov.rawContent,
        sha256: await sha256HexAsync(encodeUtf8(ov.rawContent)),
      });
      if (ov.kind === 'effort' && ov.payload) {
        publishedOverrideEffortBySlug.set(ov.slug, {
          eff: ov.payload as unknown as IEffort,
          md: ov.rawContent,
        });
      } else if (ov.kind === 'equipment' && ov.payload) {
        publishedOverrideEquipBySlug.set(ov.slug, {
          eq: ov.payload as unknown as IEquipment,
          md: ov.rawContent,
        });
      }
    }

    const indexPath = `indexes/notebooks/${chunkId}.json`;
    const summary: NotebookIndexSummary = {
      notebookId: chunkId,
      label: group.label,
      category: notebookSlugForChunkId(chunkId),
      indexPath,
      version: nextVersion,
      commit: '',
      updatedAt: builtAt,
      builtAt,
      sha256: chunkSha,
      bytes: chunkBytes.byteLength,
      count: rows.length,
      ...(nbOverrideEntries.length > 0
        ? { overrideCount: nbOverrideEntries.length, overrideCounts }
        : {}),
    };
    const notebookIndex: NotebookIndex = {
      ...summary,
      records,
      ...(nbOverrideEntries.length > 0 ? { overrides: nbOverrideEntries } : {}),
    };
    assertNotebookIndex(notebookIndex);
    await tree.write(`${artifactPrefix}${indexPath}`, encodeUtf8(JSON.stringify(notebookIndex, null, 2) + '\n'));
    manifestNotebooks.push(summary);
    landingNotebooks.push({
      id: chunkId,
      label: group.label,
      notes: landingNotes,
    });
  }

  // Emit referenced user-authored and notebook-scoped Effort & Equipment Property Notes
  // Strictly scoped to published Notebooks (never leaking private notebook overrides).
  const publishedSlugsSet = new Set(sortedSlugs);
  const isOwnerScopedToPublished = (ownerNoteId?: string): boolean => {
    if (!ownerNoteId || !ownerNoteId.startsWith('override/')) return true;
    const nbSlug = ownerNoteId.slice('override/'.length).split('/')[0];
    return Boolean(nbSlug && publishedSlugsSet.has(nbSlug));
  };

  const userEffortMap = new Map<string, { eff: IEffort; md: string }>();
  for (const e of state.efforts) {
    if (
      e.registrySource !== 'bundled' &&
      referencedUserEfforts.has(e.slug) &&
      isOwnerScopedToPublished(e.ownerNoteId)
    ) {
      const owner = e.ownerNoteId ? state.notesById.get(e.ownerNoteId) : undefined;
      userEffortMap.set(e.slug, { eff: e, md: owner?.rawContent ?? effortToMarkdown(e) });
    }
  }
  for (const [slug, ov] of publishedOverrideEffortBySlug.entries()) {
    userEffortMap.set(slug, ov);
  }

  if (userEffortMap.size > 0) {
    const effortRows: SeedRow[] = [];
    for (const { eff, md } of [...userEffortMap.values()].sort((a, b) => (a.eff.slug < b.eff.slug ? -1 : 1))) {
      const effPath = `markdown/efforts/${eff.slug}.md`;
      await tree.write(effPath, encodeUtf8(md));
      const { row } = await compileSeedRowForNote({
        notePath: effPath,
        content: md,
        title: eff.label,
        createdAt: 0,
        sourceId: 'efforts',
        publicSessions: [],
        eventsBySession: state.eventsBySession,
        revisionsByKey: state.revisionsByKey,
        referenceIndex,
      });
      effortRows.push(row);
    }
    assertSeedRows(effortRows);
    const bytes = encodeUtf8(JSON.stringify(effortRows));
    const sha = await sha256HexAsync(bytes);
    const rel = `chunks/${EFFORTS_CHUNK_ID}.${sha.slice(0, 8)}.json`;
    await tree.write(`${artifactPrefix}${rel}`, bytes);
    manifestChunks.push({ id: EFFORTS_CHUNK_ID, path: rel, sha256: sha, bytes: bytes.byteLength, count: effortRows.length });
  }

  const userEquipMap = new Map<string, { eq: IEquipment; md: string }>();
  for (const eq of state.equipment) {
    if (
      eq.registrySource !== 'bundled' &&
      referencedUserEquipment.has(eq.slug) &&
      isOwnerScopedToPublished(eq.ownerNoteId)
    ) {
      const owner = eq.ownerNoteId ? state.notesById.get(eq.ownerNoteId) : undefined;
      userEquipMap.set(eq.slug, { eq, md: owner?.rawContent ?? equipmentToMarkdown(eq) });
    }
  }
  for (const [slug, ov] of publishedOverrideEquipBySlug.entries()) {
    userEquipMap.set(slug, ov);
  }

  if (userEquipMap.size > 0) {
    const eqRows: SeedRow[] = [];
    for (const { eq, md } of [...userEquipMap.values()].sort((a, b) => (a.eq.slug < b.eq.slug ? -1 : 1))) {
      const eqPath = `markdown/equipment/${eq.slug}.md`;
      await tree.write(eqPath, encodeUtf8(md));
      const { row } = await compileSeedRowForNote({
        notePath: eqPath,
        content: md,
        title: eq.label,
        createdAt: 0,
        sourceId: 'equipment',
        publicSessions: [],
        eventsBySession: state.eventsBySession,
        revisionsByKey: state.revisionsByKey,
        referenceIndex,
      });
      eqRows.push(row);
    }
    assertSeedRows(eqRows);
    const bytes = encodeUtf8(JSON.stringify(eqRows));
    const sha = await sha256HexAsync(bytes);
    const rel = `chunks/${EQUIPMENT_CHUNK_ID}.${sha.slice(0, 8)}.json`;
    await tree.write(`${artifactPrefix}${rel}`, bytes);
    manifestChunks.push({ id: EQUIPMENT_CHUNK_ID, path: rel, sha256: sha, bytes: bytes.byteLength, count: eqRows.length });
  }

  const safeRepoUrl =
    options.repositoryUrl && /^https:\/\//.test(options.repositoryUrl)
      ? options.repositoryUrl
      : undefined;

  const feedName = options.name ?? 'My Published Feed';
  const manifest: SeedManifest = {
    name: feedName,
    ...(options.description ? { description: options.description } : {}),
    ...(safeRepoUrl ? { repositoryUrl: safeRepoUrl } : {}),
    schema: SEED_SCHEMA,
    version: nextVersion,
    versionLabel: `v${nextVersion}`,
    commit: '',
    builtAt,
    chunks: manifestChunks,
    notebooks: manifestNotebooks,
  };
  assertSeedManifest(manifest);

  const totalMs = Math.max(1, Date.now() - t0);
  const landingHtml = renderFeedLandingHtml({
    manifest,
    totalMs,
    passMs: { scan: 0, blockIndex: 0, parseGate: 0, blockEfforts: 0, write: totalMs },
    fileCount: totalNotes,
    notebooks: landingNotebooks,
  });
  await tree.write(`${artifactPrefix}index.html`, encodeUtf8(landingHtml));

  if (layout === 'repository') {
    if (!(await tree.stat('package.json'))) {
      await tree.write('package.json', encodeUtf8(repoPackageJson(feedName, options.description, safeRepoUrl)));
    }
    if (!(await tree.stat('.github/workflows/publish-feed.yml'))) {
      await tree.write('.github/workflows/publish-feed.yml', encodeUtf8(repoWorkflowYaml()));
    }
    if (!(await tree.stat('README.md'))) {
      const readmeNotebooks = manifestNotebooks.map((nb) => ({
        slug: notebookSlugForChunkId(nb.notebookId) ?? nb.notebookId,
        label: nb.label,
        count: nb.count,
      }));
      await tree.write(
        'README.md',
        encodeUtf8(
          repoReadmeMarkdown(
            feedName,
            options.description,
            safeRepoUrl,
            readmeNotebooks,
            totalNotes,
            totalPublicSessions,
          ),
        ),
      );
    }
  }

  // Manifest-last commit ordering: readers always see complete chunks/indexes once manifest.json lands.
  const manifestBytes = encodeUtf8(JSON.stringify(manifest, null, 2) + '\n');
  const manifestSha256 = await sha256HexAsync(manifestBytes);
  await tree.write(`${artifactPrefix}manifest.json`, manifestBytes);

  const report: PublishFeedReport = {
    manifest,
    notebooks: sortedSlugs,
    totalNotes,
    totalPublicSessions,
    manifestSha256,
  };

  const shouldCheckpoint = options.recordCheckpoint ?? (layout === 'feed' && !options.notebookSlug);
  if (shouldCheckpoint) {
    options.signal?.throwIfAborted();
    await recordPublishedFeedCheckpoint(storage, report);
  }

  return report;
}

/**
 * Compare current public Notebooks & public Sessions in `storage` against the last
 * published snapshot (`currentTree` or stored `publish:local-feed` checkpoint)
 * to surface "Unpublished changes" without mutating storage.
 */
export async function checkUnpublishedFeedChanges(
  storage: IStorage,
  currentTree?: FeedTreeReader,
  options: PublishFeedOptions = {},
): Promise<UnpublishedFeedStatus> {
  const state = await collectPublicStorageState(storage, options);
  const publicNotebooks = state.notebooks.size;
  let publicNotes = 0;
  let publicSessions = 0;
  for (const nb of state.notebooks.values()) {
    publicNotes += nb.notes.length;
    for (const n of nb.notes) {
      publicSessions += (state.publicSessionsByNote.get(n.id) ?? []).length;
    }
  }

  let priorChunkShas: Record<string, string> | undefined = state.storedCheckpoint?.chunkShas;
  let publishedVersion: number | null = state.storedCheckpoint?.version ?? null;
  let builtAt: string | null = state.storedCheckpoint?.builtAt ?? null;
  const lastExportedAt: string | null =
    state.storedCheckpoint?.lastExportedAt ?? state.storedCheckpoint?.builtAt ?? null;
  const manifestSha256: string | null = state.storedCheckpoint?.manifestSha256 ?? null;
  const targetKind: PublishTargetKind | undefined = state.storedCheckpoint?.targetKind;

  if (currentTree) {
    try {
      const raw = decodeUtf8(await currentTree.read('manifest.json'));
      const parsed = assertSeedManifest(JSON.parse(raw));
      publishedVersion = parsed.version;
      builtAt = parsed.builtAt;
      priorChunkShas = {};
      for (const c of parsed.chunks) priorChunkShas[c.id] = c.sha256;
    } catch {
      // No live manifest in tree yet
    }
  }

  const checkpointMeta = {
    lastExportedAt: lastExportedAt ?? builtAt,
    manifestSha256,
    ...(targetKind ? { targetKind } : {}),
  };

  if (publicNotebooks === 0) {
    const hadPrior = priorChunkShas !== undefined && Object.keys(priorChunkShas).length > 0;
    return {
      hasPublicContent: false,
      publishedVersion,
      builtAt,
      ...checkpointMeta,
      dirty: hadPrior,
      publicNotebooks: 0,
      publicNotes: 0,
      publicSessions: 0,
      changes: hadPrior
        ? Object.keys(priorChunkShas!).map((id) => ({ notebookId: id, status: 'removed' as const }))
        : [],
    };
  }

  const scratch = new MemoryFeedTree();
  const checkLayout =
    options.layout ?? (targetKind === 'github-zip' && !currentTree ? 'repository' : 'feed');
  const compiled = await publishFeedFromStorage(storage, scratch, {
    ...options,
    layout: checkLayout,
    version: publishedVersion ?? 1,
    builtAt: builtAt ?? '1970-01-01T00:00:00.000Z',
    recordCheckpoint: false,
  });

  if (!priorChunkShas) {
    return {
      hasPublicContent: true,
      publishedVersion: null,
      builtAt: null,
      ...checkpointMeta,
      dirty: true,
      publicNotebooks,
      publicNotes,
      publicSessions,
      changes: compiled.manifest.chunks.map((c) => ({ notebookId: c.id, status: 'added' as const })),
    };
  }

  const changes: Array<{ notebookId: string; status: 'added' | 'modified' | 'removed' }> = [];
  const nextIds = new Set<string>();
  for (const c of compiled.manifest.chunks) {
    nextIds.add(c.id);
    if (!(c.id in priorChunkShas)) {
      changes.push({ notebookId: c.id, status: 'added' });
    } else if (priorChunkShas[c.id] !== c.sha256) {
      changes.push({ notebookId: c.id, status: 'modified' });
    }
  }
  for (const oldId of Object.keys(priorChunkShas)) {
    if (!nextIds.has(oldId)) {
      changes.push({ notebookId: oldId, status: 'removed' });
    }
  }

  return {
    hasPublicContent: true,
    publishedVersion,
    builtAt,
    ...checkpointMeta,
    dirty: changes.length > 0,
    publicNotebooks,
    publicNotes,
    publicSessions,
    changes,
  };
}
