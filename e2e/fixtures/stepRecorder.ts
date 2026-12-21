import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test as playwrightTest, type Page, type TestInfo } from '@playwright/test';
import type { CastRig } from './castRig';

/**
 * Step-by-step screenshot recorder for QA journey timelines.
 *
 * `app.step(label, fn)` wraps `test.step(label, fn)` and captures a numbered
 * PNG of the sender page after the step body settles. When Chromecast hardware
 * is attached (`app.cast.isHardwareAvailable()`), a synchronized receiver
 * screenshot is captured alongside it. In fixture teardown the accumulated
 * steps are attached to the test report as `qa-steps-manifest` JSON so
 * `wod-wiki/qa` Pages can render side-by-side step-through timelines:
 *
 * ```json
 * [{ "index": 1, "label": "open journal", "timestamp": "…",
 *    "url": "/journal", "senderScreenshot": "step-01-open-journal.png",
 *    "castScreenshot": "step-01-open-journal.cast.png" }]
 * ```
 */
export interface RecordedStep {
  /** 1-based step order within the test. */
  index: number;
  /** Human-readable label passed to `app.step` / `app.captureStep`. */
  label: string;
  /** ISO-8601 capture timestamp. */
  timestamp: string;
  /** Sender page URL at capture time. */
  url: string;
  /** Sender PNG path relative to the report output dir (when captured). */
  senderScreenshot?: string;
  /** Receiver PNG path relative to the report output dir (when captured). */
  castScreenshot?: string;
}

export interface StepRecorderOptions {
  page: Page;
  testInfo: TestInfo;
  /** Optional cast rig — receiver screenshots are captured when available. */
  cast?: CastRig;
}

const STEP_PREFIX = 'step-';

export class StepRecorder {
  private readonly page: Page;
  private readonly testInfo: TestInfo;
  private readonly cast?: CastRig;
  private readonly steps: RecordedStep[] = [];
  private readonly outputDir: string;
  private manifestAttached = false;

  constructor(options: StepRecorderOptions) {
    this.page = options.page;
    this.testInfo = options.testInfo;
    this.cast = options.cast;
    this.outputDir = resolve(options.testInfo.outputDir, 'qa-steps');
    mkdirSync(this.outputDir, { recursive: true });
  }

  /** Steps recorded so far (read-only copy). */
  get recorded(): readonly RecordedStep[] {
    return [...this.steps];
  }

  private slugify(label: string, index: number): string {
    const slug = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'step';
    return `${STEP_PREFIX}${String(index).padStart(2, '0')}-${slug}`;
  }

  /**
   * Capture a numbered screenshot pair without wrapping a body. Equivalent to
   * `app.step(label, async () => {})` — useful between explicit actions when
   * the timeline boundary is the assertion, not the action.
   */
  async captureStep(label: string): Promise<RecordedStep> {
    const index = this.steps.length + 1;
    const base = this.slugify(label, index);
    const entry: RecordedStep = {
      index,
      label,
      timestamp: new Date().toISOString(),
      url: this.page.url(),
    };

    const senderPath = resolve(this.outputDir, `${base}.png`);
    await this.page.screenshot({ path: senderPath, fullPage: false }).catch(() => {});
    entry.senderScreenshot = `${base}.png`;

    if (this.cast && (await this.cast.isHardwareAvailable())) {
      const castPath = resolve(this.outputDir, `${base}.cast.png`);
      const captured = await this.cast.captureScreenshot(castPath);
      if (captured) entry.castScreenshot = `${base}.cast.png`;
    }

    this.steps.push(entry);
    return entry;
  }

  /**
   * Wrap `test.step(label, fn)`, capturing the numbered sender screenshot
   * (and synchronized receiver screenshot when hardware is attached) after
   * the body settles. The step body's return value is preserved.
   */
  async step<T>(label: string, body: () => Promise<T> | T): Promise<T> {
    return playwrightTest.step(label, async () => {
      const result = await body();
      await this.captureStep(label);
      return result;
    });
  }

  /** Attach the accumulated manifest to the test report (idempotent). */
  attachManifest(): void {
    if (this.manifestAttached) return;
    if (this.steps.length === 0) return;
    this.testInfo.attach('qa-steps-manifest', {
      contentType: 'application/json',
      body: Buffer.from(JSON.stringify(this.steps, null, 2), 'utf8'),
    });
    writeFileSync(resolve(this.outputDir, 'steps-manifest.json'), JSON.stringify(this.steps, null, 2));
    this.manifestAttached = true;
  }
}

/** Convenience factory used by the `PlaygroundTestActor` fixture teardown. */
export function createStepRecorder(options: StepRecorderOptions): StepRecorder {
  return new StepRecorder(options);
}
