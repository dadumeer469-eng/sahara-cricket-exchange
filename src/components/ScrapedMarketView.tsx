import { useState } from 'react'
import { formatLeagueName } from '../api'
import {
  ballClass,
  ordinal,
  scrapedBookmaker,
  scrapedFancyRows,
  scrapedMatchOdds,
  scrapedScoreLines,
} from '../scraped'
import type { ScrapedData } from '../scraped'
import { scoreFromScraped } from '../multisport'
import type { LiveSport } from '../multisport'
import { Badge } from './ui/badge'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import type { FancyCat } from '../scraped'

const PREMIUM_TABS: FancyCat[] = ['Popular', 'Match', 'Innings', 'Over', 'Batsman']
const FANCY_TABS = ['All', 'Fancy', 'Ball by Ball', 'Khadda', 'Lottery', 'Odd-Even']

export interface SlipRequest {
  marketName: string
  selection: string
  side: 'back' | 'lay'
  odds: number
}

interface ScrapedMarketViewProps {
  data: ScrapedData
  home: string
  away: string
  league?: string | null
  venue?: string | null
  matchFormat?: string | null
  statusText?: string | null
  sport: LiveSport
  /** Crex score text, shown only when the snapshot carries no score. */
  crexScoreText?: string | null
  marketOpen: boolean
  maintenanceMode: boolean
  onOpenSlip: (slip: SlipRequest) => void
}

/**
 * The live reference-market display: score header (runs, wickets fallen AND
 * remaining, overs, status), win-% bar, ball-by-ball, Match Odds with prices
 * AND amounts + Matched total, Bookmaker, Fancy rows No/Yes + Premium tabs.
 * Missing sections render as absent, never blank and never a crash. Used by
 * the cricket market page (fresh snapshot overlay) and the scraped-only
 * market page (football / tennis / other).
 */
