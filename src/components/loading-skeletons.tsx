import { Skeleton } from './ui/skeleton'

/** Skeleton rows/cards that match the layout being loaded — used instead of
    bare "Loading…" text on Home, In-Play, Sports and Market. */

export function MatchRowSkeleton() {
  return (
    <div className="match-row" aria-hidden="true" style={{ minHeight: 76 }}>
      <Skeleton className="size-[9px] shrink-0 rounded-full" />
      <div className="match-main flex flex-col gap-2">
        <Skeleton className="h-[18px] w-3/5 rounded" />
        <Skeleton className="h-3 w-2/5 rounded" />
        <Skeleton className="h-[26px] w-24 rounded-full" />
      </div>
      <Skeleton className="h-[26px] w-[64px] shrink-0 rounded-full" />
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
      {/* Score card shape: dark block, flag + score lines. */}
      <Skeleton className="mt-2 h-[150px] rounded-none" />
      <div className="mt-3 flex items-center justify-between px-3">
        <Skeleton className="h-4 w-32 rounded" />
        <Skeleton className="h-[22px] w-36 rounded-full" />
      </div>
      <Skeleton className="mt-3 h-[52px] rounded-none" />
      <Skeleton className="mt-px h-[168px] rounded-none" />
      <Skeleton className="mt-4 h-11 rounded-lg" />
      <Skeleton className="mt-4 h-[150px] rounded-[10px]" />
    </div>
  )
}
