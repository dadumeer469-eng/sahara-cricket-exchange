// Live-sync badge — a FACT, not a vibe.
//
// Owner order (1 Dec 04:19): the badge must be STABLE and visible
// whenever the WebSocket is connected. The old rule tied the badge to
// `ageSec <= 10`, but the scraper only pushes on CHANGE — during quiet
// periods (a stopped match, between balls) the snapshot ages past 10s
// within seconds and the badge flickered to "Updating…" and stayed there.
// Root cause: the badge was gated on snapshot freshness, not on the sync
// channel that the badge names.
//
// New rule:
//   - Crex status = live AND WS status = 'live'  -> green "Live Sync
//     Active" badge, always (stable, never replaced).
//   - The snapshot is ageing (ageSec is null or > 10) -> a SEPARATE amber
//     "Updating…" indicator rendered BESIDE the badge, never instead of it.
//   - WS connecting / reconnecting -> "Connecting…" alone (no badge — the
//     channel is genuinely down).
//   - Crex status not live -> nothing at all.
import type { LiveSyncStatus } from '../hooks/useLiveRates'

interface LiveSyncBadgeProps {
  status: LiveSyncStatus
  /** Crex status = live for this match. */
  isLive: boolean
  /** Seconds since the latest scraped snapshot arrived; null when none. */
  ageSec: number | null
}

export function LiveSyncBadge({ status, isLive, ageSec }: LiveSyncBadgeProps) {
  if (!isLive) return null
  if (status !== 'live') {
    return <span className="live-sync-badge connecting">Connecting…</span>
  }
  const ageing = ageSec === null || ageSec > 10
  return (
    <span className="live-sync-wrap">
      <span className="live-sync-badge live">
        <span className="dot live" />
        Live Sync Active
      </span>
      {ageing && <span className="live-sync-updating">Updating…</span>}
    </span>
  )
}
