import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type WorkbenchMaxWidth = 'sm' | 'md' | 'lg' | 'xl' | 'full';
export type WorkbenchPadding = 'none' | 'sm' | 'md' | 'lg';

export interface WorkbenchStageProps {
  /** Optional concise heading for the interactive stage. */
  title?: string;
  /** Optional single-line context note displayed below the heading. */
  description?: string;
  /** Optional interactive controls or toggles rendered in the stage header. */
  toolbar?: ReactNode;
  /** Optional footer strip (for example, a `<StateBar />`). */
  footer?: ReactNode;
  /** Maximum container width of the stage. Defaults to `'lg'`. */
  maxWidth?: WorkbenchMaxWidth;
  /** Inner padding of the live component canvas. Defaults to `'md'`. */
  padding?: WorkbenchPadding;
  /** Center the rendered component inside the stage surface. */
  centered?: boolean;
  /** Additional classes for the outer stage container. */
  className?: string;
  /** Optional `data-testid` forwarded to the outer container. */
  'data-testid'?: string;
  children: ReactNode;
}

const MAX_WIDTH_CLASSES: Record<WorkbenchMaxWidth, string> = {
  sm: 'max-w-md',
  md: 'max-w-2xl',
  lg: 'max-w-4xl',
  xl: 'max-w-6xl',
  full: 'max-w-none',
};

const PADDING_CLASSES: Record<WorkbenchPadding, string> = {
  none: 'p-0',
  sm: 'p-3',
  md: 'p-6',
  lg: 'p-8',
};

/**
 * Framed single-component stage for `Workbench` stories.
 * Uses Mineral / Arctic Frost semantic tokens exclusively, with flat tonal
 * layering and no nested card chrome.
 */
export function WorkbenchStage({
  title,
  description,
  toolbar,
  footer,
  maxWidth = 'lg',
  padding = 'md',
  centered = false,
  className,
  'data-testid': testId,
  children,
}: WorkbenchStageProps): ReactElement {
  const hasHeader = Boolean(title || description || toolbar);

  return (
    <section
      data-testid={testId ?? 'workbench-stage'}
      className={cn(
        'w-full overflow-hidden rounded-lg border border-border bg-card text-foreground',
        MAX_WIDTH_CLASSES[maxWidth],
        className,
      )}
    >
      {hasHeader && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background/60 px-4 py-3">
          <div className="min-w-0 space-y-0.5">
            {title && (
              <h2 className="text-sm font-semibold tracking-tight text-foreground">
                {title}
              </h2>
            )}
            {description && (
              <p className="text-xs text-muted-foreground">{description}</p>
            )}
          </div>
          {toolbar && (
            <div className="flex flex-wrap items-center gap-2">{toolbar}</div>
          )}
        </header>
      )}

      <div
        className={cn(
          PADDING_CLASSES[padding],
          centered && 'flex flex-wrap items-center justify-center gap-4',
        )}
      >
        {children}
      </div>

      {footer && (
        <footer className="border-t border-border bg-background/60 px-4 py-2.5">
          {footer}
        </footer>
      )}
    </section>
  );
}

export interface VariantMatrixProps {
  /** Optional section heading for the matrix. */
  title?: string;
  /** Optional short subtitle describing the comparison axes. */
  description?: string;
  /** Desktop column count. Automatically collapses cleanly down to 1 column at 375px. */
  columns?: 1 | 2 | 3 | 4;
  className?: string;
  'data-testid'?: string;
  children: ReactNode;
}

const MATRIX_COLUMN_CLASSES: Record<1 | 2 | 3 | 4, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 md:grid-cols-2',
  3: 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4',
};

/**
 * Responsive visual comparison grid for `Matrix` stories (variants × sizes × states).
 */
export function VariantMatrix({
  title,
  description,
  columns = 2,
  className,
  'data-testid': testId,
  children,
}: VariantMatrixProps): ReactElement {
  return (
    <section
      data-testid={testId ?? 'variant-matrix'}
      className={cn('w-full max-w-6xl space-y-4', className)}
    >
      {(title || description) && (
        <header className="space-y-1">
          {title && (
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              {title}
            </h2>
          )}
          {description && (
            <p className="text-xs text-muted-foreground">{description}</p>
          )}
        </header>
      )}

      <div className={cn('grid gap-4', MATRIX_COLUMN_CLASSES[columns])}>
        {children}
      </div>
    </section>
  );
}

export interface MatrixCellProps {
  /** Concise label naming the variant, size, or state in this cell. */
  label: string;
  /** Optional compact technical qualifier (e.g. `size="sm"` or `disabled`). */
  meta?: string;
  /** Content alignment inside the cell body. Defaults to `'start'`. */
  align?: 'start' | 'center' | 'stretch';
  className?: string;
  'data-testid'?: string;
  children: ReactNode;
}

/**
 * Single labeled specimen cell inside a `<VariantMatrix />`.
 */
export function MatrixCell({
  label,
  meta,
  align = 'start',
  className,
  'data-testid': testId,
  children,
}: MatrixCellProps): ReactElement {
  return (
    <div
      data-testid={testId}
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-4 text-foreground',
        className,
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/70 pb-2">
        <span className="text-xs font-semibold text-foreground">{label}</span>
        {meta && (
          <code className="font-mono text-xs text-muted-foreground">{meta}</code>
        )}
      </div>

      <div
        className={cn(
          'min-w-0',
          align === 'start' && 'flex flex-wrap items-center gap-2',
          align === 'center' && 'flex flex-wrap items-center justify-center gap-2',
          align === 'stretch' && 'w-full space-y-2',
        )}
      >
        {children}
      </div>
    </div>
  );
}

