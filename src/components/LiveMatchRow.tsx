// One live match row, cricket only (design-spec §4, F-4).
//
// LIVE honesty: the green dot / "● LIVE" badge render ONLY when the row's
// Crex event is live. A fresh scraped snapshot alone never earns a dot.
// Score is the REFERENCE SITE's scraped score (scoreForRow — data-source
// rule, owner 1 Dec 11:25); the Back/Lay strip is fresh scraped prices
// only — otherwise "Live rates not available right now."
import { Link } from 'react-router-dom'
import { formatLeagueName, formatStartTime } from '../api'
import type { MergedRow } from '../multisport'
import { marketLinkForRow, oddsForRow, scoreForRow } from '../multisport'

interface LiveMatchRowProps {
  row: MergedRow
  pinned?: boolean
  onTogglePin?: (key: string) => void
}

export function LiveMatchRow({ row, pinned, onTogglePin }: LiveMatchRowProps) {
  const score = scoreForRow(row)
  const odds = oddsForRow(row)
  // Crex is the ONLY source of "live" — scraped-only/stale rows get no dot.
  const isLive = row.crexLive === true
  const stale = row.liveItem !== null && odds === null
  const to = marketLinkForRow(row)

  return (
    <div className={`match-row live-row${isLive ? ' is-live' : ''}`}>
      {isLive && <span className="dot live" aria-label="Live" />}
      <Link to={to} className="match-main live-row-link" aria-label={`${row.home} vs ${row.away}${isLive ? ', live' : ''} — open market`}>
        <div className="match-teams">
          {row.home} vs {row.away}
          {isLive && <span className="live-badge">● LIVE</span>}
        </div>
        {score ? (
          <div className="match-score-line">
            {score.lines.join('  •  ')}
          </div>
        ) : null}
        {score?.statusText ? (
          <div className="match-status-text">{score.statusText}</div>
        ) : null}
        <div className="match-meta">
          {row.league ? `${formatLeagueName(row.league)} · ` : ''}
          {row.title ? `${row.title} · ` : ''}
          {row.venue ? `${row.venue}` : ''}
          {!score && row.crexEvent?.statusText ? row.crexEvent.statusText : ''}
        </div>
        {odds ? (
          <div className="live-row-odds" aria-label="Match Odds">
            {odds.slice(0, 3).map((sel) => {
              // Owner 1 Dec 06:02 — display and bettability are separate:
              // a suspended / ball-running selection that CARRIES a price
              // shows it (dimmed grey cell); only a price-less selection
              // reads "Suspend" / "Ball Running".
              const off = sel.suspended || sel.ballRunning === true
              const offLabel = sel.ballRunning === true ? 'Ball Running' : 'Suspend'
              return (
                <span className="odds-mini" key={sel.team}>
                  <span className="odds-mini-team">{sel.team}</span>
                  <span className={`odds-mini-cell back${off ? ' suspended' : ''}`}>
                    {sel.back?.price ?? (off ? offLabel : '—')}
                  </span>
                  <span className={`odds-mini-cell lay${off ? ' suspended' : ''}`}>
                    {sel.lay?.price ?? (off ? offLabel : '—')}
                  </span>
                </span>
              )
            })}
          </div>
        ) : stale ? (
          <div className="match-meta">Live rates not available right now.</div>
        ) : null}
      </Link>
      {row.crexEvent && (
        <div className="match-time">
          <span className="start-chip">{formatStartTime(row.crexEvent.startTime)}</span>
        </div>
      )}
      {onTogglePin && (
        <button
          type="button"
          className={`pin-btn${pinned ? ' pinned' : ''}`}
          onClick={() => onTogglePin(row.key)}
          aria-label={pinned ? 'Unpin match' : 'Pin match'}
          title={pinned ? 'Unpin' : 'Pin'}
        >
          <svg viewBox="0 0 24 24" width="17" height="17" fill={pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 17v5" />
            <path d="M9 3h6l1 7 3 3H5l3-3 1-7z" />
          </svg>
        </button>
      )}
    </div>
  )
}
