import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  PageNavDropdown,
  type PageNavLink,
} from '@/components/organisms/layout/PageNavDropdown';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type SectionId = 'sec-warmup' | 'sec-strength' | 'sec-metcon' | 'sec-cooldown';

interface PageNavDropdownWorkbenchArgs {
  activeSectionId: SectionId;
  showRunButtons: boolean;
  showResultBadges: boolean;
  showTimestamps: boolean;
}

function PageNavDropdownHarness({
  activeSectionId: controlledActive,
  showRunButtons,
  showResultBadges,
  showTimestamps,
}: PageNavDropdownWorkbenchArgs) {
  const [activeId, setActiveId] = useState<string>(controlledActive);
  const [lastEvent, setLastEvent] = useState('Idle');

  useEffect(() => {
    setActiveId(controlledActive);
  }, [controlledActive]);

  const links: PageNavLink[] = [
    {
      id: 'sec-warmup',
      label: 'Warmup & Mobility',
      type: 'heading',
      timestamp: showTimestamps ? '07:00' : undefined,
    },
    {
      id: 'sec-strength',
      label: '5x5 Back Squat',
      type: 'log',
      timestamp: showTimestamps ? '07:15' : undefined,
      hasResult: showResultBadges,
      onRun: showRunButtons ? () => setLastEvent('Edit 5x5 Back Squat') : undefined,
      runIcon: 'edit',
    },
    {
      id: 'sec-metcon',
      label: '21-15-9 Fran',
      type: 'time',
      timestamp: showTimestamps ? '07:35' : undefined,
      resultCount: showResultBadges ? 3 : undefined,
      onRun: showRunButtons ? () => setLastEvent('Start 21-15-9 Fran timer') : undefined,
      runIcon: 'play',
    },
    {
      id: 'sec-cooldown',
      label: 'Cooldown Notes',
      type: 'heading',
      timestamp: showTimestamps ? '07:50' : undefined,
      onRun: showRunButtons ? () => setLastEvent('Open Cooldown Notes link') : undefined,
      runIcon: 'link',
    },
  ];

  return (
    <WorkbenchStage
      title="PageNavDropdown"
      description="Compact header section-jump popover supporting headings, timer/log blocks, result counts, and quick run/edit actions."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'Active section', value: activeId, tone: 'primary' },
            { label: 'Last event', value: lastEvent },
          ]}
        />
      }
    >
      <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 px-4 py-2.5">
        <span className="text-xs font-semibold text-foreground">Friday Session Note</span>
        <PageNavDropdown
          links={links}
          activeSectionId={activeId}
          scrollToSection={(id) => {
            setActiveId(id);
            setLastEvent(`Scrolled to ${id}`);
          }}
        />
      </div>
    </WorkbenchStage>
  );
}

const HEADING_LINKS: PageNavLink[] = [
  { id: 'overview', label: 'Overview', type: 'heading' },
  { id: 'protocol', label: 'Protocol', type: 'heading' },
  { id: 'notes', label: 'Coaching Notes', type: 'heading' },
];

const WORKOUT_ACTION_LINKS: PageNavLink[] = [
  { id: 'block-1', label: 'EMOM 10:00', type: 'time', onRun: () => {}, runIcon: 'play' },
  { id: 'block-2', label: 'Strength Log', type: 'log', onRun: () => {}, runIcon: 'edit' },
  { id: 'block-3', label: 'Linked Benchmark', type: 'time', onRun: () => {}, runIcon: 'link' },
];

const COMPLETED_LINKS: PageNavLink[] = [
  { id: 'done-1', label: 'Back Squat 5x5', type: 'log', hasResult: true },
  { id: 'done-2', label: 'Fran 21-15-9', type: 'time', resultCount: 4, onRun: () => {}, runIcon: 'play' },
];

const TIMESTAMPED_LINKS: PageNavLink[] = [
  { id: 'ts-1', label: 'Morning Row', type: 'time', timestamp: '06:30', hasResult: true },
  { id: 'ts-2', label: 'Midday Mobility', type: 'heading', timestamp: '12:15' },
  { id: 'ts-3', label: 'Evening Oly Block', type: 'log', timestamp: '17:45' },
];

const meta: Meta<typeof PageNavDropdown> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/PageNavDropdown',
  component: PageNavDropdown,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<PageNavDropdownWorkbenchArgs> = {
  args: {
    activeSectionId: 'sec-metcon',
    showRunButtons: true,
    showResultBadges: true,
    showTimestamps: false,
  },
  argTypes: {
    activeSectionId: {
      control: 'select',
      options: ['sec-warmup', 'sec-strength', 'sec-metcon', 'sec-cooldown'],
      description: 'Currently active section highlighted in the trigger and popover',
    },
    showRunButtons: {
      control: 'boolean',
      description: 'Renders trailing Play / Edit / Link action buttons on workout rows',
    },
    showResultBadges: {
      control: 'boolean',
      description: 'Displays completed checkmarks and multi-attempt result count badges',
    },
    showTimestamps: {
      control: 'boolean',
      description: 'Prefixes section labels with tabular timestamps',
    },
  },
  render: (args) => <PageNavDropdownHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="PageNavDropdown Variants"
      description="Heading outlines, runnable workout blocks, completed result indicators, and timestamped entries."
      columns={2}
    >
      <MatrixCell label="Headings Outline" meta="type='heading'" align="center">
        <PageNavDropdown
          links={HEADING_LINKS}
          activeSectionId="protocol"
          scrollToSection={() => {}}
        />
      </MatrixCell>

      <MatrixCell label="Actionable Workout Blocks" meta="play · edit · link" align="center">
        <PageNavDropdown
          links={WORKOUT_ACTION_LINKS}
          activeSectionId="block-1"
          scrollToSection={() => {}}
        />
      </MatrixCell>

      <MatrixCell label="Completed Results" meta="hasResult + resultCount" align="center">
        <PageNavDropdown
          links={COMPLETED_LINKS}
          activeSectionId="done-2"
          scrollToSection={() => {}}
        />
      </MatrixCell>

      <MatrixCell label="Timestamped Day Outline" meta="timestamp prefix" align="center">
        <PageNavDropdown
          links={TIMESTAMPED_LINKS}
          activeSectionId="ts-1"
          scrollToSection={() => {}}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};
