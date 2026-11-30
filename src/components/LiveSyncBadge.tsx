// Live-sync badge (design-spec §5.1) — a FACT, not a vibe.
//   Shown ONLY when BOTH hold: (a) Crex status = live for this match, AND
//   (b) latest scraped snapshot ageSec <= 10.
//   (a) holds but (b) does not  -> "Updating…" (amber, no fill).
//   (a) does not hold           -> no badge at all.
// The WebSocket connection state alone never earns the badge.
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
  if (ageSec !== null && ageSec <= 10) {
    return (
      <span className="live-sync-badge live">
        <span className="dot live" />
        Live Sync Active
      </span>
    )
  }
  if (ageSec === null && status !== 'live') {
    return <span className="live-sync-badge connecting">Connecting…</span>
  }
  return <span className="live-sync-badge updating">Updating…</span>
}
