export type LandingPhase = 'markdown' | 'timer' | 'data';

interface LandingExample {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
  readonly doc: string;
  readonly tweakFrom: string;
  readonly tweakTo: string;
  readonly tweakLabel: string;
  readonly secondTweakFrom: string;
  readonly secondTweakTo: string;
  readonly secondTweakLabel: string;
}

export const LANDING_EXAMPLES: readonly LandingExample[] = [
  {
    id: 'fran-sprint',
    label: 'Fran Sprint',
    summary: '3 rounds · Thrusters & Pull-ups',
    tweakFrom: '10 Thrusters 95lb',
    tweakTo: '15 Thrusters 95lb',
    tweakLabel: '10 → 15 reps',
    secondTweakFrom: '10 Pull-ups',
    secondTweakTo: '400m Run',
    secondTweakLabel: '→ 400m Run',
    doc: [
      '# Fran Sprint',
      '',
      '```wod',
      '3 rounds',
      '  10 Thrusters 95lb',
      '  10 Pull-ups',
      '```',
      '',
      'Unbroken barbell pace, quick transitions.',
    ].join('\n'),
  },
  {
    id: 'emom-conditioning',
    label: 'EMOM 4:00',
    summary: '4 rounds · 0:45 work / 0:15 rest',
    tweakFrom: '12 Kettlebell Swings 24kg',
    tweakTo: '16 Kettlebell Swings 24kg',
    tweakLabel: '12 → 16 reps',
    secondTweakFrom: '0:15 Rest',
    secondTweakTo: '200m Row',
    secondTweakLabel: '→ 200m Row',
    doc: [
      '# EMOM Conditioning',
      '',
      '```wod',
      '4 rounds',
      '  0:45 12 Kettlebell Swings 24kg',
      '  0:15 Rest',
      '```',
      '',
      'Crisp hip hinge under a countdown clock.',
    ].join('\n'),
  },
  {
    id: 'classic-ladder',
    label: '21-15-9 Ladder',
    summary: 'Rep scheme · Descending couplet',
    tweakFrom: '21-15-9',
    tweakTo: '15-12-9',
    tweakLabel: '21-15-9 → 15-12-9',
    secondTweakFrom: '  Pull-ups',
    secondTweakTo: '  250m Row',
    secondTweakLabel: '→ 250m Row',
    doc: [
      '# 21-15-9 Ladder',
      '',
      '```wod',
      '21-15-9',
      '  Thrusters 43kg',
      '  Pull-ups',
      '```',
      '',
      'Each rep tier compiles into timed steps.',
    ].join('\n'),
  },
];

export interface WalkthroughProgressState {
  readonly hasEditedDoc: boolean;
  readonly hasStartedOrStepped: boolean;
  readonly recordCount: number;
  readonly hasExpandedAny: boolean;
  readonly hasExpandedData: boolean;
}

interface WalkthroughStep {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly targetPhase: LandingPhase;
  readonly actionLabel: string;
  readonly isComplete: (state: WalkthroughProgressState) => boolean;
}

export const WALKTHROUGH_STEPS: readonly WalkthroughStep[] = [
  {
    id: 'plan',
    title: 'Live compile',
    body: 'Edit the fenced Markdown workout on the left or try a rep tweak to recompile executable steps immediately.',
    targetPhase: 'markdown',
    actionLabel: 'Try a rep tweak',
    isComplete: (state) => state.hasEditedDoc || state.hasExpandedAny,
  },
  {
    id: 'start',
    title: 'Start clock',
    body: 'Press Start in the center Timer panel. The active Markdown line highlights while the live timer begins.',
    targetPhase: 'timer',
    actionLabel: 'Start timer',
    isComplete: (state) => state.hasStartedOrStepped,
  },
  {
    id: 'next',
    title: 'Emit records',
    body: 'Advance through movements with Next. Each step closes a timed segment and appends immutable records to Data.',
    targetPhase: 'timer',
    actionLabel: 'Step Next',
    isComplete: (state) => state.recordCount >= 2,
  },
  {
    id: 'expand',
    title: 'Expand phase',
    body: 'Click any slanted slice or pill below (or swipe between phases on mobile) without losing your live clock or records.',
    targetPhase: 'markdown',
    actionLabel: 'Open Plan It',
    isComplete: (state) => state.hasExpandedAny,
  },
  {
    id: 'drilldown',
    title: 'Drill down',
    body: 'Open Drill Down to inspect the live Session Summary, spreadsheet splits, Event Stream, and :session WQL query.',
    targetPhase: 'data',
    actionLabel: 'Open Drill Down',
    isComplete: (state) => state.hasExpandedData && state.recordCount >= 1,
  },
];
