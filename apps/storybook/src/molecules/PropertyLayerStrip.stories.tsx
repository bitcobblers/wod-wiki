import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  GLOBAL_OVERRIDE_SCOPE,
  type CanonicalPropertyInheritanceMode,
  type PropertyLayerEntry,
} from '@bitcobblers/wod-wiki-engine';
import { PropertyLayerStrip } from '@/components/organisms/notebook/PropertyLayerStrip';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const DEFAULT_LAYER: PropertyLayerEntry = {
  tier: 'default',
  scope: 'notebook/defaults',
  kind: 'effort',
  slug: 'burpee',
  label: 'Burpee (Default)',
  ownerNoteId: 'effort/burpee',
  rawContent: '---\nslug: burpee\nlabel: Burpee\nbaseAttributes:\n  met: 8\n---\n',
  readOnly: true,
  active: true,
};

const FEED_LAYER: PropertyLayerEntry = {
  tier: 'feed-notebook',
  scope: 'feed:sport-hyrox',
  kind: 'effort',
  slug: 'burpee',
  label: 'HYROX Burpee Broad Jump',
  ownerNoteId: 'override/hyrox/effort/burpee',
  rawContent: '---\nslug: burpee\nlabel: HYROX Burpee\nbaseAttributes:\n  met: 9.5\n---\n',
  readOnly: true,
  active: true,
};

const GLOBAL_LAYER: PropertyLayerEntry = {
  tier: 'global',
  scope: GLOBAL_OVERRIDE_SCOPE,
  kind: 'effort',
  slug: 'burpee',
  label: 'My Burpee Override',
  ownerNoteId: 'override/custom/effort/burpee',
  rawContent: '---\nslug: burpee\nlabel: My Burpee\nbaseAttributes:\n  met: 10.2\n---\n',
  readOnly: false,
  active: true,
};

const USER_NB_LAYER: PropertyLayerEntry = {
  tier: 'user-notebook',
  scope: 'notebook/barbell-club',
  kind: 'effort',
  slug: 'burpee',
  label: 'Barbell Club Burpee',
  ownerNoteId: 'override/barbell-club/effort/burpee',
  rawContent: '---\nslug: burpee\nlabel: Barbell Club Burpee\nbaseAttributes:\n  met: 8.5\n---\n',
  readOnly: false,
  active: false,
};

interface PropertyLayerWorkbenchArgs {
  scenario: 'default-only' | 'feed-inherited' | 'global-shadowing' | 'notebook-override';
  rulePrecedence: CanonicalPropertyInheritanceMode;
}

