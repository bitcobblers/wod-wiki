/**
 * timerPolarityVisuals — maps `SessionVisualPolarity` to Variant A semantic
 * presentation tokens and renders the shared `<TimerPolarityBadges />` strip.
 */

import React from 'react';
import { Lock } from 'lucide-react';
import { isStructuralContainerEffort, type SessionVisualPolarity } from '@bitcobblers/wod-wiki-engine';

export interface PolarityVisualTokens {
  readonly badgeLabel: string | null;
  readonly badgeClassName: string;
  readonly digitClassName: string;
  readonly containerTintClassName: string;
}

export function resolvePolarityVisuals(
  polarity: SessionVisualPolarity | undefined,
): PolarityVisualTokens {
  switch (polarity) {
    case 'rest':
      return {
        badgeLabel: 'Rest Countdown',
        badgeClassName: 'border border-metric-rest/40 bg-metric-rest/15 text-metric-rest',
        digitClassName: 'text-metric-rest',
        containerTintClassName: 'rounded-2xl bg-metric-rest/10',
      };
    case 'final5':
      return {
        badgeLabel: 'Final 5s',
        badgeClassName: 'border border-destructive/40 bg-destructive/15 text-destructive',
        digitClassName: 'text-destructive',
        containerTintClassName: 'rounded-2xl bg-destructive/10',
      };
    case 'paused':
      return {
        badgeLabel: 'Paused',
        badgeClassName: 'border border-signal-caution/50 bg-signal-caution/20 text-foreground',
        digitClassName: 'text-muted-foreground opacity-80',
        containerTintClassName: 'rounded-2xl bg-signal-caution/10',
      };
    case 'overrun':
      return {
        badgeLabel: 'Complete',
        badgeClassName: 'border border-metric-effort/40 bg-metric-effort/15 text-metric-effort',
        digitClassName: 'text-metric-effort',
        containerTintClassName: 'rounded-2xl bg-metric-effort/10',
      };
    case 'work':
    default:
      return {
        badgeLabel: null,
        badgeClassName: '',
        digitClassName: 'text-foreground',
        containerTintClassName: '',
      };
  }
}

export interface ResolvedTimerHeroLabels {
  readonly heading: string | undefined;
  readonly subLines: readonly string[];
  readonly roundChip: string | undefined;
  readonly badgeRedundant: boolean;
  /** True when heading + subLines are equal-weight peer statements from a grouped set. */
  readonly isPeerGroup: boolean;
}

function normalizeHeroLabel(value?: string | null): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function heroLabelsOverlap(a: string, b: string): boolean {
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

/**
 * Deduplicates hero heading, sub-lines, round chip, and polarity badge so
 * every timer block type (work, rest, rounds, EMOM, AMRAP) follows one
 * consistent hierarchy without doubling up Round or phase text.
 */
export function resolveTimerHeroLabels(input: {
  readonly mainLabel?: string;
  readonly subLabels?: readonly string[];
  readonly subLabel?: string;
  readonly roundLabel?: string;
  readonly badgeLabel?: string | null;
  readonly showRoundChipBand?: boolean;
}): ResolvedTimerHeroLabels {
  const showBand = input.showRoundChipBand ?? true;
  const rawMain = input.mainLabel?.trim() || undefined;
  const rawRound = input.roundLabel?.trim() || undefined;
  const rawSubs = (
    input.subLabels && input.subLabels.length > 0
      ? input.subLabels
      : input.subLabel
        ? [input.subLabel]
        : []
  )
    .map((line) => line.trim())
    .filter(Boolean);

  const roundNorm = normalizeHeroLabel(rawRound);
  const mainNorm = normalizeHeroLabel(rawMain);
  const mainIsRound = Boolean(roundNorm && mainNorm && heroLabelsOverlap(mainNorm, roundNorm));
  const mainIsStructuralContainer = Boolean(
    rawMain &&
      (isStructuralContainerEffort(rawMain) ||
        /^(?:\d{1,2}:)?\d{1,2}:\d{2}\s+(?:amrap|emom|tabata|for[- ]time)\b/i.test(rawMain)),
  );

  const nonRoundSubs = rawSubs.filter((line) => {
    const n = normalizeHeroLabel(line);
    if (roundNorm && showBand && heroLabelsOverlap(n, roundNorm)) return false;
    if (mainNorm && n === mainNorm) return false;
    return true;
  });

  let heading: string | undefined = rawMain;
  let subLines: string[] = nonRoundSubs;
  let roundChip: string | undefined = showBand ? rawRound : undefined;
  let isPeerGroup = false;

  if ((mainIsRound || mainIsStructuralContainer) && nonRoundSubs.length > 0) {
    heading = nonRoundSubs[0];
    subLines = nonRoundSubs.slice(1);
    isPeerGroup = nonRoundSubs.length > 1;
  } else if (showBand && mainIsRound) {
    heading = rawMain;
    roundChip = undefined;
  }

  const headingNorm = normalizeHeroLabel(heading);
  const badgeNorm = normalizeHeroLabel(input.badgeLabel);
  const badgeRedundant = Boolean(
    badgeNorm &&
      headingNorm &&
      (headingNorm.includes(badgeNorm) ||
        (badgeNorm.startsWith('rest') && headingNorm.includes('rest'))),
  );

  return { heading, subLines, roundChip, badgeRedundant, isPeerGroup };
}

export const TimerPolarityBadges: React.FC<{
  readonly polarityVisuals: PolarityVisualTokens;
  readonly isRequiredLockActive?: boolean;
  readonly size?: 'default' | 'tv';
}> = ({ polarityVisuals, isRequiredLockActive, size = 'default' }) => {
  if (!polarityVisuals.badgeLabel && !isRequiredLockActive) return null;
  const isTv = size === 'tv';
  return (
    <div className={`flex flex-wrap items-center justify-center ${isTv ? 'gap-3' : 'gap-1.5'}`}>
      {polarityVisuals.badgeLabel && (
        <span
          className={`rounded-full font-mono font-bold uppercase tracking-wider ${
            isTv ? 'px-4 py-1 text-lg' : 'px-2.5 py-0.5 text-xs'
          } ${polarityVisuals.badgeClassName}`}
        >
          {polarityVisuals.badgeLabel}
        </span>
      )}
      {isRequiredLockActive && (
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border border-signal-caution/40 bg-signal-caution/15 font-mono font-bold uppercase tracking-wider text-foreground ${
            isTv ? 'px-4 py-1 text-lg' : 'px-2.5 py-0.5 text-xs'
          }`}
        >
          <Lock className={isTv ? 'h-4 w-4' : 'h-3 w-3'} aria-hidden="true" />
          Locked
        </span>
      )}
    </div>
  );
};
