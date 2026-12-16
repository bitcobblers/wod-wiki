import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { PanelShell } from '@/panels/panel-system/PanelShell';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface PanelShellWorkbenchArgs {
  id: string;
  span: 1 | 2 | 3;
  isExpanded: boolean;
}

const meta: Meta = {
  title: '4. Templates/PanelShell',
  component: PanelShell,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<PanelShellWorkbenchArgs> = {
  args: {
    id: 'timer-panel',
    span: 2,
    isExpanded: false,
  },
  argTypes: {
    id: {
      control: 'text',
      description: 'Unique panel identifier reflected on data-panel-id',
    },
    span: {
      control: 'inline-radio',
      options: [1, 2, 3],
      description: 'Current column span reflected on data-panel-span',
    },
    isExpanded: {
      control: 'boolean',
      description: 'Expanded state reflected on data-panel-expanded',
    },
  },
  render: ({ id, span, isExpanded }) => (
    <WorkbenchStage
      title="PanelShell"
      description="Individual container-aware panel wrapper providing PanelSizeProvider and span metadata."
      maxWidth="lg"
      padding="none"
      footer={
        <StateBar
          items={[
            { label: 'id', value: id, tone: 'primary' },
            { label: 'span', value: span },
            { label: 'expanded', value: String(isExpanded) },
          ]}
        />
      }
    >
      <div className="h-[240px]">
        <PanelShell id={id} span={span} isExpanded={isExpanded} className="bg-card">
          <div className="flex h-full flex-col justify-between p-5">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Panel Content Surface</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Wrapped in PanelSizeProvider so child timers and editors respond to container width.
              </p>
            </div>
            <div className="font-mono text-xs text-muted-foreground">
              span={span} · expanded={String(isExpanded)}
            </div>
          </div>
        </PanelShell>
      </div>
    </WorkbenchStage>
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
      title="PanelShell — Span & Expansion Metadata"
      description="Standard sidebar span (1), primary span (2), and expanded full-width span (3)."
      columns={3}
    >
      <MatrixCell label="Sidebar Panel" meta="span=1 · collapsed" align="stretch">
        <div className="h-[140px] rounded-md border border-border">
          <PanelShell id="sidebar" span={1} isExpanded={false} className="bg-muted/20">
            <div className="p-3 text-xs text-muted-foreground">1/3 Sidebar slot</div>
          </PanelShell>
        </div>
      </MatrixCell>
      <MatrixCell label="Primary Panel" meta="span=2 · collapsed" align="stretch">
        <div className="h-[140px] rounded-md border border-border">
          <PanelShell id="primary" span={2} isExpanded={false} className="bg-card">
            <div className="p-3 text-xs text-foreground">2/3 Primary content slot</div>
          </PanelShell>
        </div>
      </MatrixCell>
      <MatrixCell label="Expanded Panel" meta="span=3 · expanded" align="stretch">
        <div className="h-[140px] rounded-md border border-border">
          <PanelShell id="expanded" span={3} isExpanded={true} className="bg-primary/5">
            <div className="p-3 text-xs font-medium text-primary">Full-width expanded slot</div>
          </PanelShell>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ReflectsPanelDataAttributes: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'padded',
  },
  render: () => (
    <div className="h-[160px]">
      <PanelShell id="debug-panel" span={3} isExpanded={true}>
        <div className="p-4 text-xs text-foreground">Panel body</div>
      </PanelShell>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const shell = canvasElement.querySelector('[data-panel-id="debug-panel"]');
    await expect(shell).not.toBeNull();
    await expect(shell).toHaveAttribute('data-panel-span', '3');
    await expect(shell).toHaveAttribute('data-panel-expanded', 'true');
  },
};
