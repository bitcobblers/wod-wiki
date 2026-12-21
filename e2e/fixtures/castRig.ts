import { spawn, type SpawnOptionsWithoutStdio } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Unified driver + Chromecast dual-surface abstraction for `@cast`-tagged tests.
 *
 * A `CastRig` lets a Playwright test drive the *sender* through `app.page` and
 * the *Chromecast receiver* through the rig in the same test body. Hardware is
 * optional: when neither `CAST_BRIDGE_URL` nor `ADB_SERIAL` is configured (or
 * the device is unreachable) every rig method degrades gracefully — probes
 * return `false` / `null` instead of throwing — so suites can skip cleanly:
 *
 * ```ts
 * test('receiver mirrors the timer @cast', async ({ app }) => {
 *   test.skip(!(await app.cast.isHardwareAvailable()), 'No Chromecast hardware');
 *   await app.cast.launchReceiver();
 *   await app.runtime.startWorkout();
 *   await app.cast.assertReceiverText(/Helen/i);
 * });
 * ```
 *
 * Transport selection (first match wins):
 *  1. `CAST_BRIDGE_URL` — an HTTP bridge co-located with the receiver device
 *     exposing `GET /health`, `POST /receiver/launch`, `POST /send`,
 *     `GET /state`, and `GET /screenshot` (PNG bytes).
 *  2. `ADB_SERIAL` — a USB/ADB-attached Android receiver: `adb exec-out
 *     screencap -p` for screenshots, `uiautomator dump` for receiver text,
 *     `am start` for launching.
 *  3. Neither — hardware is unavailable; everything degrades to `null`.
 */
export interface CastRigOptions {
  /** HTTP bridge base URL (env `CAST_BRIDGE_URL`). */
  bridgeUrl?: string;
  /** Receiver device host used when launching (env `CAST_DEVICE_HOST`). */
  deviceHost?: string;
  /** ADB serial of an attached Android receiver (env `ADB_SERIAL`). */
  adbSerial?: string;
}

/** One observed receiver-state snapshot (bridge JSON or ADB UI dump text). */
export interface CastReceiverSnapshot {
  /** Flattened visible text of the receiver surface. */
  text: string;
  /** Transport that produced the snapshot. */
  source: 'bridge' | 'adb';
  /** Parsed JSON body when the snapshot came from the bridge. */
  json?: unknown;
  /** Epoch ms when the snapshot was captured. */
  capturedAt: number;
}

const DEFAULT_POLL_INTERVAL_MS = 250;
const DEFAULT_PROBE_TIMEOUT_MS = 2_000;
const UI_DUMP_DEVICE_PATH = '/sdcard/window_dump.xml';

function spawnBuffer(command: string, args: string[], options?: SpawnOptionsWithoutStdio): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, options);
    const chunks: Buffer[] = [];
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(`${command} ${args.join(' ')} exited ${code}${stderr ? `: ${stderr.trim()}` : ''}`));
    });
  });
}

/** Flatten every string reachable in a JSON value (used for text probes). */
function flattenJsonStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) flattenJsonStrings(item, out);
  else if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) flattenJsonStrings(item, out);
  }
  return out;
}

function extractAdbDumpText(xml: string): string {
  const texts: string[] = [];
  for (const match of xml.matchAll(/\btext="([^"]*)"/g)) {
    const decoded = match[1]!
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .trim();
    if (decoded) texts.push(decoded);
  }
  return texts.join('\n');
}

export class CastRig {
  readonly bridgeUrl?: string;
  readonly deviceHost?: string;
  readonly adbSerial?: string;

  private availabilityProbe: Promise<boolean> | null = null;
  private lastSnapshot: CastReceiverSnapshot | null = null;

  constructor(options: CastRigOptions = {}) {
    this.bridgeUrl = options.bridgeUrl?.replace(/\/+$/, '') || undefined;
    this.deviceHost = options.deviceHost || undefined;
    this.adbSerial = options.adbSerial || undefined;
  }

