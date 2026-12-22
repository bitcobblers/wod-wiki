import { describe, expect, it } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';

import { useLandingRuntime } from './useLandingRuntime';
import { LandingDataPane } from './LandingDataPane';
import { LandingMarkdownPane } from './LandingMarkdownPane';
import { LandingTimerPane } from './LandingTimerPane';
import { desktopClipPath } from './LandingShowcase';

const PHASES = ['markdown', 'timer', 'data'] as const;

describe('LandingShowcase desktop clip-path geometry', () => {
  it('keeps collapsed panes in non-overlapping safe bands', () => {
    const polygons = Object.fromEntries(
      PHASES.map((phase) => [phase, desktopClipPath(phase)]),
    );
    expect(polygons).toEqual({
      markdown: 'polygon(0% 0%, 34% 0%, 32% 100%, 0% 100%)',
      timer: 'polygon(34% 0%, 68% 0%, 66% 100%, 32% 100%)',
      data: 'polygon(68% 0%, 100% 0%, 100% 100%, 66% 100%)',
    });

    for (const phase of PHASES) {
      const nums = (desktopClipPath(phase).match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      expect(nums).toHaveLength(8);
      const [x1, y1, x2, y2, x3, y3, x4, y4] = nums;
      // Polygon corners must hug the vertical edges of the stage.
      expect(y1).toBe(0);
      expect(y2).toBe(0);
      expect(y3).toBe(100);
      expect(y4).toBe(100);
      const topEdge = [x1, x2];
      const bottomEdge = [x4, x3];
      for (const value of [...topEdge, ...bottomEdge]) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(100);
      }
      // 2% slant: top and bottom x values stay within 2 points of each other.
      expect(Math.abs(x1 - x4)).toBeLessThanOrEqual(2);
      expect(Math.abs(x2 - x3)).toBeLessThanOrEqual(2);
    }

    // Guaranteed non-clipped horizontal safe bands per pane.
    const markdownBand = [0, 32];
    const timerBand = [34, 66];
    const dataBand = [68, 100];
    expect(markdownBand[1]).toBeLessThanOrEqual(timerBand[0]);
    expect(timerBand[1]).toBeLessThanOrEqual(dataBand[0]);
  });
});

describe('collapsed desktop safe-band layout classes', () => {
  const baseTimerProps = {
    runtime: null,
    executionStatus: 'idle' as const,
    elapsedTime: 0,
    canStart: true,
    canNext: false,
    isCompleted: false,
    recordCount: 0,
    isExpanded: false,
    isMobile: false,
    onExpand: () => {},
    onInspectData: () => {},
    onStart: () => {},
    onPause: () => {},
    onNext: () => {},
    onReset: () => {},
  };

  it('constrains LandingDataPane collapsed content to the data safe band', () => {
    const html = renderToStaticMarkup(
      <LandingDataPane
        liveOutputs={[]}
        liveEvents={[]}
        compiledStatements={[]}
        rowsRun={null}
        rowsQueryResult={null}
        telemetry={{} as never}
        elapsedTime={0}
        executionStatus="idle"
        canStart
        canNext={false}
        advancePulseCount={0}
        isExpanded={false}
        isMobile={false}
        onExpand={() => {}}
        onStart={() => {}}
        onNext={() => {}}
      />,
    );

    const band = 'ml-[68%]';
    // Idle empty state renders header + empty state inside the shared band.
    expect(html.split(band).length - 1).toBeGreaterThanOrEqual(2);
    expect(html).toContain('w-[32%]');
    expect(html).toContain('pl-3.5');
    expect(html).not.toContain('ml-[70%]');
    expect(html).not.toContain('ml-[69%]');
    expect(html).not.toContain('ml-[67%]');
    expect(html).not.toContain('ml-[68.5%]');
  });

  it('constrains LandingTimerPane collapsed content to the timer safe band', () => {
    const html = renderToStaticMarkup(<LandingTimerPane {...baseTimerProps} />);

    expect(html).toContain('ml-[34%] w-[32%]');
    expect(html).not.toContain('ml-[36%]');
    expect(html).not.toContain('w-[33.5%]');
    expect(html).not.toContain('mx-auto');
  });

  it('constrains LandingMarkdownPane collapsed content to the markdown safe band', () => {
    const html = renderToStaticMarkup(
      <LandingMarkdownPane
        doc={'```wod\n3 rounds\n  400m Run\n```'}
        onDocChange={() => {}}
        activeDocLines={[]}
        statementCount={1}
        parseError={null}
        isExpanded={false}
        isMobile={false}
        onExpand={() => {}}
        onViewCreated={() => {}}
        theme="dark"
        tweakLabel="Swap Distance"
        canTweak={false}
        onQuickTweak={() => {}}
      />,
    );

    expect(html).toContain('w-[32%] pr-3');
    expect(html).toContain('w-[32%]');
    expect(html).not.toContain('w-[35%]');
    expect(html).not.toContain('pr-5');
  });
});

