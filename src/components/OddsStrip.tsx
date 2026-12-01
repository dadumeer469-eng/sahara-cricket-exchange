// OddsStrip — the compact Match Odds strip for LIST rows (upcoming rows
// on Home / In-Play / Sports; live rows keep LiveMatchRow's own copy).
//
// Display-only: the cells are never tappable — betting happens on the
// market page. Same visual language as LiveMatchRow (.live-row-odds /
// .odds-mini): the scraped selections ARE the reference site's centre
// Back/Lay pair, so every selection renders its Back + Lay price.
// A suspended / ball-running selection that CARRIES a price shows it
// (dimmed); only a price-less one reads "Suspend" / "Ball Running"
// (owner 1 Dec 06:02 — display and bettability are separate).
// The Matched total renders when the snapshot carries one.
// Null when there are no selections — the caller renders nothing at all
// (no-rate = no-show), never a dash row.
import type { ScrapedOdds } from '../scraped'

export function OddsStrip({ odds }: { odds: ScrapedOdds | null }) {
  if (!odds || odds.selections.length === 0) return null
  return (
    <div className="live-row-odds" aria-label="Match Odds">
      {odds.selections.slice(0, 3).map((sel) => {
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
      {odds.matched ? <span className="odds-mini-matched">Matched {odds.matched}</span> : null}
    </div>
  )
}
