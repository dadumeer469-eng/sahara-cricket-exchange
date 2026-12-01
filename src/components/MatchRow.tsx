import { Link } from 'react-router-dom'
import { formatLeagueName, formatStartTime } from '../api'
import type { CricketEvent } from '../api'
import { isFreshSnapshot, scrapedMatchOdds, scrapedScoreLines } from '../scraped'
import type { ScrapedSnapshot } from '../scraped'
import { OddsStrip } from './OddsStrip'

interface MatchRowProps {
  event: CricketEvent
  pinned?: boolean
  onTogglePin?: (id: string) => void
  /**
   * Fresh scraped snapshot for this event (pickScrapedSnapshot result),
   * or null/undefined. Upcoming rows render its Match Odds strip
   * (Back/Lay + Matched) when fresh; a stale/missing snapshot renders
   * NOTHING — start time only, never model rates. The LIVE badge rules
   * are untouched: an upcoming row never earns a live dot or LIVE pill
   * from a snapshot (Crex-live only, owner 1 Dec 06:05).
   */
  snapshot?: ScrapedSnapshot | null
}

export function MatchRow({ event, pinned, onTogglePin, snapshot }: MatchRowProps) {
  // Crex-live ONLY (owner 1 Dec 06:05): a synthetic/scraped-only event
  // must never show a live dot or the LIVE label.
  const isLive = !event.synthetic && (event.live || event.status === 'live')
  // DATA SOURCE RULE (owner 1 Dec 11:25): the score line is the REFERENCE
  // SITE's scraped score — fresh snapshot + live only. A fresh snapshot
  // for an upcoming row may carry 0/0 pre-start scores — never show those
  // as a live score. No fresh snapshot (or not live) => NO score line,
  // never a Crex score fallback.
  const scoreLines =
    isLive && snapshot && isFreshSnapshot(snapshot)
      ? (scrapedScoreLines(snapshot.data)?.innings ?? [])
      : []
  const score = scoreLines.join('  •  ')
  // Fresh scraped Match Odds for this row — live or upcoming alike
  // (owner 1 Dec ~10:18). The isFreshSnapshot check is belt-and-braces:
  // the caller passes a pickScrapedSnapshot result, already fresh-or-null.
  const odds = snapshot && isFreshSnapshot(snapshot) ? scrapedMatchOdds(snapshot.data) : null
  // Upcoming rows used to print the statusText ("Starts 2026-12-01 04:30 UTC"),
  // which duplicated the start time and made rows very tall — league, format
  // and venue are enough there. Live rows keep score, then status text.
  const metaParts = [
    event.league ? formatLeagueName(event.league) : '',
    event.matchFormat ?? '',
    score ? '' : isLive ? event.statusText || event.status : '',
    event.venue ?? '',
  ].filter(Boolean)
  return (
    <div className={`match-row${isLive ? ' is-live' : ''}`}>
      <span className={`dot${isLive ? ' live' : ''}`} aria-label={isLive ? 'Live' : 'Not live'} />
      <div className="match-main">
        <div className="match-teams">
          <Link to={`/sports/market/${encodeURIComponent(event.id)}`}>
            {event.home} vs {event.away}
          </Link>
        </div>
        <div className="match-meta">
          {score && <span className="match-score">{score}</span>}
          {score && metaParts.length > 0 ? ' · ' : ''}
          {metaParts.join(' · ')}
        </div>
        <OddsStrip odds={odds} />
      </div>
      <div className="match-time">
        {isLive ? (
          <span className="live-pill">● LIVE</span>
        ) : (
          <span className="start-chip">{formatStartTime(event.startTime)}</span>
        )}
      </div>
      {onTogglePin && (
        <button
          type="button"
          className={`pin-btn${pinned ? ' pinned' : ''}`}
          onClick={() => onTogglePin(event.id)}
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
