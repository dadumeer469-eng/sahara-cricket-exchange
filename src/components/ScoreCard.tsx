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
//   batsmen (striker first), bowler, session, overs-left-today.
//   The live ball display (ADD-ON 4, owner 1 Dec 06:40) lives in the
//   HEADER beside the flag (.sc-ballzone): the latest over's verbatim
//   Crex tokens, last ball prominent — relocated from the old bottom
//   strip, never duplicated. Nothing renders there when Crex has no
//   ball data for the current over; a stopped/paused statusText shows
//   verbatim as a pill in the same zone.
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

/** Verbatim Crex ball token -> circle class. W = red, 4/6 = green,
 * Wd/Nb = amber, anything else = plain. Never a guessed token. */
function ballClass(tok: string): string {
  if (tok === 'W') return 'sc-ball sc-ball-w'
  if (tok === '4' || tok === '6') return 'sc-ball sc-ball-b'
  if (tok === 'Wd' || tok === 'Nb') return 'sc-ball sc-ball-x'
  return 'sc-ball'
}

/** Crex stopped/paused state, verbatim — or null. Only the words the
 * owner named (stopped / paused) trigger the pill; any other statusText
 * is not a pause and is not shown here. */
function stoppedTextOf(statusText: string | null | undefined): string | null {
  if (!statusText) return null
  const lower = statusText.toLowerCase()
  return lower.includes('stopped') || lower.includes('paused') ? statusText : null
}

export function ScoreCard({ event }: { event: CricketEvent }) {
  const card = crexScoreCard(event)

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

  // Innings-by-innings breakdown removed (owner order, 1 Dec 2026) —
  // the market page shows only the current live scorecard (score, overs,
  // batsmen, bowler, CRR, target, ball strip).
  // ADD-ON 4: latest over with real balls, else no ball zone at all.
  const latestOver =
    detail && detail.balls.length > 0
      ? detail.balls[detail.balls.length - 1]
      : null
  const latestBalls = latestOver && latestOver.balls.length > 0 ? latestOver : null
  const stopped = stoppedTextOf(event.statusText)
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

        {/* ADD-ON 4 (owner 1 Dec 06:40): the live ball display, beside
            the flag in the header's empty space — relocated from the old
            bottom strip, never duplicated. Verbatim Crex tokens, last
            ball prominent; a stopped/paused status shows verbatim as a
            pill. No ball data => this zone renders nothing at all. */}
        {(latestBalls || stopped) && (
          <div
            className="sc-ballzone"
            aria-label={
              latestBalls ? `Over ${latestBalls.over} balls` : (stopped ?? undefined)
            }
          >
            <div className="sc-ballzone-label">
              {latestBalls && <span>Over {latestBalls.over}</span>}
              {latestBalls && !stopped && latestBalls.score && (
                <span className="sc-over-score">{latestBalls.score}</span>
              )}
              {stopped && <span className="sc-stopped-pill">{stopped}</span>}
            </div>
            {latestBalls && (
              <div className="sc-ballzone-balls">
                {latestBalls.balls.map((tok, i) => (
                  <span
                    key={`${latestBalls.over}-${i}`}
                    className={`${ballClass(tok)}${i === latestBalls.balls.length - 1 ? ' sc-ball-last' : ''}`}
                  >
                    {tok}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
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

    </div>
  )
}