export function ScrapedMarketView({
  data,
  home,
  away,
  league,
  venue,
  matchFormat,
  statusText,
  sport,
  crexScoreText,
  marketOpen,
  maintenanceMode,
  onOpenSlip,
}: ScrapedMarketViewProps) {
  const [premiumTab, setPremiumTab] = useState<'All' | FancyCat>('All')
  const [fancyTab, setFancyTab] = useState<string>('All')

  const sOdds = scrapedMatchOdds(data)
  const sBook = scrapedBookmaker(data)
  const sFancy = scrapedFancyRows(data)
  const sScore = scrapedScoreLines(data)
  const scoreDisplay = scoreFromScraped(data, sport)

  const oddsSelections = (sOdds?.selections ?? []).map((s) => ({
    team: s.team,
    backPrice: s.back?.price ?? null,
    backAmount: s.back?.amount ?? null,
    layPrice: s.lay?.price ?? null,
    layAmount: s.lay?.amount ?? null,
    suspended: s.suspended,
  }))
  const matchedText = sOdds?.matched ?? '—'
  const bookmakerRows = sBook
    ? sBook.selections.map((s) => ({
        team: s.team,
        backPrice: s.back?.price ?? null,
        layPrice: s.lay?.price ?? null,
        suspended: s.suspended,
      }))
    : oddsSelections.map((s) => ({ team: s.team, backPrice: null, layPrice: null, suspended: true }))

  const premiumVisible: Array<'All' | FancyCat> = [
    'All',
    ...PREMIUM_TABS.filter((t) => sFancy.some((m) => m.category === t)),
  ]
  const fancyFiltered =
    premiumTab === 'All' ? sFancy : sFancy.filter((m) => m.category === premiumTab)
  const fancyShown = fancyTab === 'All' || fancyTab === 'Fancy' ? fancyFiltered : []

  return (
    <div>
      <div className="market-head">
        <h1>
          {home} vs {away}
        </h1>
        <div className="meta">
          {league ? `${formatLeagueName(league)} · ` : ''}
          {matchFormat ? `${matchFormat} · ` : ''}
          {statusText || ''}
          {venue ? ` · ${venue}` : ''}
        </div>
        {scoreDisplay ? (
          <div className="meta" style={{ marginTop: 4, color: 'var(--text)', fontWeight: 700 }}>
            {scoreDisplay.lines.join('  •  ')}
          </div>
        ) : (
          crexScoreText && (
            <div className="meta" style={{ marginTop: 4, color: 'var(--text)', fontWeight: 700 }}>
              {crexScoreText}
            </div>
          )
        )}
        {(scoreDisplay?.statusText || sScore?.statusText) && (
          <div className="meta" style={{ marginTop: 4 }}>
            {scoreDisplay?.statusText ?? sScore?.statusText}
          </div>
        )}
      </div>

      {(data.winProbability?.length ?? 0) > 0 || (data.ballByBall?.length ?? 0) > 0 ? (
        <div>
          {data.winProbability && data.winProbability.length > 0 && (
            <div className="winprob">
              <div className="winprob-labels">
                {data.winProbability.map((w) => (
                  <span key={w.team}>
                    {w.team} <strong>{w.pct}%</strong>
                  </span>
                ))}
              </div>
              <div className="winprob-bar">
                {data.winProbability.map((w, i) => (
                  <span
                    key={w.team}
                    className={`winprob-seg ${i === 0 ? 'first' : 'second'}`}
                    style={{ width: `${w.pct}%` }}
                  />
                ))}
              </div>
            </div>
          )}
          {data.ballByBall && data.ballByBall.length > 0 && (
            <div className="bbb">
              {data.ballByBall.map((ov) => (
                <div className="bbb-over" key={ov.over}>
                  <span className="bbb-label">{ordinal(ov.over)}</span>
                  {ov.balls.map((b, i) => (
                    <span key={`${ov.over}-${i}`} className={`bbb-ball ${ballClass(b)}`}>
                      {b}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* ---- Match Odds ---- */}
      <div className="odds-pill-row">
        <span className="odds-pill">Match Odds</span>
        <span className="matched">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
            <rect x="4" y="12" width="4" height="8" rx="1" />
            <rect x="10" y="7" width="4" height="13" rx="1" />
            <rect x="16" y="3" width="4" height="17" rx="1" />
          </svg>
          Matched {matchedText}
        </span>
      </div>

      {oddsSelections.length > 0 ? (
        <table className="odds-table" aria-label="Match Odds">
          <thead>
            <tr>
              <th className="team-h">Selection</th>
              <th className="back-h">Back</th>
              <th className="lay-h">Lay</th>
            </tr>
          </thead>
          <tbody>
            {oddsSelections.map((row) => (
              <tr key={row.team}>
                <td className="team-cell">{row.team}</td>
                <td>
                  <button
                    type="button"
                    className={`odds-cell${row.suspended ? ' suspended' : ''}`}
                    disabled={!marketOpen || maintenanceMode || row.suspended || row.backPrice === null}
                    onClick={() =>
                      row.backPrice !== null &&
                      onOpenSlip({ marketName: 'Match Winner', selection: row.team, side: 'back', odds: row.backPrice })
                    }
                  >
                    <span className="price">
                      {row.suspended ? 'Suspend' : row.backPrice === null ? '—' : row.backPrice}
                    </span>
                    {!row.suspended && <span className="amount">{row.backAmount ?? '—'}</span>}
                  </button>
                </td>
                <td>
                  <button
                    type="button"
                    className={`odds-cell lay${row.suspended ? ' suspended' : ''}`}
                    disabled={!marketOpen || maintenanceMode || row.suspended || row.layPrice === null}
                    onClick={() =>
                      row.layPrice !== null &&
                      onOpenSlip({ marketName: 'Match Winner', selection: row.team, side: 'lay', odds: row.layPrice })
                    }
                  >
                    <span className="price">
                      {row.suspended ? 'Suspend' : row.layPrice === null ? '—' : row.layPrice}
                    </span>
                    {!row.suspended && <span className="amount">{row.layAmount ?? '—'}</span>}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="card muted">No Match Odds prices live for this match right now.</div>
      )}
      <p className="muted small" style={{ margin: '6px 2px 0' }}>
        Live prices from the reference exchange — amounts as shown.
      </p>

      {/* ---- Bookmaker Market ---- */}
      <div className="market-section">
        <div className="section-header navy">
          <span>Bookmaker Market</span>
          <span className="sub">Zero Commission</span>
        </div>
        <table className="odds-table" aria-label="Bookmaker Market">
          <thead>
            <tr>
              <th className="team-h">Selection</th>
              <th className="back-h">Back</th>
              <th className="lay-h">Lay</th>
            </tr>
          </thead>
          <tbody>
            {bookmakerRows.map((row) => {
              const backOff = row.suspended || row.backPrice === null
              const layOff = row.suspended || row.layPrice === null
              return (
                <tr key={row.team}>
                  <td className="team-cell">{row.team}</td>
                  <td>
                    <button type="button" className={backOff ? 'odds-cell suspended' : 'odds-cell static'} disabled>
                      <span className="price">{backOff ? 'Suspend' : row.backPrice}</span>
                    </button>
                  </td>
                  <td>
                    <button type="button" className={layOff ? 'odds-cell lay suspended' : 'odds-cell lay static'} disabled>
                      <span className="price">{layOff ? 'Suspend' : row.layPrice}</span>
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!sBook && (
          <p className="muted small" style={{ margin: '6px 2px 0' }}>
            Bookmaker prices are suspended — there is no bookmaker feed for this match.
          </p>
        )}
      </div>

      {/* ---- Fancy Bet ---- */}
      <div className="market-section">
        <div className="section-header teal">
          <span>Fancy Bet</span>
          <span className="sub">{sFancy.length > 0 ? 'Live prices — amounts as shown' : 'Odds only — no invented amounts'}</span>
        </div>
        <Tabs value={fancyTab} onValueChange={setFancyTab} className="my-2.5 gap-0">
          <TabsList aria-label="Fancy categories">
            {FANCY_TABS.map((t) => (
              <TabsTrigger
                key={t}
                value={t}
                className="data-active:border-[var(--teal)] data-active:bg-[var(--teal)]"
              >
                {t}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-2" style={{ margin: '10px 0' }}>
          <span className="small" style={{ fontWeight: 800, color: 'var(--orange)', whiteSpace: 'nowrap' }}>
            Premium Cricket
          </span>
          <Tabs
            value={premiumTab}
            onValueChange={(v) => setPremiumTab(v as 'All' | FancyCat)}
            className="min-w-0 flex-1 gap-0"
          >
            <TabsList aria-label="Premium Cricket">
              {premiumVisible.map((t) => (
                <TabsTrigger key={t} value={t}>
                  {t}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        {fancyTab !== 'All' && fancyTab !== 'Fancy' && (
          <div className="card muted">
            No markets in the “{fancyTab}” category — fancy markets come from live limited-overs matches.
          </div>
        )}
        {(fancyTab === 'All' || fancyTab === 'Fancy') &&
          fancyShown.map((m, idx) => (
            <div className="fancy-row" key={`${m.name}-${idx}`}>
              <div className="fancy-name">
                {m.name}
                {m.line !== undefined && <span className="line">Line {m.line}</span>}
                {m.settled && m.result && <span className="line">Result: {m.result}</span>}
              </div>
              {m.settled && <Badge variant="outline">Settled</Badge>}
              <button
                type="button"
                className="fancy-btn no"
                disabled={m.settled || maintenanceMode || !m.no}
                onClick={() =>
                  m.no &&
                  onOpenSlip({ marketName: m.name, selection: `${m.name} (No)`, side: 'back', odds: m.no.price })
                }
              >
                <span className="side-label">No</span>
                {m.no ? m.no.price : '—'}
                {m.no?.amount && <span className="amount">{m.no.amount}</span>}
              </button>
              <button
                type="button"
                className="fancy-btn yes"
                disabled={m.settled || maintenanceMode || !m.yes}
                onClick={() =>
                  m.yes &&
                  onOpenSlip({ marketName: m.name, selection: `${m.name} (Yes)`, side: 'back', odds: m.yes.price })
                }
              >
                <span className="side-label">Yes</span>
                {m.yes ? m.yes.price : '—'}
                {m.yes?.amount && <span className="amount">{m.yes.amount}</span>}
              </button>
            </div>
          ))}
        {(fancyTab === 'All' || fancyTab === 'Fancy') && fancyShown.length === 0 && (
          <div className="card muted">No fancy markets in this category for this match.</div>
        )}
      </div>
    </div>
  )
}
