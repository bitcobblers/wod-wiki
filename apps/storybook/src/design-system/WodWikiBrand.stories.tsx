import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { WodWikiMark, WodWikiWordmark } from '@/components/atoms/WodWikiBrand';

interface BrandIdentityStoryArgs {
  markSize: number;
  wordmarkSize: 'sm' | 'md' | 'lg';
  showMark: boolean;
}

const MARK_SIZES = [16, 24, 32, 48, 64] as const;

function BrandIdentityShowcase({
  markSize,
  wordmarkSize,
  showMark,
}: BrandIdentityStoryArgs) {
  return (
    <div className="max-w-4xl space-y-6" data-testid="brand-identity-story">
      <section className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-sm font-bold uppercase tracking-wider text-foreground">
            Interactive Lockup
          </h1>
          <span className="font-mono text-xs text-muted-foreground">
            size=&quot;{wordmarkSize}&quot; showMark={String(showMark)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <WodWikiWordmark size={wordmarkSize} showMark={showMark} />
          <div className="flex items-center gap-2 border-l border-border pl-6">
            <WodWikiMark size={markSize} aria-label="WOD Wiki executable fence mark" />
            <span className="font-mono text-xs text-muted-foreground">{markSize}px</span>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-6 space-y-4">
        <h2 className="text-sm font-bold uppercase tracking-wider text-foreground">
          Executable Fence Mark Scale (Mineral Slate Squircle)
        </h2>
        <div className="flex flex-wrap items-end gap-6">
          {MARK_SIZES.map((size) => (
            <div key={size} className="flex flex-col items-center gap-2">
              <WodWikiMark size={size} />
              <span className="font-mono text-xs text-muted-foreground">{size}px</span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-6 space-y-4">
        <h2 className="text-sm font-bold uppercase tracking-wider text-foreground">
          Wordmark Scale (Active Theme)
        </h2>
        <p className="text-xs text-muted-foreground">
          Switch the Storybook <strong>Theme</strong> toolbar between Mineral (Light) and Arctic Frost (Dark), or enable <strong>Compare → Light vs Dark</strong> to inspect both palettes side-by-side.
        </p>
        <div className="flex flex-wrap items-baseline gap-8">
          <div className="space-y-1">
            <WodWikiWordmark size="sm" />
            <div className="font-mono text-xs text-muted-foreground">sm</div>
          </div>
          <div className="space-y-1">
            <WodWikiWordmark size="md" />
            <div className="font-mono text-xs text-muted-foreground">md</div>
          </div>
          <div className="space-y-1">
            <WodWikiWordmark size="lg" />
            <div className="font-mono text-xs text-muted-foreground">lg</div>
          </div>
        </div>
      </section>
    </div>
  );
}

const meta: Meta<typeof BrandIdentityShowcase> = {
  title: '0. Foundations/Brand & Identity',
  component: BrandIdentityShowcase,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
  args: {
    markSize: 40,
    wordmarkSize: 'lg',
    showMark: true,
  },
  argTypes: {
    markSize: {
      control: { type: 'range', min: 16, max: 96, step: 4 },
      description: 'Pixel size for the interactive Executable Fence mark',
    },
    wordmarkSize: {
      control: 'inline-radio',
      options: ['sm', 'md', 'lg'],
      description: 'Size preset for the hybrid sans + mono wordmark',
    },
    showMark: {
      control: 'boolean',
      description: 'Include the squircle mark alongside the wordmark',
    },
  },
};

export default meta;
type Story = StoryObj<typeof BrandIdentityShowcase>;

export const BrandMarkAndWordmark: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('brand-identity-story')).toBeVisible();
    await expect(canvas.getByRole('img', { name: 'WOD Wiki executable fence mark' })).toBeVisible();
    await expect(canvas.getAllByText('WOD').length).toBeGreaterThanOrEqual(4);
    await expect(canvas.getAllByText('.wiki').length).toBeGreaterThanOrEqual(4);
  },
};

export const DarkArcticFrost: Story = {
  globals: {
    theme: 'dark',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('brand-identity-story')).toBeVisible();
    await expect(document.documentElement.classList.contains('dark')).toBe(true);
  },
};
