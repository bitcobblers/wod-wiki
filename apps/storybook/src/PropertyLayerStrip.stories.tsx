/**
 * Components / Notebooks / PropertyLayerStrip — 4-layer rule precedence bar
 * (Default -> Subscribed Feed -> User Notebook -> My Global Override).
 */
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { GLOBAL_OVERRIDE_SCOPE, type CanonicalPropertyInheritanceMode, type PropertyLayerEntry } from '@bitcobblers/wod-wiki-engine';
import { PropertyLayerStrip } from '@/components/organisms/notebook/PropertyLayerStrip';

const meta: Meta<typeof PropertyLayerStrip> = {
  title: 'Components / Notebooks / PropertyLayerStrip',
  component: PropertyLayerStrip,
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj<typeof PropertyLayerStrip>;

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

export const DefaultOnly: Story = {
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

export const FeedInherited: Story = {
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

export const GlobalShadowingFeedWithToggle: Story = {
  render: () => {
    function InteractiveStrip() {
      const [mode, setMode] = useState<CanonicalPropertyInheritanceMode>('global-first');
      const [inspected, setInspected] = useState<string>(GLOBAL_OVERRIDE_SCOPE);
      const winning = mode === 'notebook-first' ? 'notebook/hyrox' : GLOBAL_OVERRIDE_SCOPE;
      const shadowed = mode === 'notebook-first' ? [GLOBAL_OVERRIDE_SCOPE] : ['notebook/hyrox'];
      const layers: PropertyLayerEntry[] = [
        { ...DEFAULT_LAYER, active: false },
        {
          tier: 'feed-notebook',
          scope: 'notebook/hyrox',
          kind: 'effort',
          slug: 'burpee',
          label: 'HYROX Rule',
          ownerNoteId: 'override/hyrox/effort/burpee',
          rawContent: '',
          readOnly: true,
          active: winning === 'notebook/hyrox',
        },
        {
          ...GLOBAL_LAYER,
          active: winning === GLOBAL_OVERRIDE_SCOPE,
        },
      ];
      return (
        <PropertyLayerStrip
          kind="effort"
          slug="burpee"
          layers={layers}
          winningScope={winning}
          shadowedScopes={shadowed}
          inspectedScope={inspected}
          scopedNotebookId="notebook/hyrox"
          rulePrecedence={mode}
          onSelectScope={setInspected}
          onOverrideGlobally={() => {}}
          onOpenOverrideSheet={() => {}}
          onToggleRulePrecedence={setMode}
          onRevertOverride={() => {}}
        />
      );
    }
    return <InteractiveStrip />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Shadowing hyrox rule/i)).toBeVisible();
    const toggleBtn = canvas.getByTestId('property-layer-precedence-toggle');
    await userEvent.click(toggleBtn);
    await expect(canvas.getByTestId('property-layer-strip')).toHaveTextContent('Notebook wins');
    await expect(canvas.getByTestId('property-layer-pill-notebook/hyrox')).toHaveTextContent('Active');
  },
};

export const NotebookOverride: Story = {
  render: () => (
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
  ),
};
