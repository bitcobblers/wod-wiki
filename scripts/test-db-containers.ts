#!/usr/bin/env bun
/**
 * Ephemeral Testcontainers runner for PostgreSQL and remote libSQL (`sqld`).
 *
 * Spins up isolated containers with random host ports and drives:
 *   1. `packages/storage/tests/sql-conformance-check.ts`
 *   2. `apps/api/check.ts`
 *   3. `packages/tools/tests/cli-extension-check.ts`
 *
 * Usage:
 *   bun scripts/test-db-containers.ts [--only postgres|libsql] [--skip-api] [--skip-cli] [--no-build]
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { GenericContainer, Wait } from 'testcontainers';

type Target = 'postgres' | 'libsql';

interface CliOptions {
  targets: Set<Target>;
  skipApi: boolean;
  skipCli: boolean;
  noBuild: boolean;
  help: boolean;
}

const ROOT = resolve(import.meta.dir, '..');
const POSTGRES_IMAGE = process.env.WOD_TEST_POSTGRES_IMAGE || 'postgres:16-alpine';
const LIBSQL_IMAGE = process.env.WOD_TEST_LIBSQL_IMAGE || 'ghcr.io/tursodatabase/libsql-server:latest';

function printUsage(): void {
  console.log(`Usage: bun scripts/test-db-containers.ts [options]

Options:
  --only <postgres|libsql>  Run only the specified backend (repeatable; defaults to both)
  --skip-api                Skip apps/api/check.ts
  --skip-cli                Skip packages/tools/tests/cli-extension-check.ts
  --no-build                Skip automatic package/CLI asset build checks
  -h, --help                Show this help message and exit

Environment overrides:
  WOD_TEST_POSTGRES_IMAGE   Postgres container image (default: ${POSTGRES_IMAGE})
  WOD_TEST_LIBSQL_IMAGE     libSQL container image (default: ${LIBSQL_IMAGE})`);
}

function parseArgs(argv: string[]): CliOptions {
  const targets = new Set<Target>();
  let skipApi = false;
  let skipCli = false;
  let noBuild = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      help = true;
    } else if (arg === '--skip-api') {
      skipApi = true;
    } else if (arg === '--skip-cli') {
      skipCli = true;
    } else if (arg === '--no-build') {
      noBuild = true;
    } else if (arg === '--only') {
      const next = argv[++i];
      if (next !== 'postgres' && next !== 'libsql') {
        throw new Error(`Invalid --only value '${next ?? ''}' (expected 'postgres' or 'libsql')`);
      }
      targets.add(next);
    } else if (arg.startsWith('--only=')) {
      const value = arg.slice('--only='.length);
      if (value !== 'postgres' && value !== 'libsql') {
        throw new Error(`Invalid --only value '${value}' (expected 'postgres' or 'libsql')`);
      }
      targets.add(value);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (targets.size === 0) {
    targets.add('postgres');
    targets.add('libsql');
  }

  return { targets, skipApi, skipCli, noBuild, help };
}

function runCommand(label: string, cmd: string[], envOverrides: Record<string, string | undefined> = {}): void {
  console.log(`\n==> ${label}`);
  const mergedEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) mergedEnv[key] = value;
  }
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) {
      delete mergedEnv[key];
    } else {
      mergedEnv[key] = value;
    }
  }
  const proc = Bun.spawnSync(cmd, {
    cwd: ROOT,
    env: mergedEnv,
    stdio: ['inherit', 'inherit', 'inherit'],
  });
  if (proc.exitCode !== 0) {
    throw new Error(`${label} failed with exit code ${proc.exitCode}`);
  }
}

function ensureBuilt(options: CliOptions): void {
  if (options.noBuild) return;
  if ((!options.skipApi || !options.skipCli) && !existsSync(resolve(ROOT, 'packages/storage/dist/index.mjs'))) {
    runCommand('Build workspace packages (missing packages/storage/dist/index.mjs)', ['bun', 'run', 'build:packages']);
  }
  if (!options.skipCli && !existsSync(resolve(ROOT, 'packages/tools/dist/web/index.html'))) {
    runCommand('Build CLI web assets (missing packages/tools/dist/web/index.html)', ['bun', 'run', 'build:cli:assets']);
  }
}

const activeContainers = new Set<{ stop: () => Promise<unknown> }>();

async function stopActiveContainers(): Promise<void> {
  const running = [...activeContainers];
  activeContainers.clear();
  await Promise.allSettled(running.map((c) => c.stop()));
}

function installSignalHandlers(): void {
  const onSignal = (signal: NodeJS.Signals) => {
    console.error(`\n[test-db-containers] Caught ${signal}; stopping active containers...`);
    void stopActiveContainers().finally(() => process.exit(signal === 'SIGINT' ? 130 : 143));
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
}

function formatContainerStartError(target: Target, err: unknown): Error {
  const detail = err instanceof Error ? err.message : String(err);
  const dockerUnavailable = /docker daemon|container runtime|enoent|econnrefused|permission denied|socket/i.test(detail);
  if (dockerUnavailable) {
    return new Error(
      `Failed to start ${target} container (${detail}).\n`
        + 'Ensure Docker (or a compatible Testcontainers runtime) is installed and running.\n'
        + 'Alternatively, run checks directly against an existing database:\n'
        + '  DB_DRIVER=postgres DATABASE_URL=postgres://... WOD_CHECK_ALLOW_REMOTE=1 bun run check:sql-conformance\n'
        + '  DB_DRIVER=postgres DATABASE_URL=postgres://... WOD_CHECK_ALLOW_REMOTE=1 bun run check:server',
    );
  }
  return new Error(`Failed to start ${target} container: ${detail}`);
}

async function runPostgresLeg(options: CliOptions): Promise<void> {
  console.log(`\n==> Starting PostgreSQL container (${POSTGRES_IMAGE})`);
  let container;
  try {
    container = await new PostgreSqlContainer(POSTGRES_IMAGE)
      .withDatabase('wodwiki')
      .withUsername('wodwiki')
      .withPassword('wodwiki_test_password')
      .start();
  } catch (err) {
    throw formatContainerStartError('postgres', err);
  }
  activeContainers.add(container);

  try {
    const postgresUrl = container.getConnectionUri();
    runCommand(
      'PostgreSQL: SqlStorage conformance check',
      ['bun', 'packages/storage/tests/sql-conformance-check.ts'],
      { DB_DRIVER: 'postgres', DATABASE_URL: postgresUrl, WOD_CHECK_ALLOW_REMOTE: '1' },
    );

    if (!options.skipApi) {
      runCommand(
        'PostgreSQL: apps/api/check.ts',
        ['bun', 'apps/api/check.ts'],
        { DB_DRIVER: 'postgres', DATABASE_URL: postgresUrl, WOD_CHECK_ALLOW_REMOTE: '1' },
      );
    }

    if (!options.skipCli) {
      runCommand(
        'PostgreSQL: cli-extension-check.ts',
        ['bun', 'packages/tools/tests/cli-extension-check.ts'],
        { WOD_CLI_CHECK_POSTGRES_URL: postgresUrl, WOD_CLI_CHECK_TURSO_URL: undefined },
      );
    }
  } finally {
    activeContainers.delete(container);
    await container.stop();
  }
}

async function runLibsqlLeg(options: CliOptions): Promise<void> {
  console.log(`\n==> Starting libSQL (sqld) container (${LIBSQL_IMAGE})`);
  let container;
  try {
    container = await new GenericContainer(LIBSQL_IMAGE)
      .withEnvironment({ SQLD_NODE: 'primary' })
      .withExposedPorts(8080)
      .withWaitStrategy(Wait.forHttp('/health', 8080))
      .start();
  } catch (err) {
    throw formatContainerStartError('libsql', err);
  }
  activeContainers.add(container);

  try {
    const rawHost = container.getHost();
    const host = rawHost === 'localhost' ? '127.0.0.1' : rawHost;
    const libsqlUrl = `http://${host}:${container.getMappedPort(8080)}`;

    runCommand(
      'libSQL: SqlStorage conformance check',
      ['bun', 'packages/storage/tests/sql-conformance-check.ts'],
      { DB_DRIVER: 'turso', DATABASE_URL: libsqlUrl, WOD_CHECK_ALLOW_REMOTE: '1' },
    );

    if (!options.skipApi) {
      runCommand(
        'libSQL: apps/api/check.ts',
        ['bun', 'apps/api/check.ts'],
        { DB_DRIVER: 'turso', DATABASE_URL: libsqlUrl, WOD_CHECK_ALLOW_REMOTE: '1' },
      );
    }

    if (!options.skipCli) {
      runCommand(
        'libSQL: cli-extension-check.ts',
        ['bun', 'packages/tools/tests/cli-extension-check.ts'],
        { WOD_CLI_CHECK_TURSO_URL: libsqlUrl, WOD_CLI_CHECK_POSTGRES_URL: undefined },
      );
    }
  } finally {
    activeContainers.delete(container);
    await container.stop();
  }
}

async function main(): Promise<void> {
  let options: CliOptions;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[test-db-containers] ${(err as Error).message}\n`);
    printUsage();
    process.exit(1);
  }

  if (options.help) {
    printUsage();
    return;
  }

  installSignalHandlers();
  ensureBuilt(options);

  const completed: Target[] = [];
  if (options.targets.has('postgres')) {
    await runPostgresLeg(options);
    completed.push('postgres');
  }
  if (options.targets.has('libsql')) {
    await runLibsqlLeg(options);
    completed.push('libsql');
  }

  console.log(`\nPASS: database container verification (${completed.join(', ')}).`);
}

main().catch(async (err) => {
  await stopActiveContainers();
  console.error(`\n[test-db-containers] ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