  /** Build a rig from `CAST_BRIDGE_URL` / `CAST_DEVICE_HOST` / `ADB_SERIAL`. */
  static fromEnv(env: NodeJS.ProcessEnv = process.env): CastRig {
    return new CastRig({
      bridgeUrl: env.CAST_BRIDGE_URL?.trim() || undefined,
      deviceHost: env.CAST_DEVICE_HOST?.trim() || undefined,
      adbSerial: env.ADB_SERIAL?.trim() || undefined,
    });
  }

  /** True when any transport is configured (regardless of reachability). */
  get configured(): boolean {
    return Boolean(this.bridgeUrl || this.adbSerial);
  }

  /** Latest receiver snapshot observed by `waitForState`, if any. */
  get receiverSnapshot(): CastReceiverSnapshot | null {
    return this.lastSnapshot;
  }

  /**
   * Probe the configured transport. Cached after the first call; returns
   * `false` (never throws) when no transport is configured or unreachable.
   */
  isHardwareAvailable(): Promise<boolean> {
    if (!this.configured) return Promise.resolve(false);
    this.availabilityProbe ??= this.probe().catch(() => false);
    return this.availabilityProbe;
  }

  private async probe(): Promise<boolean> {
    if (this.bridgeUrl) {
      const response = await fetch(`${this.bridgeUrl}/health`, {
        signal: AbortSignal.timeout(DEFAULT_PROBE_TIMEOUT_MS),
      });
      return response.ok;
    }
    const devices = await spawnBuffer('adb', ['devices'], { timeout: DEFAULT_PROBE_TIMEOUT_MS });
    const lines = devices.toString('utf8').split(/\r?\n/).slice(1);
    for (const line of lines) {
      const [serial, status] = line.trim().split(/\s+/);
      if (this.adbSerial && serial !== this.adbSerial) continue;
      if (status === 'device') return true;
    }
    return false;
  }

