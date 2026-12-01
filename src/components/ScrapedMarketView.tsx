// The live reference-market display (design-spec §3.5–§3.7, §5.2, §7.1).
//
// Sources, kept strictly apart (§0.1):
//   - ALL prices / amounts / Matched / win-% / ball-by-ball: SCRAPER only.
//   - Score: NEVER rendered here — the Crex ScoreCard sits above this view.
//   - P/L sub-rows: the user's OWN backend positions only.
//
// States:
//   - stale (no fresh snapshot): every price cell is emptied ("—",
//     non-tappable), Matched -> "—", win-%/chips hidden, fancy NAMES stay
//     visible without prices (§5.4). Never a model price.
//   - suspended / ballRunning: overlay label spanning BOTH cells of the
//     row ("Suspend" on Match Odds/Bookmaker, "Ball Running" on fancy
//     rows, unless the data distinguishes — §5.2). Cells non-tappable.
//   - no bookmaker section in the snapshot: an honest "no bookmaker feed"
//     note — never synthesised Suspend rows (F-2 / gap F-5).
//   - fancy No/Yes cells are BETTABLE (F-6): they open the slip with
//     market 'Fancy', side no/yes, odds = the scraped price.
import { Fragment, useState } from 'react'
import { formatLeagueName } from '../api'
import {
  ballClass,
  fancyDisplayName,
  fancyRowsForTab,
  isOverlayRowName,
  scrapedBookmaker,
  scrapedFancyRows,
  scrapedMatchOdds,
} from '../scraped'
import type { FancyCat, FancyDisplayRow, FancyFilterTab, ScrapedData } from '../scraped'
import { findIfWins, formatRs, plClass } from '../positions'
import type { PositionGroup } from '../positions'

const PREMIUM_TABS: FancyCat[] = ['Popular', 'Match', 'Innings', 'Over', 'Batsman']
const FANCY_TABS: FancyFilterTab[] = ['All', 'Fancy', 'Ball by Ball', 'Khadda', 'Lottery', 'Odd-Even']

export interface SlipRequest {
  marketName: string
  selection: string
  side: 'back' | 'lay' | 'no' | 'yes'
  odds: number
  /**
   * Fancy only: the row's position in the FILTERED scrapedFancyRows
   * array (time/date and malformed rows dropped). The slip resolves its
   * live price by this index, never by `selection` (the live scraper
   * names every fancy row "Ball Running", so a name lookup hits the
   * wrong row). The offer payload still sends `selection` (the backend
   * validates by name) — see Market.tsx.
   */
  rowIndex?: number
  /** What the slip header shows; for overlay-named rows this is empty and
   * BetSlipSheet falls back to the generic "Fancy market" title — never a
   * positional "Fancy N" label (owner 1 Dec 06:04). */
  displayName?: string
}

interface ScrapedMarketViewProps {
  /** Fresh snapshot data. The view renders ONLY when the snapshot is fresh
   * (Market.tsx gates on it) — never an all-dash table (bug 1). */
  data: ScrapedData | null
  home: string
  away: string
  league?: string | null
  venue?: string | null
  matchFormat?: string | null
  statusText?: string | null
  marketOpen: boolean
  maintenanceMode: boolean
  /** True when no FRESH snapshot exists — prices render as "—". */
  stale: boolean
  eventId: string
  /** Logged-in user's positions; undefined/null = logged out (no sub-rows). */
  positions?: PositionGroup[] | null
  onOpenSlip: (slip: SlipRequest) => void
}

interface OddsRow {
  team: string
  backPrice: number | null
  backAmount: string | null
  layPrice: number | null
  layAmount: string | null
  suspended: boolean
  ballRunning: boolean
}

function suspendLabel(ballRunning: boolean, isFancy: boolean): string {
  if (ballRunning) return 'Ball Running'
  return isFancy ? 'Ball Running' : 'Suspend'
}

