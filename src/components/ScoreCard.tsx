// Crex live score card (design-spec §6, SEM-TO-SEM with the owner's Crex
// screenshot) — CREX DATA ONLY. Every element renders only when Crex
// provides it; missing elements are omitted, never guessed.
//
// Deliberately ABSENT (Crex provides none of these — gap-analysis §14.2):
//   - flag image / flag circle — rendered ONLY when the backend ships a
//     real Crex flagUrl on the event; never guessed, never a local mapping
//   - gold "Ball" label (no Crex field carries that meaning)
//   - batsmen, bowler, partnership, last wicket, session, overs-left-today
//   - ball circles / per-ball values / over history / "Overs >" link:
//     with no per-ball data the over strip is NOT rendered at all (a blank
//     white strip is worse than no strip — defect 3)
//   - full-scorecard link (Crex provides no full card)
// The card re-spaces itself when any element is absent (§6.8).
import { formatLeagueName } from '../api'
import type { CricketEvent } from '../api'
import { crexScoreCard } from '../crexScore'
import { pktTimeString } from '../pktDate'

export function ScoreCard({ event }: { event: CricketEvent }) {
  const card = crexScoreCard(event)
  const isFinished = event.status === 'finished'

  // Not started (or no Crex innings data yet): teams + start time + venue
  // only — no score, no overs, no meta (§6.6).
  if (!card || card.runs === null) {
    const start = pktTimeString(event.startTime)
    return (
      <div className="score-card" role="status">
        <div className="sc-row1">
          <div className="sc-teams">
            <div className="sc-teamline">
              {event.home} vs {event.away}
            </div>
            <div className="sc-subline">
              {start ? `Today, ${start} PKT` : ''}
              {event.venue ? ` · ${event.venue}` : ''}
            </div>
            {event.league && <div className="sc-subline">{formatLeagueName(event.league)}</div>}
          </div>
        </div>
      </div>
    )
  }

  const teamLabel = card.battingCode ?? card.battingName ?? ''
  const metaItems: string[] = []
  if (card.crr !== null) metaItems.push(`CRR: ${card.crr.toFixed(2)}`)
  if (card.dayNumber !== null) metaItems.push(`Day ${card.dayNumber}`)
  // Session and Overs Left Today are NOT available from Crex — never printed.

  // All innings, both teams (defect 4) — the card used to show only the
  // batting side's innings. Rendered only when the live payload carries
  // innings data; nothing is shown for a match that has not started.
  const showDetail = card.allInningsText !== null || (isFinished && card.statusText !== null)

  return (
    <div className="score-card" role="status">
      <div className="sc-row1">
        {event.flagUrl ? (
          <img
            className="sc-flag"
            src={event.flagUrl}
            alt={teamLabel}
            onError={(e) => {
              // A flag that fails to load is removed, never replaced with
              // initials or a coloured disc (spec §6.2).
              ;(e.currentTarget as HTMLImageElement).style.display = 'none'
            }}
          />
        ) : null}
        <div className="sc-teams">
          <div className="sc-teamline">
            <span className="sc-code">{teamLabel}</span>
            {card.inningsLabel && <span className="sc-innings">{card.inningsLabel}</span>}
          </div>
          <div className="sc-scoreline">
            <span className="sc-score">
              {card.runs}
              {card.wickets !== null ? `-${card.wickets}` : ''}
            </span>
            {card.allOut && <span className="sc-allout">all out</span>}
            {card.overs !== null && <span className="sc-overs">{card.overs}</span>}
          </div>
        </div>
      </div>

      {metaItems.length > 0 && (
        <div className="sc-meta">
          {metaItems.map((m) => (
            <span key={m}>{m}</span>
          ))}
        </div>
      )}

      {card.needsText && <div className="sc-needs">{card.needsText}</div>}

      {showDetail && (
        <div className="sc-detail">
          {card.allInningsText?.map((line) => (
            <div key={line} className="sc-detail-row">
              {line}
            </div>
          ))}
          {isFinished && card.statusText && (
            <div className="sc-detail-row sc-result">{card.statusText}</div>
          )}
        </div>
      )}
    </div>
  )
}
