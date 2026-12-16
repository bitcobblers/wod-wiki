import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { StickyNavPanel } from '@/panels/page-shells/StickyNavPanel';
import type { INavActivation, NavActionDeps } from '@/nav/navTypes';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface StickyNavPanelWorkbenchArgs {
  variant: 'top-fixed' | 'hero-follow';
  activeSection: 'syntax' | 'timers' | 'metrics' | 'wql';
}

const ACTIVATIONS: INavActivation[] = [
  { id: 'syntax', label: 'Syntax', action: { type: 'scroll', sectionId: 'syntax' } },
  { id: 'timers', label: 'Timers', action: { type: 'scroll', sectionId: 'timers' } },
  { id: 'metrics', label: 'Metrics', action: { type: 'scroll', sectionId: 'metrics' } },
  { id: 'wql', label: 'WQL', action: { type: 'scroll', sectionId: 'wql' } },
];

function noopDeps(onSelect?: (id: string) => void): NavActionDeps {
  return {
    navigate: () => {},
    setQueryParam: () => {},
    scrollToSection: (id) => {
      onSelect?.(id);
    },
  };
}

const meta: Meta = {
  title: '4. Templates/StickyNavPanel',
  component: StickyNavPanel,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'padded',
  },
};

export default meta;

function StickyNavWorkbenchView({ variant, activeSection }: StickyNavPanelWorkbenchArgs) {
  const [selected, setSelected] = useState<string>(activeSection);
  const current = selected || activeSection;
  return (
    <WorkbenchStage
      title="StickyNavPanel"
      description="Horizontal section-pill navigation bar dispatching INavActivation actions."
      maxWidth="lg"
      padding="none"
      footer={
        <StateBar
          items={[
            { label: 'variant', value: variant, tone: 'primary' },
            { label: 'activeSection', value: current },
            { label: 'items', value: ACTIVATIONS.length },
          ]}
        />
      }
    >
      <StickyNavPanel
        activations={ACTIVATIONS}
        activeSection={current}
        variant={variant}
        deps={noopDeps(setSelected)}
      />
      <div className="p-6 text-xs text-muted-foreground">
        Active section anchor: <code className="font-mono text-foreground">#{current}</code>
      </div>
    </WorkbenchStage>
  );
}

export const Workbench: StoryObj<StickyNavPanelWorkbenchArgs> = {
  args: {
    variant: 'top-fixed',
    activeSection: 'syntax',
  },
  argTypes: {
    variant: {
      control: 'inline-radio',
      options: ['top-fixed', 'hero-follow'],
      description: 'Sticky positioning offset preset',
    },
    activeSection: {
      control: 'select',
      options: ['syntax', 'timers', 'metrics', 'wql'],
      description: 'Initially highlighted section pill',
    },
  },
  render: (args) => (
    <StickyNavWorkbenchView
      key={`${args.variant}-${args.activeSection}`}
      {...args}
    />
  ),
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'populatedJournal',
  },
  render: () => (
    <VariantMatrix
      title="StickyNavPanel — Variants"
      description="Compare top-fixed vs hero-follow horizontal pill rails."
      columns={2}
    >
      <MatrixCell label="Top-Fixed" meta="variant='top-fixed'" align="stretch">
        <StickyNavPanel
          activations={ACTIVATIONS}
          activeSection="timers"
          variant="top-fixed"
          deps={noopDeps()}
        />
      </MatrixCell>
      <MatrixCell label="Hero-Follow" meta="variant='hero-follow'" align="stretch">
        <StickyNavPanel
          activations={ACTIVATIONS}
          activeSection="wql"
          variant="hero-follow"
          deps={noopDeps()}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

function InteractiveSectionSelect() {
  const [active, setActive] = useState('syntax');
  return (
    <div>
      <StickyNavPanel
        activations={ACTIVATIONS}
        activeSection={active}
        variant="top-fixed"
        deps={noopDeps(setActive)}
      />
      <p data-testid="sticky-nav-active" className="p-4 text-xs text-foreground">
        {active}
      </p>
    </div>
  );
}

export const SectionClickInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'padded',
  },
  render: () => <InteractiveSectionSelect />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('sticky-nav-active')).toHaveTextContent('syntax');
    await userEvent.click(canvas.getByRole('button', { name: 'Metrics' }));
    await expect(canvas.getByTestId('sticky-nav-active')).toHaveTextContent('metrics');
  },
};
