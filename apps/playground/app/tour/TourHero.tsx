// ponytail: static 4-item hero layout; extract to array map if tagline items become configurable.
export function TourHeroHeading() {
  return (
    <div className="@container flex w-full flex-col items-center text-center">
      <h1 className="text-balance text-[clamp(24px,3.1cqi,40px)] font-bold leading-[1.08] tracking-[-0.03em] text-foreground">
        <span className="block whitespace-nowrap sm:inline sm:mr-[0.35em]">
          <span className="mr-[0.35em]">Write it.</span>
          <span>Time it.</span>
        </span>
        <span className="block whitespace-nowrap sm:inline">
          <span className="mr-[0.35em]">Track it.</span>
          <span>Own it.</span>
        </span>
      </h1>
      <p className="mt-1.5 sm:mt-2 max-w-2xl text-balance text-sm sm:text-[15px] leading-snug text-muted-foreground">
        Markdown workouts that run on a live clock and log queryable splits.
      </p>
    </div>
  )
}