  /**
   * Launch the receiver app: `POST {bridge}/receiver/launch` when bridged,
   * otherwise `adb shell am start` with the receiver host as the VIEW target.
   * Returns `false`/`null` gracefully when hardware is unavailable.
   */
  async launchReceiver(appId?: string): Promise<boolean | null> {
    if (!(await this.isHardwareAvailable())) return null;

    if (this.bridgeUrl) {
      const response = await fetch(`${this.bridgeUrl}/receiver/launch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ appId, deviceHost: this.deviceHost }),
        signal: AbortSignal.timeout(DEFAULT_PROBE_TIMEOUT_MS),
      });
      return response.ok;
    }

    const target = this.deviceHost ? `https://${this.deviceHost}/receiver` : 'https://wod.wiki/receiver';
    const args = this.adbSerial ? ['-s', this.adbSerial] : [];
    await spawnBuffer('adb', [...args, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', target], {
      timeout: DEFAULT_PROBE_TIMEOUT_MS,
    });
    return true;
  }

  /**
   * Send a protocol payload to the receiver: `POST {bridge}/send` when
   * bridged; `null` over plain ADB (message injection needs the bridge).
   */
  async send(payload: unknown): Promise<boolean | null> {
    if (!(await this.isHardwareAvailable())) return null;
    if (!this.bridgeUrl) return null;

    const response = await fetch(`${this.bridgeUrl}/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(DEFAULT_PROBE_TIMEOUT_MS),
    });
    return response.ok;
  }

  private async captureSnapshot(): Promise<CastReceiverSnapshot | null> {
    if (this.bridgeUrl) {
      const response = await fetch(`${this.bridgeUrl}/state`, {
        signal: AbortSignal.timeout(DEFAULT_PROBE_TIMEOUT_MS),
      });
      if (!response.ok) return null;
      const json: unknown = await response.json();
      return {
        text: flattenJsonStrings(json).join('\n'),
        source: 'bridge',
        json,
        capturedAt: Date.now(),
      };
    }

    const args = this.adbSerial ? ['-s', this.adbSerial] : [];
    await spawnBuffer('adb', [...args, 'shell', 'uiautomator', 'dump', UI_DUMP_DEVICE_PATH], {
      timeout: DEFAULT_PROBE_TIMEOUT_MS,
    });
    const xml = await spawnBuffer('adb', [...args, 'shell', 'cat', UI_DUMP_DEVICE_PATH], {
      timeout: DEFAULT_PROBE_TIMEOUT_MS,
    });
    const text = extractAdbDumpText(xml.toString('utf8'));
    return { text, source: 'adb', capturedAt: Date.now() };
  }

  /**
   * Poll the receiver until `predicate(snapshot)` holds. Resolves with the
   * satisfying snapshot, or `null` on timeout / unavailable hardware.
   */
  async waitForState(
    predicate: (snapshot: CastReceiverSnapshot) => boolean,
    timeoutMs = 5_000,
  ): Promise<CastReceiverSnapshot | null> {
    if (!(await this.isHardwareAvailable())) return null;

    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const snapshot = await this.captureSnapshot().catch(() => null);
      if (snapshot) {
        this.lastSnapshot = snapshot;
        if (predicate(snapshot)) return snapshot;
      }
      if (Date.now() >= deadline) return null;
      await new Promise((resolve) => setTimeout(resolve, DEFAULT_POLL_INTERVAL_MS));
    }
  }

  /**
   * Capture a receiver screenshot: `adb exec-out screencap -p` over ADB or
   * `GET {bridge}/screenshot` (PNG bytes) when bridged. Returns the written
   * path, or `null` when hardware is unavailable / the capture fails.
   */
  async captureScreenshot(outPath: string): Promise<string | null> {
    if (!(await this.isHardwareAvailable())) return null;

    try {
      let png: Buffer;
      if (this.bridgeUrl) {
        const response = await fetch(`${this.bridgeUrl}/screenshot`, {
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) return null;
        png = Buffer.from(await response.arrayBuffer());
      } else {
        const args = this.adbSerial ? ['-s', this.adbSerial] : [];
        png = await spawnBuffer('adb', [...args, 'exec-out', 'screencap', '-p'], { timeout: 10_000 });
      }
      if (png.length === 0) return null;
      mkdirSync(dirname(outPath), { recursive: true });
      const { writeFileSync } = await import('node:fs');
      writeFileSync(outPath, png);
      return outPath;
    } catch {
      return null;
    }
  }

  /**
   * Assert the receiver surface currently shows text matching `pattern`.
   * Throws (with the last observed snapshot text) when hardware is missing
   * or the pattern never appears within `timeoutMs`.
   */
  async assertReceiverText(pattern: RegExp | string, timeoutMs = 5_000): Promise<CastReceiverSnapshot> {
    if (!(await this.isHardwareAvailable())) {
      throw new Error(
        'CastRig.assertReceiverText: no Chromecast hardware available (set CAST_BRIDGE_URL or ADB_SERIAL); guard with test.skip(!(await app.cast.isHardwareAvailable()))',
      );
    }
    const matcher = typeof pattern === 'string' ? (text: string) => text.includes(pattern) : (text: string) => pattern.test(text);
    const snapshot = await this.waitForState((s) => matcher(s.text), timeoutMs);
    if (!snapshot) {
      const seen = this.lastSnapshot?.text ?? '<no snapshot captured>';
      throw new Error(`CastRig.assertReceiverText: pattern ${pattern} not found on receiver within ${timeoutMs}ms.\nLast receiver text:\n${seen}`);
    }
    return snapshot;
  }
}

/** Convenience factory used by the `PlaygroundTestActor` fixture. */
export function createCastRig(page: unknown, env: NodeJS.ProcessEnv = process.env): CastRig {
  void page; // Kept for signature symmetry with other fixture factories.
  return CastRig.fromEnv(env);
}