function PropertyLayerWorkbench({ scenario, rulePrecedence }: PropertyLayerWorkbenchArgs) {
  const [mode, setMode] = useState<CanonicalPropertyInheritanceMode>(rulePrecedence);
  const [inspected, setInspected] = useState<string>('');

  const resolvedConfig = (() => {
    if (scenario === 'default-only') {
      return {
        layers: [DEFAULT_LAYER],
        winningScope: 'notebook/defaults',
        shadowedScopes: [] as string[],
        scopedNotebookId: undefined as string | undefined,
      };
    }
    if (scenario === 'feed-inherited') {
      return {
        layers: [{ ...DEFAULT_LAYER, active: false }, FEED_LAYER],
        winningScope: 'feed:sport-hyrox',
        shadowedScopes: [] as string[],
        scopedNotebookId: undefined as string | undefined,
      };
    }
    if (scenario === 'notebook-override') {
      return {
        layers: [
          { ...DEFAULT_LAYER, active: false },
          { ...USER_NB_LAYER, active: true },
        ],
        winningScope: 'notebook/barbell-club',
        shadowedScopes: [] as string[],
        scopedNotebookId: 'notebook/barbell-club',
      };
    }
    const winning = mode === 'notebook-first' ? 'notebook/hyrox' : GLOBAL_OVERRIDE_SCOPE;
    const shadowed = mode === 'notebook-first' ? [GLOBAL_OVERRIDE_SCOPE] : ['notebook/hyrox'];
    return {
      layers: [
        { ...DEFAULT_LAYER, active: false },
        {
          tier: 'feed-notebook' as const,
          scope: 'notebook/hyrox',
          kind: 'effort' as const,
          slug: 'burpee',
          label: 'HYROX Rule',
          ownerNoteId: 'override/hyrox/effort/burpee',
          rawContent: '',
          readOnly: true,
          active: winning === 'notebook/hyrox',
        },
        { ...GLOBAL_LAYER, active: winning === GLOBAL_OVERRIDE_SCOPE },
      ],
      winningScope: winning,
      shadowedScopes: shadowed,
      scopedNotebookId: 'notebook/hyrox',
    };
  })();

  const activeInspected = inspected || resolvedConfig.winningScope;

  return (
    <WorkbenchStage
      title="PropertyLayerStrip"
      description="4-layer property precedence bar (Default → Subscribed Feed → User Notebook → Global Override)."
      maxWidth="lg"
      footer={
        <StateBar
          items={[
            { label: 'scenario', value: scenario },
            { label: 'winningScope', value: resolvedConfig.winningScope, tone: 'primary' },
            { label: 'inspectedScope', value: activeInspected },
          ]}
        />
      }
    >
      <PropertyLayerStrip
        kind="effort"
        slug="burpee"
        layers={resolvedConfig.layers}
        winningScope={resolvedConfig.winningScope}
        shadowedScopes={resolvedConfig.shadowedScopes}
        inspectedScope={activeInspected}
        scopedNotebookId={resolvedConfig.scopedNotebookId}
        rulePrecedence={mode}
        onSelectScope={setInspected}
        onOverrideGlobally={() => {}}
        onOpenOverrideSheet={() => {}}
        onToggleRulePrecedence={scenario === 'global-shadowing' ? setMode : undefined}
        onRevertOverride={scenario === 'global-shadowing' || scenario === 'notebook-override' ? () => {} : undefined}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof PropertyLayerStrip> = {
  title: '2. Molecules/PropertyLayerStrip',
  component: PropertyLayerStrip,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<PropertyLayerWorkbenchArgs> = {
  args: {
    scenario: 'global-shadowing',
    rulePrecedence: 'global-first',
  },
  argTypes: {
    scenario: {
      control: 'select',
      options: ['default-only', 'feed-inherited', 'global-shadowing', 'notebook-override'],
      description: 'Active inheritance stack scenario',
    },
    rulePrecedence: {
      control: 'inline-radio',
      options: ['global-first', 'notebook-first'],
      description: 'Precedence mode when global and notebook rules collide',
    },
  },
  render: (args) => (
    <PropertyLayerWorkbench key={`${args.scenario}-${args.rulePrecedence}`} {...args} />
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="PropertyLayerStrip Inheritance Tiers"
      description="All 4 canonical resolution states across default, subscribed feed, notebook, and global override layers."
      columns={1}
    >
      <MatrixCell label="Default Only" meta="notebook/defaults" align="stretch">
        <PropertyLayerStrip
          kind="effort"
          slug="burpee"
          layers={[DEFAULT_LAYER]}
          winningScope="notebook/defaults"
          inspectedScope="notebook/defaults"
          onSelectScope={() => {}}
          onOverrideGlobally={() => {}}
          onOpenOverrideSheet={() => {}}
        />
      </MatrixCell>

      <MatrixCell label="Subscribed Feed Inherited" meta="feed:sport-hyrox" align="stretch">
        <PropertyLayerStrip
          kind="effort"
          slug="burpee"
          layers={[{ ...DEFAULT_LAYER, active: false }, FEED_LAYER]}
          winningScope="feed:sport-hyrox"
          inspectedScope="feed:sport-hyrox"
          onSelectScope={() => {}}
          onOverrideGlobally={() => {}}
          onOpenOverrideSheet={() => {}}
        />
      </MatrixCell>

      <MatrixCell label="Notebook Override" meta="notebook/barbell-club" align="stretch">
        <PropertyLayerStrip
          kind="effort"
          slug="burpee"
          layers={[
            { ...DEFAULT_LAYER, active: false },
            { ...USER_NB_LAYER, active: true },
          ]}
          winningScope="notebook/barbell-club"
          inspectedScope="notebook/barbell-club"
          scopedNotebookId="notebook/barbell-club"
          onSelectScope={() => {}}
          onOverrideGlobally={() => {}}
          onOpenOverrideSheet={() => {}}
          onRevertOverride={() => {}}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const DefaultOnlyCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <PropertyLayerStrip
      kind="effort"
      slug="burpee"
      layers={[DEFAULT_LAYER]}
      winningScope="notebook/defaults"
      inspectedScope="notebook/defaults"
      onSelectScope={() => {}}
      onOverrideGlobally={() => {}}
      onOpenOverrideSheet={() => {}}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('property-layer-strip')).toHaveTextContent('Using WOD Wiki default');
    await expect(canvas.getByTestId('property-layer-override-global')).toBeVisible();
  },
};

export const FeedInheritedCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <PropertyLayerStrip
      kind="effort"
      slug="burpee"
      layers={[{ ...DEFAULT_LAYER, active: false }, FEED_LAYER]}
      winningScope="feed:sport-hyrox"
      inspectedScope="feed:sport-hyrox"
      onSelectScope={() => {}}
      onOverrideGlobally={() => {}}
      onOpenOverrideSheet={() => {}}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('property-layer-pill-feed:sport-hyrox')).toHaveTextContent('Active');
    await expect(canvas.getByText(/Subscribed feed definition \(read-only\)/i)).toBeVisible();
  },
};

export const GlobalShadowingPrecedenceToggleCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <PropertyLayerWorkbench scenario="global-shadowing" rulePrecedence="global-first" />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Shadowing hyrox rule/i)).toBeVisible();
    const toggleBtn = canvas.getByTestId('property-layer-precedence-toggle');
    await userEvent.click(toggleBtn);
    await expect(canvas.getByTestId('property-layer-strip')).toHaveTextContent('Notebook wins');
    await expect(canvas.getByTestId('property-layer-pill-notebook/hyrox')).toHaveTextContent('Active');
  },
};
