import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { useParams } from 'react-router-dom';
import { renderWithPlaygroundHost, type PlaygroundRenderResult } from '@/testing/host';
import { NamedPagePage } from '../../app/pages/NamedPagePage';

vi.mock('@/components/organisms/cast/CastButtonRpc', () => ({
  CastButtonRpc: () => null,
}));

function NamedPageRouteProbe() {
  const { slug } = useParams<{ slug: string }>();
  return <NamedPagePage slug={slug ?? ''} />;
}

afterEach(() => {
  cleanup();
});

describe('WW-386 — NamedPagePage renders a humanized H1 instead of the raw route', () => {
  let host: PlaygroundRenderResult | undefined;

  afterEach(async () => {
    await host?.cleanup();
    host = undefined;
  });

  it('renders /page/swing-ladder-week-1 with H1 "Swing Ladder Week 1" and keeps the empty-state copy', async () => {
    host = await renderWithPlaygroundHost(<NamedPageRouteProbe />, {
      route: '/page/swing-ladder-week-1',
      routePath: '/page/:slug',
    });

    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading.textContent).toBe('Swing Ladder Week 1');
    expect(heading.textContent).not.toContain('/page/');
    expect(screen.getByText('/page/swing-ladder-week-1')).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText('No notes are placed on this page yet.')).toBeTruthy();
    });
  });
});
