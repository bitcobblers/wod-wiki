/**
 * Regression scaffolds created by QA triage (run 01a2baa1-f4c0-71fa-a856-44050a452a86,
 * target commit 7bc6a34a3c1e744d5b503a49b591be8c1831bbcb).
 *
 * Expected to FAIL until the underlying defects are fixed:
 * - WW-350 (medium): compact StreamQueryBar exposes raw WQL (`:session{}`) in its `title` attribute.
 * - CST-05 (low): apps/playground/receiver-rpc.html unconditionally loads GA `G-PROD-ID` on standalone/dev boot.
 */

import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { StreamQueryBar } from '../../app/views/stream/StreamQueryBar';
import { TEST_IDS } from '@/lib/testIds';

afterEach(() => {
  cleanup();
});

describe('WW-350: compact StreamQueryBar title must not leak raw WQL', () => {
  it('uses a human-readable label rather than raw ":session{}" in the button title', () => {
    render(
      <StreamQueryBar
        query=":session{}"
        defaultQuery=":session{}"
        onQueryChange={vi.fn()}
        scopeOptions={[]}
        execute={vi.fn()}
        compact
      />,
    );

    const bar = screen.getByTestId(TEST_IDS.STREAM_QUERY_BAR);
    const title = bar.getAttribute('title');
    expect(title).not.toBe(':session{}');
  });
});

describe('CST-05: receiver-rpc.html must not unconditionally load placeholder G-PROD-ID gtag', () => {
  it('does not include an unconditional G-PROD-ID googletagmanager script tag', () => {
    const htmlPath = resolve(__dirname, '../../receiver-rpc.html');
    const html = readFileSync(htmlPath, 'utf8');
    expect(html).not.toMatch(/googletagmanager\.com\/gtag\/js\?id=G-PROD-ID/);
  });
});
