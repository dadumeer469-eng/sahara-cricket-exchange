// LiveSyncBadge — small status pill for the market page: shows whether
// the live WebSocket feed is connected ("Live Sync Active") or still
// connecting. Only rendered for live matches — the feed only matters
// while a match is actually in progress.
import type { LiveSyncStatus } from '../hooks/useLiveRates'

export function LiveSyncBadge({ status }: { status: LiveSyncStatus }) {
  if (status === 'live') {
    return (
      <span className="live-sync-badge live">
        <span className="dot live" />
        Live Sync Active
      </span>
    )
  }
  return (
    <span className="live-sync-badge connecting">
      <span className="dot" />
      Connecting…
    </span>
  )
}
