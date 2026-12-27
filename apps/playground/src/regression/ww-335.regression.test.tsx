import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { GLOBAL_OVERRIDE_SCOPE } from '@bitcobblers/wod-wiki-engine';
import { TEST_IDS } from '@/lib/testIds';
import {
  describePropertyLayerSummary,
  PropertyLayerStrip,
} from '../components/organisms/notebook/PropertyLayerStrip';

describe('WW-335: PropertyLayerStrip summary reflects the actual active layer tier', () => {
  afterEach(() => {
    cleanup();
  });

  it('does not claim "Using WOD Wiki default" when the sole layer is the user global override', () => {
    render(
      <PropertyLayerStrip
        kind="effort"
        slug="qa-title-only-effort-2099-08-01"
        layers={[
          {
            kind: 'effort',
            slug: 'qa-title-only-effort-2099-08-01',
            scope: GLOBAL_OVERRIDE_SCOPE,
            tier: 'global',
            label: 'My Global Override',
            rawContent: '',
            active: true,
            readOnly: false,
          },
        ]}
        winningScope={GLOBAL_OVERRIDE_SCOPE}
        inspectedScope={GLOBAL_OVERRIDE_SCOPE}
        onSelectScope={vi.fn()}
        onOverrideGlobally={vi.fn()}
        onOpenOverrideSheet={vi.fn()}
      />,
    );

    const strip = screen.getByTestId(TEST_IDS.PROPERTY_LAYER_STRIP);
    expect(strip.textContent).toContain('My Global Override');
    expect(strip.textContent).toContain('Custom global definition');
    expect(strip.textContent).not.toContain('Using WOD Wiki default');
  });

  it('still reports "Using WOD Wiki default" when the sole layer is the built-in default', () => {
    expect(
      describePropertyLayerSummary(
        [
          {
            kind: 'effort',
            slug: 'run',
            scope: 'notebook/defaults',
            tier: 'default',
            label: 'Default',
            rawContent: '',
            active: true,
            readOnly: true,
          },
        ],
        'global-first',
      ),
    ).toBe('Using WOD Wiki default');
  });
});