describe('collapsed desktop timer CTA hierarchy and status pill', () => {
  const baseTimerProps = {
    runtime: null,
    executionStatus: 'idle' as const,
    elapsedTime: 0,
    canStart: true,
    canNext: false,
    isCompleted: false,
    recordCount: 0,
    isExpanded: false,
    isMobile: false,
    onExpand: () => {},
    onInspectData: () => {},
    onStart: () => {},
    onPause: () => {},
    onNext: () => {},
    onReset: () => {},
  };

  it('demotes Start and Next to outline so the top rail owns the single primary CTA', () => {
    const html = renderToStaticMarkup(<LandingTimerPane {...baseTimerProps} />);

    const playPause = html.match(
      /<button[^>]*data-testid="landing-timer-play-pause"[^>]*>/,
    )?.[0];
    expect(playPause).toBeDefined();
    expect(playPause).toContain('data-variant="outline"');

    const next = html.match(/<button[^>]*data-testid="landing-timer-next"[^>]*>/)?.[0];
    expect(next).toBeDefined();
    expect(next).toContain('data-variant="outline"');

    const reset = html.match(/<button[^>]*data-testid="landing-timer-reset"[^>]*>/)?.[0];
    // Reset stays hidden until the session has started.
    expect(reset).toBeUndefined();
  });

  it('renders the Ready to Start label on an opaque card pill', () => {
    const html = renderToStaticMarkup(<LandingTimerPane {...baseTimerProps} />);

    expect(html).toContain('Ready to Start');
    const pill = html.match(
      /<span class="[^"]*bg-card[^"]*text-foreground[^"]*">[^<]*Ready to Start/,
    );
    expect(pill).not.toBeNull();
    expect(pill?.[0]).toContain('rounded-full');
    expect(pill?.[0]).toContain('border-border/70');
  });
});

describe('revert control icon and disabled contrast', () => {
  it('renders markdown Revert workout changes with Undo2 and >= 3:1 disabled opacity', () => {
    const html = renderToStaticMarkup(
      <LandingMarkdownPane
        doc={'```wod\n3 rounds\n  400m Run\n```'}
        onDocChange={() => {}}
        activeDocLines={[]}
        statementCount={1}
        parseError={null}
        isExpanded
        isMobile={false}
        onExpand={() => {}}
        onViewCreated={() => {}}
        theme="dark"
        tweakLabel="Swap Distance"
        canTweak={false}
        canRevert
        onQuickTweak={() => {}}
        onRevertDoc={() => {}}
      />,
    );

    const revert = html.match(/<button[^>]*aria-label="Revert workout changes"[^>]*>/)?.[0];
    expect(revert).toBeDefined();
    expect(revert).toContain('text-foreground/80');
    expect(revert).toContain('disabled:opacity-60');
    expect(revert).not.toContain('text-muted-foreground');
    expect(revert).not.toContain('disabled:opacity-30');

    // Undo2 svg class name marker differs from RotateCcw's lucide class.
    const undoSvg = html.match(/<svg[^>]*class="lucide lucide-undo2[^"]*"/);
    expect(undoSvg).not.toBeNull();
    const rotateSvg = html.match(/<svg[^>]*class="lucide lucide-rotate-ccw[^"]*"/);
    expect(rotateSvg).toBeNull();
  });
});

describe('WW-316: phantom run on doc edit (landing draft chip)', () => {
  const BASE_DOC = [
    '# Helen Sprint',
    '',
    '```wod',
    '3 rounds',
    '  400m Run',
    '  10 Kettlebell Swings 24kg',
    '  12 Pull-ups',
    '```',
  ].join('\n');
  const TWEAKED_DOC = BASE_DOC.replace('10 Kettlebell Swings', '15 Kettlebell Swings');

  it('applying the 10 → 15 reps tweak without starting the timer never sets isCompleted', async () => {
    const { result, rerender } = renderHook(
      ({ doc }: { doc: string }) => useLandingRuntime(doc, null),
      { initialProps: { doc: BASE_DOC } },
    );

    // The first runtime instantiates immediately on mount.
    await waitFor(() => expect(result.current.runtime).not.toBeNull());

    // Editing the doc (the "10 → 15 reps" chip) changes blockContentKey; the
    // effect cleanup disposes the still-idle runtime during the 220ms debounce.
    rerender({ doc: TWEAKED_DOC });

    // Disposing an idle runtime pops its root block, so the disposed runtime
    // reports 'completed' internally — the hook must never surface it.
    expect(result.current.isCompleted).toBe(false);

    // Let the debounce create the replacement runtime.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(result.current.runtime).not.toBeNull();
    expect(result.current.isCompleted).toBe(false);
    expect(result.current.status).not.toBe('completed');
  });
});
