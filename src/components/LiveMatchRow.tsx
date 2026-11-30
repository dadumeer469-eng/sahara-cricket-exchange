import { Link } from 'react-router-dom'
import { formatLeagueName, formatStartTime } from '../api'
import type { MergedRow } from '../multisport'
import { marketLinkForRow, oddsForRow, scoreForRow } from '../multisport'

interface LiveMatchRowProps {
  row: MergedRow
  pinned?: boolean
  onTogglePin?: (key: string) => void
}

/**
 * One live match row, any sport: teams, green live dot, LIVE SCORE line
 * (runs, wickets fallen AND remaining, overs, status — never invented),
 * and a Back/Lay price strip from the fresh scraped feed. The whole row
 * links to the match's market page; odds are display-only here.
 */
export function LiveMatchRow({ row, pinned, onTogglePin }: LiveMatchRowProps) {
  const score = scoreForRow(row)
  const odds = oddsForRow(row)
  const stale = row.liveItem !== null && odds === null
  const to = marketLinkForRow(row)

  return (
    <div className="match-row live-row">
      <span className="dot live" aria-label="Live" />
      <Link to={to} className="match-main live-row-link" aria-label={`${row.home} vs ${row.away}, live — open market`}>
        <div className="match-teams">
          {row.home} vs {row.away}
          <span className="live-badge">● LIVE</span>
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
            {odds.slice(0, 3).map((sel) => (
              <span className="odds-mini" key={sel.team}>
                <span className="odds-mini-team">{sel.team}</span>
                <span className={`odds-mini-cell back${sel.suspended ? ' suspended' : ''}`}>
                  {sel.suspended ? 'Suspend' : sel.back?.price ?? '—'}
                </span>
                <span className={`odds-mini-cell lay${sel.suspended ? ' suspended' : ''}`}>
                  {sel.suspended ? 'Suspend' : sel.lay?.price ?? '—'}
                </span>
              </span>
            ))}
          </div>
        ) : stale ? (
          <div className="match-meta">Live rates not available right now.</div>
        ) : null}
      </Link>
      {row.crexEvent && (
        <div className="match-time">{formatStartTime(row.crexEvent.startTime)}</div>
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
