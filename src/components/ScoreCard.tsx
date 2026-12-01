// Score card — DATA SOURCE RULE (owner 1 Dec 11:25, voice call — this
// SUPERSEDES the old "Crex = scores" split of design-spec §0.1/§6):
// score, overs, CRR and the ball-by-ball strip come from the REFERENCE
// SITE via the owner's PC Puppeteer scraper — fresh snapshot only
// (ageSec <= 60). Crex is ONLY the live-status check + fixtures/listing.
//   - score/overs: scrapedScoreLines() on the fresh snapshot.
//   - batting side: scrapedBattingSide() — the reference page names the
//     batting team in its own status sentence; unknown => no batting
//     emphasis, no CRR, never guessed.
//   - CRR: scrapedCurrentRunRate() — pure arithmetic on scraped runs/overs.
//   - ball zone: the scraped ballByBall latest over (highest over number).
//   - batsmen + bowler: the ONLY Crex-sourced fields. The reference page
//     does not render those names and the scraper does not extract them,
//     so they keep arriving via event.liveDetail (backend slice 3, SV3).
//   - DROPPED (were Crex, no reference-site equivalent, never guessed):
//     Day / Session / Overs-Left-Today, target / needs-text, innings
//     label ("2nd Inn"), the stopped/paused pill. Win % already renders
//     from the snapshot in <ScrapedMarketView/> below this card.
// No fresh snapshot (or not live) => NO score at all (no-rate = no-show):
// teams + start time + venue only — never a Crex score fallback.
// The flag is team identity from the fixture's Crex team f_key (same as
// before) — not score data. A failed image hides itself (team code only).
import { useState } from 'react'
import { flagUrlFor, formatLeagueName } from '../api'
import type { CricketEvent } from '../api'
import {
  isFreshSnapshot,
  normaliseTeamName,
  scrapedBattingSide,
  scrapedCurrentRunRate,
  scrapedScoreLines,
  scrapedSideLine,
} from '../scraped'
import type { ScrapedSnapshot } from '../scraped'
import { pktTimeString } from '../pktDate'

/** Team flag from the fixture's Crex f_key. Hides itself on any load failure —
 * the card then shows the team code only, exactly as before. */
function FlagImg({ flagKey, alt }: { flagKey: string; alt: string }) {
  const [failed, setFailed] = useState(false)
  const url = flagUrlFor(flagKey)
  if (failed || !url) return null
  return <img className="sc-flag" src={url} alt={`${alt} flag`} onError={() => setFailed(true)} />
}

/** Scraped ball token -> circle class. W = red, 4/6 = green, Wd/Nb = amber,
 * anything else = plain. Tokens arrive uppercased from the scraper
 * ("WD", "NB"), so the match is case-insensitive; the token itself is
 * shown verbatim, exactly as the reference page shows it. */
function ballClass(tok: string): string {
  const t = (tok || '').trim().toLowerCase()
  if (t === 'w') return 'sc-ball sc-ball-w'
  if (t === '4' || t === '6') return 'sc-ball sc-ball-b'
  if (t === 'wd' || t === 'nb') return 'sc-ball sc-ball-x'
  return 'sc-ball'
}