export type StateBarTone = 'default' | 'primary' | 'success' | 'warning' | 'destructive';

export interface StateBarItem {
  label: string;
  value: ReactNode;
  tone?: StateBarTone;
}

export interface StateBarProps {
  items: ReadonlyArray<StateBarItem>;
  className?: string;
  'data-testid'?: string;
}

const STATE_BAR_TONE_CLASSES: Record<StateBarTone, string> = {
  default: 'text-foreground',
  primary: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  destructive: 'text-destructive',
};

/**
 * Compact horizontal key-value readout bar for echoing live Controls args,
 * callback counts, or runtime state inside `Workbench` stories.
 */
export function StateBar({
  items,
  className,
  'data-testid': testId,
}: StateBarProps): ReactElement {
  return (
    <dl
      data-testid={testId ?? 'workbench-state-bar'}
      className={cn(
        'flex flex-wrap items-center gap-x-5 gap-y-1.5 font-mono text-xs tabular-nums',
        className,
      )}
    >
      {items.map((item) => (
        <div key={item.label} className="inline-flex items-baseline gap-1.5">
          <dt className="text-muted-foreground">{item.label}:</dt>
          <dd className={cn('font-semibold', STATE_BAR_TONE_CLASSES[item.tone ?? 'default'])}>
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export type CompareLayoutMode = 'theme-split' | 'viewport-split';
export type ComparePaneId = 'light' | 'dark' | 'mobile' | 'desktop';

export interface CompareLayoutProps {
  mode: CompareLayoutMode;
  /** When true, omits inner pane padding so fullscreen/bleed stories stay edge-to-edge. */
  bleed?: boolean;
  /** Optional render callback receiving the pane identifier. Takes precedence over `children`. */
  renderPane?: (pane: ComparePaneId) => ReactNode;
  /** Static content rendered inside both comparison panes when `renderPane` is omitted. */
  children?: ReactNode;
  className?: string;
}

/**
 * Side-by-side preview comparator for global Storybook Compare Mode and explicit
 * design-system comparison specimens:
 * - `theme-split`: Mineral (Light) beside Arctic Frost (Dark). The `.dark` class
 *   is scoped strictly to the dark compare pane while `<html>` remains in light mode
 *   so `@theme inline` tokens resolve cleanly per pane.
 * - `viewport-split`: Framed `375px` phone portrait column beside a fluid desktop column.
 */
export function CompareLayout({
  mode,
  bleed = false,
  renderPane,
  children,
  className,
}: CompareLayoutProps): ReactElement {
  const panePadding = bleed ? '' : 'p-4';
  const contentFor = (pane: ComparePaneId): ReactNode =>
    renderPane ? renderPane(pane) : children;

  if (mode === 'theme-split') {
    return (
      <div
        data-testid="storybook-compare-theme-split"
        className={cn('grid min-h-screen grid-cols-1 gap-4 bg-muted/40 p-4 xl:grid-cols-2', className)}
      >
        <section
          aria-label="Mineral Light preview"
          data-testid="compare-pane-light"
          data-compare-pane="light"
          className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background text-foreground"
        >
          <header className="flex items-center justify-between border-b border-border bg-card px-3 py-2 font-mono text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">Mineral</span>
            <span>Light</span>
          </header>
          <div className={cn('min-w-0 flex-1 bg-background text-foreground', panePadding)}>
            {contentFor('light')}
          </div>
        </section>

        <section
          aria-label="Arctic Frost Dark preview"
          data-testid="compare-pane-dark"
          data-compare-pane="dark"
          className="dark flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background text-foreground"
        >
          <header className="flex items-center justify-between border-b border-border bg-card px-3 py-2 font-mono text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">Arctic Frost</span>
            <span>Dark</span>
          </header>
          <div className={cn('min-w-0 flex-1 bg-background text-foreground', panePadding)}>
            {contentFor('dark')}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div
      data-testid="storybook-compare-viewport-split"
      className={cn('flex min-h-screen flex-col items-start gap-4 bg-muted/40 p-4 lg:flex-row', className)}
    >
      <section
        aria-label="Phone 375px preview"
        data-testid="compare-pane-mobile"
        data-compare-pane="mobile"
        className="flex w-[375px] max-w-full shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-background text-foreground"
      >
        <header className="flex items-center justify-between border-b border-border bg-card px-3 py-2 font-mono text-xs tabular-nums text-muted-foreground">
          <span className="font-semibold text-foreground">Phone Portrait</span>
          <span>375px</span>
        </header>
        <div
          className={cn(
            'w-full overflow-x-auto bg-background text-foreground [container-type:inline-size]',
            panePadding,
          )}
        >
          {contentFor('mobile')}
        </div>
      </section>

      <section
        aria-label="Desktop fluid preview"
        data-testid="compare-pane-desktop"
        data-compare-pane="desktop"
        className="flex min-w-0 flex-1 flex-col self-stretch overflow-hidden rounded-lg border border-border bg-background text-foreground"
      >
        <header className="flex items-center justify-between border-b border-border bg-card px-3 py-2 font-mono text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">Desktop</span>
          <span>Fluid</span>
        </header>
        <div className={cn('min-w-0 flex-1 bg-background text-foreground', panePadding)}>
          {contentFor('desktop')}
        </div>
      </section>
    </div>
  );
}
