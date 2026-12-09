import {
  publishFeedFromStorage,
  type FeedHeadManifest,
  type SeedManifest,
} from '@bitcobblers/wod-wiki-engine';
import { nodeFs, nodePath, type CliDb } from './db';
import { NodeFsFeedTree } from './nodeFeedTree';
import { writeBuildReport } from '../seedbuild/report';

export interface PublishNotebookOptions {
  notebook?: string;
  outDir: string;
  version?: number;
  name?: string;
  description?: string;
  repositoryUrl?: string;
}

export interface PublishNotebookArtifacts {
  headJson: string | null;
  deltas: string[];
  shardedIndexes: string[];
  versionedRecords: string[];
}

export interface PublishNotebookResult {
  manifest: SeedManifest;
  head?: FeedHeadManifest;
  outDir: string;
  notebooks: string[];
  totalNotes: number;
  totalPublicSessions: number;
  hasHead: boolean;
  hasDeltas: boolean;
  shardedIndexes: boolean;
  versionedRecords: number;
  artifacts: PublishNotebookArtifacts;
}

interface DirentLike {
  name: string;
  isFile(): boolean;
  isDirectory(): boolean;
}

interface FsDirShim {
  existsSync(p: string): boolean;
  readdirSync(p: string, opts: { withFileTypes: true }): DirentLike[];
}

function collectPublishArtifacts(outDir: string): PublishNotebookArtifacts {
  const fs = nodeFs() as unknown as FsDirShim;
  const path = nodePath();
  const headJson = fs.existsSync(path.join(outDir, 'head.json')) ? 'head.json' : null;

  const deltas: string[] = [];
  const deltasDir = path.join(outDir, 'deltas');
  if (fs.existsSync(deltasDir)) {
    for (const slugEntry of fs.readdirSync(deltasDir, { withFileTypes: true })) {
      if (!slugEntry.isDirectory()) continue;
      const slugDir = path.join(deltasDir, slugEntry.name);
      for (const fileEntry of fs.readdirSync(slugDir, { withFileTypes: true })) {
        if (fileEntry.isFile() && fileEntry.name.endsWith('.json')) {
          deltas.push(`deltas/${slugEntry.name}/${fileEntry.name}`);
        }
      }
    }
  }
  deltas.sort();

  const shardedIndexes: string[] = [];
  const indexesDir = path.join(outDir, 'indexes');
  if (fs.existsSync(indexesDir)) {
    for (const entry of fs.readdirSync(indexesDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'notebooks') continue;
      const nbDir = path.join(indexesDir, entry.name);
      for (const fileEntry of fs.readdirSync(nbDir, { withFileTypes: true })) {
        if (
          fileEntry.isFile() &&
          (fileEntry.name === 'meta.json' || /^p\d+\.[0-9a-f]+\.json$/.test(fileEntry.name))
        ) {
          shardedIndexes.push(`indexes/${entry.name}/${fileEntry.name}`);
        }
      }
    }
  }
  shardedIndexes.sort();

  const versionedRecords: string[] = [];
  const recordsDir = path.join(outDir, 'records');
  if (fs.existsSync(recordsDir)) {
    for (const fileEntry of fs.readdirSync(recordsDir, { withFileTypes: true })) {
      if (fileEntry.isFile() && /@v\d+\.json$/.test(fileEntry.name)) {
        versionedRecords.push(`records/${fileEntry.name}`);
      }
    }
  }
  versionedRecords.sort();

  return {
    headJson,
    deltas,
    shardedIndexes,
    versionedRecords,
  };
}

/**
 * Publishes notebook data from the CLI database into a complete seed feed directory:
 * head.json, manifest.json, sharded per-notebook indexes (`indexes/<slug>/meta.json` + `p*.json`),
 * incremental `deltas/<slug>/v*.json`, immutable `records/<uuid>@vN.json`,
 * content-hashed chunk files, authored .md + companion .jsonl (for public sessions),
 * index.html landing page, and report.html.
 */
export async function publishNotebookSeed(
  db: CliDb,
  options: PublishNotebookOptions,
): Promise<PublishNotebookResult> {
  const t0 = Date.now();
  const allNotes = await db.storage.readonly('notes').getAll();
  if (allNotes.length === 0) {
    throw new Error(`[wod publish] No notes found in database ${db.path}`);
  }

  const outDir = nodePath().resolve(process.cwd(), options.outDir);
  const tree = new NodeFsFeedTree(outDir);

  const report = await publishFeedFromStorage(db.storage, tree, {
    layout: 'feed',
    notebookSlug: options.notebook,
    version: options.version,
    name: options.name,
    description: options.description,
    repositoryUrl: options.repositoryUrl,
    includePrivateWhenFiltered: true,
  });

  const elapsed = Math.max(1, Date.now() - t0);
  writeBuildReport(outDir, {
    manifest: report.manifest,
    totalMs: elapsed,
    passMs: { scan: 0, blockIndex: 0, parseGate: 0, blockEfforts: 0, write: elapsed },
    fileCount: report.totalNotes,
    outDir,
  });

  const artifacts = collectPublishArtifacts(outDir);

  return {
    manifest: report.manifest,
    ...(report.head ? { head: report.head } : {}),
    outDir,
    notebooks: report.notebooks,
    totalNotes: report.totalNotes,
    totalPublicSessions: report.totalPublicSessions,
    hasHead: Boolean(artifacts.headJson),
    hasDeltas: artifacts.deltas.length > 0,
    shardedIndexes: artifacts.shardedIndexes.some((p) => p.endsWith('/meta.json')),
    versionedRecords: artifacts.versionedRecords.length,
    artifacts,
  };
}
