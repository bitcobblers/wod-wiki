import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { InMemoryStorage } from '@bitcobblers/wod-wiki-storage';
import { GrantBasedAccessPolicy, ScopedStorage } from '@bitcobblers/wod-wiki-storage/access';
import { SYSTEM_PRINCIPAL_ID, type ActorContext } from '@bitcobblers/wod-wiki-core';
import { generateSeed } from '../src/seedbuild/compiler';
import { importCoreSeedIntoStorage } from '../src/server/seedCore';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function buildTempSeedFixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'wod-seed-core-test-'));
  tempDirs.push(root);
  const mdDir = join(root, 'markdown');
  const outDir = join(root, 'seed-core');
  mkdirSync(join(mdDir, 'efforts'), { recursive: true });
  mkdirSync(join(mdDir, 'equipment'), { recursive: true });
  mkdirSync(join(mdDir, 'canvas', 'guides'), { recursive: true });

  writeFileSync(
    join(mdDir, 'efforts', 'air-squat.md'),
    `---
type: effort
id: effort-bundled-air-squat
slug: air-squat
label: Air Squat
metrics.met: 5.0
discipline: bodyweight
intensityTier: moderate
registrySource: bundled
---

# Air Squat

Bodyweight squat movement.
`,
    'utf8',
  );

  writeFileSync(
    join(mdDir, 'equipment', 'kettlebell.md'),
    `---
type: equipment
id: equipment-bundled-kettlebell
slug: kettlebell
label: Kettlebell
category: free-weights
registrySource: bundled
---

# Kettlebell

Cast-iron kettlebell.
`,
    'utf8',
  );

  writeFileSync(
    join(mdDir, 'canvas', 'guides', 'start.md'),
    `---
type: guide
slug: guide-start
title: Getting Started
---

# Getting Started

\`\`\`wod
10 Air Squats
\`\`\`
`,
    'utf8',
  );

  generateSeed({
    markdownDir: mdDir,
    corpusRoot: root,
    outDir,
  });

  return outDir;
}

describe('importCoreSeedIntoStorage', () => {
  it('imports core seed corpus idempotently under SYSTEM_PRINCIPAL_ID and allows read-only access for authenticated principals', async () => {
    const seedDir = buildTempSeedFixture();

    const raw = new InMemoryStorage();
    const first = await importCoreSeedIntoStorage(raw, { seedDir });
    expect(first.status).toBe('imported');
    expect(first.appliedChunks).toBeGreaterThan(0);
    expect(first.totalNotes).toBeGreaterThan(0);
    expect(first.seededTagTypes).toBeGreaterThan(0);

    // Second run is a fast no-op
    const second = await importCoreSeedIntoStorage(raw, { seedDir });
    expect(second.status).toBe('current');
    expect(second.appliedChunks).toBe(0);

    // Non-default authenticated user sees seeded system content read-only
    const actor: ActorContext = { actorId: 'user:member-1', memberOf: [] };
    const scoped = new ScopedStorage(raw, actor, new GrantBasedAccessPolicy(raw));

    const [notes, efforts, equipment, tagTypes] = await Promise.all([
      scoped.readonly('notes').getAll(),
      scoped.readonly('efforts').getAll(),
      scoped.readonly('equipment').getAll(),
      scoped.readonly('tag_types').getAll(),
    ]);

    expect(notes.length).toBeGreaterThan(0);
    expect(efforts.length).toBeGreaterThan(0);
    expect(equipment.length).toBeGreaterThan(0);
    expect(tagTypes.length).toBeGreaterThan(0);
    expect(notes.every((n) => n.ownerId === SYSTEM_PRINCIPAL_ID || n.seedOrigin === 'seed')).toBe(true);

    // Ordinary user cannot mutate seeded system notes
    const seedNote = notes[0]!;
    await expect(
      scoped.readwrite('notes').put({ ...seedNote, title: 'Tampered' }),
    ).rejects.toThrow();

    // Ordinary user CAN write their own membership record
    await expect(
      scoped.readwrite('memberships').put({
        id: 'user:member-1',
        displayName: 'Member One',
        createdAt: 1000,
      }),
    ).resolves.toBe('user:member-1');

    // Ordinary user CANNOT overwrite another principal's membership
    await expect(
      scoped.readwrite('memberships').put({
        id: 'user:other',
        displayName: 'Hijacked',
        createdAt: 1000,
      }),
    ).rejects.toThrow();
  });
});
