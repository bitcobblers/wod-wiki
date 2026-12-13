/**
 * TaglineHeader.tsx — section header introducing a numbered home section
 * (index + accented title + blurb + optional trailing action slot). Leaf
 * module: shared by the home sections without circular imports.
 */
import type { ReactNode } from 'react'

export function TaglineHeader({
  index,
  before,
  accentText,
  after,
  accent: _accent,
  blurb,
  action,
}: {
  index: string
  before: string
  accentText: string
  after: string
  accent: string
  blurb: string
  action?: ReactNode
}) {
  return (
    <header className="flex items-center px-5 py-12 lg:px-10 xl:py-16 2xl:px-16">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-baseline gap-3.5 xl:gap-5 text-balance text-[clamp(24px,3.2vw,44px)] font-extrabold leading-[1.12] tracking-[-0.03em]">
            <span className="font-mono text-xs font-normal tracking-normal text-muted-foreground">
              {index}
            </span>
            <span>
              {before}
              {accentText}
              {after}
            </span>
          </h2>
          <p className="mt-2.5 xl:mt-3.5 max-w-2xl text-pretty text-[clamp(14px,1.15vw,17px)] leading-[1.6] text-muted-foreground">
            {blurb}
          </p>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </header>
  )
}
