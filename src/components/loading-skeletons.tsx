import { Skeleton } from './ui/skeleton'

/** Skeleton rows/cards that match the layout being loaded — used instead of
    bare "Loading…" text on Home, In-Play, Sports and Market. */

export function MatchRowSkeleton() {
  return (
    <div className="match-row" aria-hidden="true">
      <Skeleton className="size-[9px] shrink-0 rounded-full" />
      <div className="match-main flex flex-col gap-2">
        <Skeleton className="h-4 w-3/5" />
        <Skeleton className="h-3 w-2/5" />
      </div>
      <Skeleton className="h-3 w-12 shrink-0" />
    </div>
  )
}

export function MatchListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="match-list">
      {Array.from({ length: rows }).map((_, i) => (
        <MatchRowSkeleton key={i} />
      ))}
    </div>
  )
}

export function LiveStripSkeleton() {
  return (
    <div className="live-strip">
      <Skeleton className="h-[86px] rounded-[10px]" />
      <Skeleton className="h-[86px] rounded-[10px]" />
    </div>
  )
}

export function MarketSkeleton() {
  return (
    <div>
      <Skeleton className="h-6 w-2/3" />
      <Skeleton className="mt-2 h-4 w-1/2" />
      <div className="mt-4 flex items-center gap-2.5">
        <Skeleton className="h-8 w-28 rounded-full" />
        <Skeleton className="h-4 w-32" />
      </div>
      <Skeleton className="mt-3 h-[190px] rounded-[10px]" />
      <Skeleton className="mt-4 h-11 rounded-lg" />
      <Skeleton className="mt-4 h-[150px] rounded-[10px]" />
    </div>
  )
}