export function ScoreCard({
  event,
  snapshot,
}: {
  event: CricketEvent
  /** Fresh scraped snapshot for this event (pickScrapedSnapshot result),
   * or null. The card itself re-checks freshness — a stale snapshot
   * never renders a score. */
  snapshot?: ScrapedSnapshot | null
}) {
  // Crex-live ONLY (owner 1 Dec 06:05): a fresh snapshot for an upcoming
  // match may carry 0/0 pre-start scores — never show those as a live score.
  const isLive = !event.synthetic && (event.live || event.status === 'live')
  const snapData = snapshot && isFreshSnapshot(snapshot) ? snapshot.data : null
  const batting = snapData && isLive ? scrapedBattingSide(snapData) : null
  const lines = snapData && isLive ? scrapedScoreLines(snapData) : null
  const crr = snapData && isLive ? scrapedCurrentRunRate(snapData) : null
  // Batsmen + bowler ONLY — the one Crex-sourced block left (see header).
  // liveDetail.balls / session / oversLeftToday are deliberately NOT read.
  const detail = event.liveDetail ?? null

  // No scraped score: teams + start time + venue only — no score, no
  // overs, no meta (§6.6). A live match with no fresh snapshot says so
  // plainly instead of showing a start time as if it had not started.
  if (!batting && !lines) {
    const start = pktTimeString(event.startTime)
    const subline = isLive
      ? 'Live — score not available yet'
      : event.status === 'finished'
        ? 'Finished'
        : start
          ? `Today, ${start} PKT`
          : ''
    return (
      <div className="score-card" role="status">
        <div className="sc-row1">
          <div className="sc-teams">
            <div className="sc-teamline">
              {event.home} vs {event.away}
            </div>
            <div className="sc-subline">
              {subline}
              {event.venue ? ` · ${event.venue}` : ''}
            </div>
            {event.league && <div className="sc-subline">{formatLeagueName(event.league)}</div>}
          </div>
        </div>
      </div>
    )
  }

  const battingSide = batting?.batting ?? null
  const otherSide = batting?.other ?? null
  // Flag for the batting side, matched by normalised team name (the
  // reference site and Crex spell teams differently: "Warriors" vs
  // "Warriorz", "W" vs "Women"). No match => no flag, team code only.
  const flagKey = battingSide
    ? normaliseTeamName(battingSide.team) === normaliseTeamName(event.home)
      ? (event.homeFlagKey ?? null)
      : normaliseTeamName(battingSide.team) === normaliseTeamName(event.away)
        ? (event.awayFlagKey ?? null)
        : null
    : null
  const teamLabel = battingSide ? (battingSide.short || battingSide.team || '') : ''
  const allOut = battingSide !== null && battingSide.wickets === 10
  const otherLine = otherSide ? scrapedSideLine(otherSide) : null

  // Latest over = the highest over number in the scraped ball-by-ball
  // (the page lists the current over first; max-over is robust to order).
  // Live-gated like the score: a pre-start snapshot never carries balls,
  // but the gate keeps the rule total.
  const ballOvers = snapData && isLive ? (snapData.ballByBall ?? []) : []
  const latestOver =
    ballOvers.length > 0
      ? ballOvers.reduce((best, ov) => (ov.over > best.over ? ov : best), ballOvers[0])
      : null
  const latestBalls = latestOver && latestOver.balls.length > 0 ? latestOver : null

  return (
    <div className="score-card" role="status">
      <div className="sc-row1">
        <div className="sc-teams">
          {battingSide ? (
            <>
              <div className="sc-teamline">
                {flagKey && <FlagImg flagKey={flagKey} alt={teamLabel} />}
                <span className="sc-code">{teamLabel}</span>
              </div>
              <div className="sc-scoreline">
                <span className="sc-score">
                  {battingSide.runs}
                  {battingSide.wickets !== null ? `-${battingSide.wickets}` : ''}
                </span>
                {allOut && <span className="sc-allout">all out</span>}
                {battingSide.overs !== null && battingSide.overs !== '' && (
                  <span className="sc-overs">{battingSide.overs}</span>
                )}
              </div>
              {otherLine && <div className="sc-subline">{otherLine}</div>}
            </>
          ) : (
            // Batting side unknown (no status sentence to name it) — show
            // both scraped innings lines plainly, no emphasis, no CRR.
            lines?.innings.map((line) => (
              <div className="sc-teamline" key={line}>
                {line}
              </div>
            ))
          )}
        </div>

        {/* Live ball display, beside the flag in the header's empty space
            (owner 1 Dec 06:40) — now from the SCRAPED ball-by-ball, not
            Crex: the latest over's verbatim reference-site tokens, last
            ball prominent. No ball data => this zone renders nothing. */}
        {latestBalls && (
          <div className="sc-ballzone" aria-label={`Over ${latestBalls.over} balls`}>
            <div className="sc-ballzone-label">
              <span>Over {latestBalls.over}</span>
            </div>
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
          </div>
        )}
      </div>

      {crr !== null && (
        <div className="sc-meta">
          <span>CRR: {crr.toFixed(2)}</span>
        </div>
      )}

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