export function ScrapedMarketView({
  data,
  home,
  away,
  league,
  venue,
  matchFormat,
  statusText,
  marketOpen,
  maintenanceMode,
  stale,
  eventId,
  positions,
  onOpenSlip,
}: ScrapedMarketViewProps) {
  const [mainTab, setMainTab] = useState<'fancy' | 'premium'>('fancy')
  const [premiumTab, setPremiumTab] = useState<'All' | FancyCat>('All')
  const [fancyTab, setFancyTab] = useState<FancyFilterTab>('All')
  const [showBookmakerInfo, setShowBookmakerInfo] = useState(false)
  const [showAllOvers, setShowAllOvers] = useState(false)

  const sOdds = scrapedMatchOdds(data)
  const sBook = scrapedBookmaker(data)
  const sFancy = scrapedFancyRows(data)

  const oddsSelections: OddsRow[] = (sOdds?.selections ?? []).map((s) => ({
    team: s.team,
    backPrice: s.back?.price ?? null,
    backAmount: s.back?.amount ?? null,
    layPrice: s.lay?.price ?? null,
    layAmount: s.lay?.amount ?? null,
    suspended: s.suspended,
    ballRunning: s.ballRunning === true,
  }))
  // No-rates mode no longer renders this view at all (Market.tsx gates on
  // a fresh snapshot — an all-dash table is never shown, bug 1). So the
  // odds table renders ONLY scraped selections; when the fresh snapshot
  // carries no Match Odds selections, the empty-state note shows instead.
  const displayOdds: OddsRow[] = oddsSelections
  // (No "Match Odds" pill / Matched row: the owner's final design
  // reference shows the table standing alone. The matched total is real
  // scraper data and stays in the snapshot — it is simply not displayed.)
  const bookmakerRows: OddsRow[] = (sBook?.selections ?? []).map((s) => ({
    team: s.team,
    backPrice: s.back?.price ?? null,
    backAmount: null,
    layPrice: s.lay?.price ?? null,
    layAmount: null,
    suspended: s.suspended,
    ballRunning: s.ballRunning === true,
  }))

  const premiumVisible: Array<'All' | FancyCat> = [
    'All',
    ...PREMIUM_TABS.filter((t) => sFancy.some((m) => m.category === t)),
  ]
  const fancyByFilter = fancyRowsForTab(sFancy, fancyTab)
  const fancyShown =
    mainTab === 'fancy'
      ? fancyByFilter
      : premiumTab === 'All'
        ? sFancy
        : sFancy.filter((m) => m.category === premiumTab)

  const plFor = (market: string, selection: string): number | null =>
    findIfWins(positions ?? null, eventId, market, selection)

  // The ScoreCard owns start times (in PKT) — a Crex "Starts … UTC"
  // sentence here would contradict it, so it is not repeated. Other
  // status text (e.g. "Match Stopped" on a live match) still shows.
  const statusLine =
    statusText && !statusText.startsWith('Starts ') ? statusText : ''

  const renderPlRow = (market: string, team: string, cream: boolean) => {
    if (!positions) return null
    const ifWins = plFor(market, team)
    if (ifWins === null) return null
    return (
      <tr key={`${team}-pl`} className={`pl-row${cream ? ' cream' : ''}`}>
        <td colSpan={3}>
          <span className="pl-label">If {team} wins:</span>{' '}
          <span className={`pl-value pl-${plClass(ifWins)}`}>{formatRs(ifWins)}</span>
        </td>
      </tr>
    )
  }

  const oddsCell = (
    row: OddsRow,
    side: 'back' | 'lay',
    opts: { bookmaker?: boolean } = {},
  ) => {
    const price = side === 'back' ? row.backPrice : row.layPrice
    const amount = side === 'back' ? row.backAmount : row.layAmount
    const off = row.suspended || row.ballRunning
    const noPrice = price === null
    if (opts.bookmaker) {
      // Bookmaker prices are DISPLAY-ONLY for betting (no validated
      // bookmaker offer path exists — the backend validates offers against
      // Match Odds only), but the cells are NOT dead: a priced,
      // non-suspended row is tappable and opens the slip, which states
      // plainly that bookmaker betting is not available yet instead of
      // sending a doomed request. A priced row must never look greyed-out.
      // Suspended / ball-running rows (owner 1 Dec 06:02) still SHOW
      // their prices — dimmed, never tappable — the number is displayed,
      // the bet is blocked.
      const bookmakerOff = row.suspended || row.ballRunning
      return (
        <button
          type="button"
          className={`odds-cell${side === 'lay' ? ' lay' : ''}${bookmakerOff ? ' suspended' : ''}`}
          disabled={bookmakerOff || noPrice}
          aria-disabled={bookmakerOff || noPrice}
          aria-label={`Bookmaker ${row.team} ${side === 'back' ? 'Back' : 'Lay'} ${price ?? ''}`}
          onClick={() =>
            price !== null &&
            !bookmakerOff &&
            onOpenSlip({
              marketName: 'Bookmaker',
              selection: row.team,
              side,
              odds: price,
            })
          }
        >
          <span className="price">{stale || noPrice ? '—' : price}</span>
        </button>
      )
    }
    const disabled =
      !marketOpen || maintenanceMode || stale || off || noPrice
    return (
      <button
        type="button"
        className={`odds-cell${side === 'lay' ? ' lay' : ''}${off ? ' suspended' : ''}`}
        disabled={disabled}
        aria-disabled={disabled}
        onClick={() =>
          price !== null &&
          !off &&
          onOpenSlip({
            marketName: 'Match Winner',
            selection: row.team,
            side,
            odds: price,
          })
        }
      >
        <span className="price">{stale || noPrice ? '—' : price}</span>
        {/* Amounts show even on suspended / ball-running rows (owner
            1 Dec 06:02): the number is displayed, the bet is blocked. */}
        <span className="amount">{stale ? '' : (amount ?? '')}</span>
      </button>
    )
  }

  return (
    <div className="market-canvas">
      <div className="market-head">
        <h1>
          {home} vs {away}
        </h1>
        <div className="meta">
          {league ? `${formatLeagueName(league)} · ` : ''}
          {matchFormat ? `${matchFormat} · ` : ''}
          {statusLine}
          {venue ? ` · ${venue}` : ''}
        </div>
      </div>

      {/* ---- Win-% bar + ball-by-ball chips [SCRAPER] — hidden when stale ---- */}
      {!stale && (data?.winProbability?.length ?? 0) > 0 && (
        <div className="winprob">
          <div className="winprob-labels">
            {data!.winProbability!.map((w, i) => (
              <span key={w.team}>
                {i === 0 ? `${w.team} ` : ''}
                <strong>{w.pct}%</strong>
                {i !== 0 ? ` ${w.team}` : ''}
              </span>
            ))}
          </div>
          <div className="winprob-bar">
            {data!.winProbability!.map((w, i) => (
              <span
                key={w.team}
                className={`winprob-seg ${i === 0 ? 'first' : 'second'}`}
                style={{ width: `${w.pct}%` }}
              />
            ))}
          </div>
        </div>
      )}
      {!stale && (data?.ballByBall?.length ?? 0) > 0 && (
        <div className="bbb">
          {(showAllOvers ? data!.ballByBall! : data!.ballByBall!.slice(0, 2)).map((ov) => (
            <div className="bbb-over" key={ov.over}>
              <span className="bbb-label">Over {ov.over}</span>
              {ov.balls.map((b, i) => (
                <span key={`${ov.over}-${i}`} className={`bbb-ball ${ballClass(b)}`}>
                  {b}
                </span>
              ))}
            </div>
          ))}
          {!showAllOvers && data!.ballByBall!.length > 2 && (
            <button type="button" className="bbb-more" onClick={() => setShowAllOvers(true)}>
              More overs ›
            </button>
          )}
        </div>
      )}

      {/* ---- Match Odds: Matched total above the table, exactly as the
           reference ladder shows it (verbatim scraper string, never
           reformatted; omitted when the snapshot carries none) ---- */}
      {sOdds?.matched && (
        <div className="matched-row">
          <span className="matched-label">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
              <rect x="3" y="12" width="4" height="9" rx="1" />
              <rect x="10" y="7" width="4" height="14" rx="1" />
              <rect x="17" y="3" width="4" height="18" rx="1" />
            </svg>
            Matched
          </span>
          <strong>{sOdds.matched}</strong>
        </div>
      )}
      {displayOdds.length > 0 ? (
        <table className="odds-table" aria-label="Match Odds">
          <colgroup>
            <col className="col-team" />
            <col className="col-price" />
            <col className="col-price" />
          </colgroup>
          <thead>
            <tr>
              <th className="team-h">Selection</th>
              <th className="back-h">Back</th>
              <th className="lay-h">Lay</th>
            </tr>
          </thead>
          <tbody>
            {displayOdds.map((row) => {
              const off = row.suspended || row.ballRunning
              // Owner 1 Dec 06:02 — display and bettability are separate:
              // a suspended / ball-running row that CARRIES prices shows
              // them (dimmed, never tappable) with a state tag beside the
              // team name. Only a row with NO prices at all renders as
              // the spanning Suspend / Ball Running cell.
              const hasPrices = row.backPrice !== null || row.layPrice !== null
              return (
                <Fragment key={row.team}>
                  <tr>
                    <td className="team-cell">
                      {row.team}
                      {off && hasPrices && (
                        <span className="suspend-tag">{suspendLabel(row.ballRunning, false)}</span>
                      )}
                    </td>
                    {off && !hasPrices ? (
                      <td colSpan={2} className="suspend-cell" aria-disabled="true">
                        <span className="suspend-label">{suspendLabel(row.ballRunning, false)}</span>
                      </td>
                    ) : (
                      <>
                        <td>{oddsCell(row, 'back')}</td>
                        <td>{oddsCell(row, 'lay')}</td>
                      </>
                    )}
                  </tr>
                  {renderPlRow('Match Winner', row.team, false)}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      ) : (
        <div className="card muted">No Match Odds prices live for this match right now.</div>
      )}
      <p className="muted small market-note">
        Live prices from the reference exchange — amounts as shown.
      </p>

      {/* ---- Bookmaker Market ---- */}
      <div className="market-section">
        <div className="section-header bookmaker-bar">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <svg className="pin-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11z" />
              <circle cx="12" cy="10" r="2.5" />
            </svg>
            Bookmaker Market
          </span>
          <span className="sub">Zero Commission</span>
        </div>
        <div className="bookmaker-sub">
          <span>Bookmaker</span>
          <button
            type="button"
            className="info-btn"
            aria-label="About Bookmaker"
            onClick={() => setShowBookmakerInfo((v) => !v)}
          >
            ⓘ
          </button>
        </div>
        {showBookmakerInfo && (
          <p className="muted small" style={{ margin: '6px 2px' }}>
            Operator-priced market. Prices set by the house, not matched between users.
          </p>
        )}
        {sBook ? (
          <table className="odds-table bookmaker-table" aria-label="Bookmaker Market">
            <colgroup>
              <col className="col-team" />
              <col className="col-price" />
              <col className="col-price" />
            </colgroup>
            <thead>
              <tr>
                <th className="team-h">Selection</th>
                <th className="back-h">Back</th>
                <th className="lay-h">Lay</th>
              </tr>
            </thead>
            <tbody>
              {bookmakerRows.map((row) => {
                const off = row.suspended || row.ballRunning
                // A row with no prices and no suspend state must never
                // render as a greyed-out row with no state label: say so.
                const noPrices = row.backPrice === null && row.layPrice === null
                // Owner 1 Dec 06:02: priced suspended / ball-running rows
                // show their prices (dimmed, never tappable) with a state
                // tag; only price-less rows get the spanning label cell.
                return (
                  <Fragment key={row.team}>
                    <tr>
                      <td className="team-cell">
                        {row.team}
                        {off && !noPrices && (
                          <span className="suspend-tag">{suspendLabel(row.ballRunning, false)}</span>
                        )}
                      </td>
                      {off && noPrices ? (
                        <td colSpan={2} className="suspend-cell" aria-disabled="true">
                          <span className="suspend-label">{suspendLabel(row.ballRunning, false)}</span>
                        </td>
                      ) : noPrices ? (
                        <td colSpan={2} className="suspend-cell" aria-disabled="true">
                          <span className="suspend-label">No prices</span>
                        </td>
                      ) : (
                        <>
                          <td>{oddsCell(row, 'back', { bookmaker: true })}</td>
                          <td>{oddsCell(row, 'lay', { bookmaker: true })}</td>
                        </>
                      )}
                    </tr>
                    {renderPlRow('Bookmaker', row.team, true)}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        ) : (
          <p className="muted small" style={{ margin: '6px 2px 0' }}>
            No bookmaker feed for this match.
          </p>
        )}
      </div>

      {/* ---- Fancy Bet / Premium Cricket ---- */}
      <div className="market-section">
        <div className="fancy-tabs-head">
          <svg className="pin-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11z" />
            <circle cx="12" cy="10" r="2.5" />
          </svg>
          <button
            type="button"
            className={`fancy-main-tab fancy-tab${mainTab === 'fancy' ? ' active' : ''}`}
            onClick={() => setMainTab('fancy')}
          >
            Fancy Bet
          </button>
          <button
            type="button"
            className={`fancy-main-tab premium-tab${mainTab === 'premium' ? ' active' : ''}`}
            onClick={() => setMainTab('premium')}
          >
            Premium Cricket
          </button>
          <span className="fancy-info" aria-hidden="true">
            ⓘ
          </span>
        </div>

        {mainTab === 'fancy' ? (
          <>
            <div className="fancy-filter-strip" role="tablist" aria-label="Fancy categories">
              {FANCY_TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={fancyTab === t}
                  className={`fancy-filter-tab${fancyTab === t ? ' active' : ''}`}
                  onClick={() => setFancyTab(t)}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="fancy-colheads">
              <span className="fancy-colhead-name" />
              <span className="fancy-colhead">No</span>
              <span className="fancy-colhead">Yes</span>
            </div>
            {fancyShown.length === 0 && (
              <div className="card muted">
                {sFancy.length === 0
                  ? 'No fancy markets for this match.'
                  : `No markets in the “${fancyTab}” category for this match.`}
              </div>
            )}
            {sFancy.some((m) => isOverlayRowName(m.name)) && (
              <p className="fancy-names-note">
                Row names unavailable from the live feed.
              </p>
            )}
            {fancyShown.map((m) => (
              <FancyRow
                key={m.index}
                row={m}
                stale={stale}
                disabled={!marketOpen || maintenanceMode}
                onOpenSlip={onOpenSlip}
              />
            ))}
          </>
        ) : (
          <>
            <div className="fancy-filter-strip" role="tablist" aria-label="Premium Cricket">
              {premiumVisible.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={premiumTab === t}
                  className={`fancy-filter-tab${premiumTab === t ? ' active' : ''}`}
                  onClick={() => setPremiumTab(t)}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="fancy-colheads">
              <span className="fancy-colhead-name" />
              <span className="fancy-colhead">No</span>
              <span className="fancy-colhead">Yes</span>
            </div>
            {fancyShown.length === 0 && (
              <div className="card muted">No premium markets for this match.</div>
            )}
            {fancyShown.map((m) => (
              <FancyRow
                key={m.index}
                row={m}
                stale={stale}
                disabled={!marketOpen || maintenanceMode}
                onOpenSlip={onOpenSlip}
              />
            ))}
          </>
        )}
      </div>
    </div>
  )
}

function FancyRow({
  row: m,
  stale,
  disabled,
  onOpenSlip,
}: {
  row: FancyDisplayRow
  stale: boolean
  disabled: boolean
  onOpenSlip: (slip: SlipRequest) => void
}) {
  const off = m.suspended || m.ballRunning
  const canBet = !disabled && !stale && !off && !m.settled
  const noPrice = m.no?.price ?? null
  const yesPrice = m.yes?.price ?? null
  const label = fancyDisplayName(m)
  // Owner 1 Dec 06:02 — display and bettability are separate: a
  // suspended / ball-running row that CARRIES prices shows them (dimmed,
  // never tappable) with a state tag; only a price-less row renders as
  // the spanning Ball Running cell. Owner 1 Dec 06:04: the Min/Max
  // detail renders VERBATIM from the snapshot, never invented.
  const hasPrices = noPrice !== null || yesPrice !== null
  // The slip identity is the ROW INDEX (plus side) — never the name: the
  // live feed names every row "Ball Running". The payload still sends the
  // raw name (the backend validates by name); the slip header shows the
  // display label so the user can tell the rows apart.
  const slipFor = (side: 'no' | 'yes', odds: number): SlipRequest => ({
    marketName: 'Fancy',
    selection: m.name,
    side,
    odds,
    rowIndex: m.index,
    displayName: label,
  })
  return (
    <div className="fancy-row">
      <div className="fancy-name">
        {label}
        {off && hasPrices && (
          <span className="suspend-tag">{suspendLabel(m.ballRunning, true)}</span>
        )}
        {m.minMax && <span className="line">{m.minMax}</span>}
        {m.line !== undefined && <span className="line">Line {m.line}</span>}
        {m.settled && m.result && <span className="line result">Result: {m.result}</span>}
      </div>
      {off && !hasPrices ? (
        <div className="fancy-suspend" aria-disabled="true">
          <span className="suspend-label">{suspendLabel(m.ballRunning, true)}</span>
        </div>
      ) : (
        <>
          <button
            type="button"
            className="fancy-btn no"
            disabled={!canBet || noPrice === null}
            aria-disabled={!canBet || noPrice === null}
            onClick={() =>
              noPrice !== null &&
              onOpenSlip(slipFor('no', noPrice))
            }
          >
            <span className="side-label">No</span>
            {m.settled || stale ? '—' : (noPrice ?? '—')}
            {!m.settled && !stale && m.no?.amount && <span className="amount">{m.no.amount}</span>}
          </button>
          <button
            type="button"
            className="fancy-btn yes"
            disabled={!canBet || yesPrice === null}
            aria-disabled={!canBet || yesPrice === null}
            onClick={() =>
              yesPrice !== null &&
              onOpenSlip(slipFor('yes', yesPrice))
            }
          >
            <span className="side-label">Yes</span>
            {m.settled || stale ? '—' : (yesPrice ?? '—')}
            {!m.settled && !stale && m.yes?.amount && <span className="amount">{m.yes.amount}</span>}
          </button>
        </>
      )}
    </div>
  )
}
