// Crex live score card (design-spec §6, SEM-TO-SEM with the owner's Crex
// screenshot) — CREX DATA ONLY. Every element renders only when Crex
// provides it; missing elements are omitted, never guessed.
//
// Deliberately ABSENT (Crex provides none of these — gap-analysis §14.2,
// api-contracts.md slice 3):
//   - gold "Ball" label (no Crex field carries that meaning)
//   - full-scorecard link (Crex provides no full card)
// Flag (1 Dec 2026, owner order "flag lagao jaise crex me hai"): the
// batting side's Crex team f_key (card.battingFlagKey, live top-matches
// data) builds the image from Crex's own CDN pattern
// (cricketvectors.akamaized.net/Teams/<f_key>.png — verified live: "O"
// -> 200 real India flag, "R" -> 200 real NZ flag). The images are
// already circular with transparent corners, like the reference. A failed
// image hides itself (team code only); no key means no flag at all.
// Rendered from `liveDetail` (backend slice 3, SV3) when present:
//   batsmen (striker first), bowler, per-ball "Over N" circles (latest
//   over only, verbatim Crex tokens, never merged with scraper data),
//   session, overs-left-today. The card re-spaces itself when any element
//   is absent (§6.8).
import { useState } from 'react'
import { flagUrlFor, formatLeagueName } from '../api'
import type { CricketEvent } from '../api'
import { crexScoreCard } from '../crexScore'
import { pktTimeString } from '../pktDate'

/** Team flag from the live Crex f_key. Hides itself on any load failure —
 * the card then shows the team code only, exactly as before. */
function FlagImg({ flagKey, alt }: { flagKey: string; alt: string }) {
  const [failed, setFailed] = useState(false)
  const url = flagUrlFor(flagKey)
  if (failed || !url) return null
  return <img className="sc-flag" src={url} alt={`${alt} flag`} onError={() => setFailed(true)} />
}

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
  const detail = card.liveDetail
  const metaItems: string[] = []
  if (card.crr !== null) metaItems.push(`CRR: ${card.crr.toFixed(2)}`)
  if (card.dayNumber !== null) metaItems.push(`Day ${card.dayNumber}`)
  // Session and Overs Left Today are live Crex detail (slice 3, Test only)
  // — rendered only when the backend ships them, never derived locally.
  if (detail?.session !== null && detail?.session !== undefined) {
    metaItems.push(`Session ${detail.session}`)
  }
  if (detail?.oversLeftToday) metaItems.push(`Overs Left Today: ${detail.oversLeftToday}`)

  // All innings, both teams (defect 4) — the card used to show only the
  // batting side's innings. Rendered only when the live payload carries
  // innings data; nothing is shown for a match that has not started.
  const showDetail = card.allInningsText !== null || (isFinished && card.statusText !== null)

  return (
    <div className="score-card" role="status">
      <div className="sc-row1">
        <div className="sc-teams">
          <div className="sc-teamline">
            {card.battingFlagKey && <FlagImg flagKey={card.battingFlagKey} alt={teamLabel} />}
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

      {detail && detail.batsmen.length > 0 && (
        <div className="sc-batsmen">
          {detail.batsmen.map((b) => (
            <div key={b.key} className="sc-bat-row">
              <span className="sc-bat-name">
                {b.name}
                {b.onStrike ? ' *' : ''}
              </span>
              <span className="sc-bat-fig">
                {typeof b.runs === 'number' ? `${b.runs}${typeof b.balls === 'number' ? ` (${b.balls})` : ''}` : ''}
              </span>
            </div>
          ))}
          {detail.bowler && (
            <div className="sc-bat-row sc-bowler">
              <span className="sc-bat-name">{detail.bowler.name}</span>
              <span className="sc-bat-fig">
                {detail.bowler.wickets}-{detail.bowler.runs} ({detail.bowler.overs} ov)
              </span>
            </div>
          )}
        </div>
      )}

      {detail && detail.balls.length > 0 && (() => {
        // Latest over only (balls[] is chronological). Per-ball circles
        // from the verbatim Crex tokens — exactly the balls bowled, never
        // padded to 6. No strip at all when there is no per-ball data.
        const latest = detail.balls[detail.balls.length - 1]
        const ballClass = (tok: string) => {
          if (tok === 'W') return 'sc-ball sc-ball-w'
          if (tok === '4' || tok === '6') return 'sc-ball sc-ball-b'
          if (tok === 'Wd' || tok === 'Nb') return 'sc-ball sc-ball-x'
          return 'sc-ball'
        }
        return (
          <div className="sc-over" aria-label={`Over ${latest.over}`}>
            <span className="sc-over-label">Over {latest.over}</span>
            {latest.balls.map((tok, i) => (
              <span key={`${latest.over}-${i}`} className={ballClass(tok)}>
                {tok}
              </span>
            ))}
            {latest.score && <span className="sc-over-score">{latest.score}</span>}
          </div>
        )
      })()}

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
