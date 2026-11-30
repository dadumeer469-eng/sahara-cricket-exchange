import { useCallback, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ApiError, fetchBook, fetchEvent, fetchScrapedRates, formatLeagueName, formatScore, placeOffer } from '../api'
import type { CricketEvent, ExchangeBook } from '../api'
import { useAuth } from '../auth'
import { DemoBanner, ErrorBox, triggerRefresh, useAutoRefresh, useSiteSettings } from '../components/Layout'
import { MarketSkeleton } from '../components/loading-skeletons'
import {
  ballClass,
  isFreshSnapshot,
  modelFancyToDisplay,
  ordinal,
  pickScrapedSnapshot,
  scrapedBookmaker,
  scrapedFancyRows,
  scrapedMatchOdds,
  scrapedScoreLines,
} from '../scraped'
import type { FancyCat, FancyDisplayRow, ScrapedSnapshot } from '../scraped'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import { Separator } from '../components/ui/separator'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../components/ui/sheet'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs'

const PREMIUM_TABS: FancyCat[] = ['Popular', 'Match', 'Innings', 'Over', 'Batsman']
const FANCY_TABS = ['All', 'Fancy', 'Ball by Ball', 'Khadda', 'Lottery', 'Odd-Even']

interface Slip {
  marketName: string
  selection: string
  side: 'back' | 'lay'
  odds: number
}

export function Market() {
  const { eventId } = useParams<{ eventId: string }>()
  const { user, refreshUser } = useAuth()
  const navigate = useNavigate()
  const [event, setEvent] = useState<CricketEvent | null>(null)
  const [book, setBook] = useState<ExchangeBook | null>(null)
  const [scraped, setScraped] = useState<ScrapedSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [premiumTab, setPremiumTab] = useState<'All' | FancyCat>('All')
  const [fancyTab, setFancyTab] = useState<string>('All')
  const [slip, setSlip] = useState<Slip | null>(null)
  const [stake, setStake] = useState<string>('100')
  const [placing, setPlacing] = useState(false)
  const [slipError, setSlipError] = useState<string | null>(null)
  const [slipDone, setSlipDone] = useState<string | null>(null)
  const siteSettings = useSiteSettings()
  const maintenanceMode = siteSettings?.maintenanceMode === true

  const load = useCallback(async () => {
    if (!eventId) return
    try {
      const [ev, bk, snaps] = await Promise.all([
        fetchEvent(eventId),
        fetchBook(eventId).catch(() => null),
        // A scraped-endpoint failure must never break the market page.
        fetchScrapedRates().catch(() => []),
      ])
      setEvent(ev)
      setBook(bk)
      // Scraped data only ever describes a live match — never apply it to an
      // upcoming/finished event that happens to share the same team names.
      const live = ev.live || ev.status === 'live'
      setScraped(live ? pickScrapedSnapshot(snaps, ev.home, ev.away) : null)
      setError(null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load this market.')
    } finally {
      setLoaded(true)
    }
  }, [eventId])

  useAutoRefresh(load)

  const openSlip = (s: Slip) => {
    setSlip(s)
    setStake('100')
    setSlipError(null)
    setSlipDone(null)
  }

  const closeSlip = () => {
    setSlip(null)
    setSlipError(null)
    setSlipDone(null)
  }

  const placeSlip = async () => {
    if (!slip || !eventId) return
    if (maintenanceMode) {
      setSlipError('Maintenance mode is on — placing bets is disabled.')
      return
    }
    // Fail-closed bet validation (UX mirror of the backend rule): no fresh
    // scraped snapshot for this event means no placing at all. The backend
    // remains the authority — this only stops a doomed request early.
    if (!isFreshSnapshot(scraped)) {
      setSlipError('Live rates unavailable — betting paused for this match')
      return
    }
    if (!user) {
      navigate('/login')
      return
    }
    const stakeNum = Number(stake)
    if (!Number.isFinite(stakeNum) || stakeNum < 1) {
      setSlipError('Enter a stake of at least 1 credit (demo).')
      return
    }
    setPlacing(true)
    setSlipError(null)
    try {
      await placeOffer(eventId, slip.selection, slip.side, slip.odds, stakeNum)
      setSlipDone(
        `${slip.side === 'back' ? 'Back' : 'Lay'} offer placed: ${slip.selection} @ ${slip.odds} for ${stakeNum} credits (demo).`,
      )
      await refreshUser()
      triggerRefresh()
      load()
    } catch (e) {
      // Fail-closed bet validation: the backend rejects with 409 + a code.
      // Show the SERVER's message verbatim inside the slip (prominent
      // ErrorBox, slip stays open so the user can retry or close it).
      if (e instanceof ApiError && (e.code === 'RATE_MISMATCH' || e.code === 'RATE_UNAVAILABLE')) {
        setSlipError(e.message)
      } else {
        setSlipError(e instanceof ApiError ? e.message : 'Could not place the offer. Try again.')
      }
    } finally {
      setPlacing(false)
    }
  }

  if (!loaded) {
    return (
      <div>
        <DemoBanner />
        <MarketSkeleton />
      </div>
    )
  }

  if (error || !event) {
    return (
      <div>
        <DemoBanner />
        <ErrorBox message={error || 'Match not found.'} />
        <Button variant="secondary" type="button" onClick={() => navigate('/in-play')}>
          Back to In-Play
        </Button>
      </div>
    )
  }

  const markets = event.markets ?? []
  const matchWinner =
    markets.find((m) => m.kind === 'matchWinner' || m.name === 'Match Winner') ?? null
  const fancyMarkets = markets.filter((m) => m !== matchWinner)
  const isLive = event.live || event.status === 'live'

  // ---- Display data: a FRESH scraped snapshot wins, otherwise the model ----
  // Each section falls back independently, so a snapshot missing one section
  // never takes the whole page down.
  const sData = scraped?.data ?? null
  const sOdds = sData ? scrapedMatchOdds(sData) : null
  const sBook = sData ? scrapedBookmaker(sData) : null
  const sFancy = sData ? scrapedFancyRows(sData) : []
  const sScore = sData ? scrapedScoreLines(sData) : null

  // Fail-closed bet validation: placing is allowed only while a FRESH scraped
  // snapshot exists for this event (same 60s rule as the display). `scraped`
  // is already null when stale (pickScrapedSnapshot), isFreshSnapshot makes
  // the rule explicit here. Display fallback is untouched — model odds still
  // show when this is false.
  const liveRatesAvailable = isFreshSnapshot(scraped)

  const marketOpen = sOdds
    ? event.status !== 'finished'
    : matchWinner
      ? matchWinner.status === 'open'
      : event.status !== 'finished'

  // Rows come from the market's own selections — a T20 has no Draw, so never invent one.
  const modelSelections: string[] = matchWinner?.selections?.map((s) => s.name) ?? [event.home, event.away]
  const modelOddsFor = (sel: string): number | null => {
    if (book?.modelOdds && book.modelOdds[sel] !== undefined) return book.modelOdds[sel]
    return matchWinner?.selections?.find((s) => s.name === sel)?.odds ?? null
  }

  interface OddsDisplaySel {
    team: string
    backPrice: number | null
    backAmount: string | null
    layPrice: number | null
    layAmount: string | null
    suspended: boolean
  }
  const oddsSelections: OddsDisplaySel[] = sOdds
    ? sOdds.selections.map((s) => ({
        team: s.team,
        backPrice: s.back?.price ?? null,
        backAmount: s.back?.amount ?? null,
        layPrice: s.lay?.price ?? null,
        layAmount: s.lay?.amount ?? null,
        suspended: s.suspended,
      }))
    : modelSelections.map((sel) => {
        const entry = book?.book?.[sel]
        const backLevel = entry?.availableToBack?.[0]
        const layLevel = entry?.availableToLay?.[0]
        const model = modelOddsFor(sel)
        return {
          team: sel,
          backPrice: backLevel?.odds ?? model,
          backAmount: backLevel ? `${backLevel.amount} credits` : null,
          layPrice: layLevel?.odds ?? model,
          layAmount: layLevel ? `${layLevel.amount} credits` : null,
          suspended: false,
        }
      })
  const showOddsTable = sOdds !== null || matchWinner !== null

  const matchedText = sOdds?.matched
    ? sOdds.matched
    : book && book.totalMatched > 0
      ? `${book.totalMatched.toLocaleString('en-US')} credits`
      : '—'

  // Bookmaker: scraped prices when present, otherwise Suspend everywhere.
  const bookmakerRows: Array<{
    team: string
    backPrice: number | null
    layPrice: number | null
    suspended: boolean
  }> = sBook
    ? sBook.selections.map((s) => ({
        team: s.team,
        backPrice: s.back?.price ?? null,
        layPrice: s.lay?.price ?? null,
        suspended: s.suspended,
      }))
    : oddsSelections.map((s) => ({ team: s.team, backPrice: null, layPrice: null, suspended: true }))

  // Fancy Bet: scraped rows when present, otherwise the model markets.
  const fancyDisplay: FancyDisplayRow[] =
    sFancy.length > 0 ? sFancy : fancyMarkets.map(modelFancyToDisplay)
  const premiumVisible: Array<'All' | FancyCat> = [
    'All',
    ...PREMIUM_TABS.filter((t) => fancyDisplay.some((m) => m.category === t)),
  ]
  const fancyFiltered =
    premiumTab === 'All' ? fancyDisplay : fancyDisplay.filter((m) => m.category === premiumTab)
  const fancyShown = fancyTab === 'All' || fancyTab === 'Fancy' ? fancyFiltered : []

  const stakeNum = Number(stake)
  const stakeValid = Number.isFinite(stakeNum) && stakeNum >= 1
  const backReturn = stakeValid && slip ? stakeNum * slip.odds : 0
  const backProfit = stakeValid && slip ? stakeNum * (slip.odds - 1) : 0
  const layLiability = stakeValid && slip ? stakeNum * (slip.odds - 1) : 0

  return (
    <div>
      <DemoBanner />
      {maintenanceMode && (
        <div className="error-box" role="alert">
          Maintenance mode is on — placing bets and offers is disabled.
        </div>
      )}

      <div className="market-head">
        <h1>
          {event.home} vs {event.away}
        </h1>
        <div className="meta">
          {event.league ? `${formatLeagueName(event.league)} · ` : ''}
          {event.matchFormat ? `${event.matchFormat} · ` : ''}
          {event.statusText || event.status}
          {event.venue ? ` · ${event.venue}` : ''}
        </div>
        {sScore ? (
          <div className="meta" style={{ marginTop: 4, color: 'var(--text)', fontWeight: 700 }}>
            {sScore.innings.join('  •  ')}
          </div>
        ) : (
          formatScore(event.score) && (
            <div className="meta" style={{ marginTop: 4, color: 'var(--text)', fontWeight: 700 }}>
              {formatScore(event.score)}
            </div>
          )
        )}
        {sScore?.statusText && (
          <div className="meta" style={{ marginTop: 4 }}>
            {sScore.statusText}
          </div>
        )}
      </div>

      {/* ---- Scraped live block: win % + ball-by-ball (reference market page) ---- */}
      {sData && ((sData.winProbability?.length ?? 0) > 0 || (sData.ballByBall?.length ?? 0) > 0) && (
        <div>
          {sData.winProbability && sData.winProbability.length > 0 && (
            <div className="winprob">
              <div className="winprob-labels">
                {sData.winProbability.map((w) => (
                  <span key={w.team}>
                    {w.team} <strong>{w.pct}%</strong>
                  </span>
                ))}
              </div>
              <div className="winprob-bar">
                {sData.winProbability.map((w, i) => (
                  <span
                    key={w.team}
                    className={`winprob-seg ${i === 0 ? 'first' : 'second'}`}
                    style={{ width: `${w.pct}%` }}
                  />
                ))}
              </div>
            </div>
          )}
          {sData.ballByBall && sData.ballByBall.length > 0 && (
            <div className="bbb">
              {sData.ballByBall.map((ov) => (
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
      )}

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

      {showOddsTable ? (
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
                      openSlip({ marketName: 'Match Winner', selection: row.team, side: 'back', odds: row.backPrice })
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
                      openSlip({ marketName: 'Match Winner', selection: row.team, side: 'lay', odds: row.layPrice })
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
        <div className="card muted">No Match Winner market for this match yet.</div>
      )}
      <p className="muted small" style={{ margin: '6px 2px 0' }}>
        {sOdds
          ? 'Live prices from the reference exchange — amounts as shown.'
          : 'Prices come from the exchange book; amounts are matched demo credits. Where no offer exists, the model price is shown with “—” for the amount.'}
      </p>

      {/* ---- Bookmaker Market (honest: no feed) ---- */}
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
                    <button
                      type="button"
                      className={backOff ? 'odds-cell suspended' : 'odds-cell static'}
                      disabled
                    >
                      <span className="price">{backOff ? 'Suspend' : row.backPrice}</span>
                    </button>
                  </td>
                  <td>
                    <button
                      type="button"
                      className={layOff ? 'odds-cell lay suspended' : 'odds-cell lay static'}
                      disabled
                    >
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
            Bookmaker prices are suspended — there is no bookmaker feed in this learning demo.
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

        {!isLive && fancyDisplay.length === 0 && (
          <div className="card muted">
            Fancy markets open when a limited-overs match is live.
          </div>
        )}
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
                  openSlip({ marketName: m.name, selection: `${m.name} (No)`, side: 'back', odds: m.no.price })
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
                  openSlip({ marketName: m.name, selection: `${m.name} (Yes)`, side: 'back', odds: m.yes.price })
                }
              >
                <span className="side-label">Yes</span>
                {m.yes ? m.yes.price : '—'}
                {m.yes?.amount && <span className="amount">{m.yes.amount}</span>}
              </button>
            </div>
          ))}
        {(fancyTab === 'All' || fancyTab === 'Fancy') && isLive && fancyShown.length === 0 && (
          <div className="card muted">No fancy markets in this category for this match.</div>
        )}
      </div>

      {/* ---- Bet slip (shadcn Sheet, bottom) ---- */}
      <Sheet open={slip !== null} onOpenChange={(open) => { if (!open) closeSlip() }}>
        <SheetContent side="bottom" className="sheet mx-auto">
          {slip && (
            <>
              <span className={`slip-side ${slip.side}`}>{slip.side === 'back' ? 'BACK' : 'LAY'}</span>
              <SheetHeader className="gap-1 p-0">
                <SheetTitle className="text-[17px] font-extrabold">{slip.selection}</SheetTitle>
                <SheetDescription className="text-[13px] text-[var(--muted)]">
                  {slip.marketName} · {event.home} vs {event.away} · Odds {slip.odds}
                </SheetDescription>
              </SheetHeader>

              {slipDone ? (
                <>
                  <div className="card" style={{ marginBottom: 0 }}>{slipDone}</div>
                  <div className="sheet-actions">
                    <Button variant="secondary" type="button" className="flex-1" onClick={closeSlip}>
                      Done
                    </Button>
                    <Button type="button" className="flex-1" onClick={() => navigate('/multi')}>
                      View my bets
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="field">
                    <Label htmlFor="slip-stake">Stake (credits, demo)</Label>
                    <Input
                      id="slip-stake"
                      type="number"
                      min={1}
                      step={1}
                      value={stake}
                      onChange={(e) => setStake(e.target.value)}
                      placeholder="100"
                    />
                  </div>
                  <div className="slip-figures">
                    {slip.side === 'back' ? (
                      <>
                        <div className="slip-figure">
                          <div className="k">Return if wins</div>
                          <div className="v">{stakeValid ? backReturn.toFixed(2) : '—'}</div>
                        </div>
                        <div className="slip-figure">
                          <div className="k">Profit</div>
                          <div className="v">{stakeValid ? backProfit.toFixed(2) : '—'}</div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="slip-figure">
                          <div className="k">Liability</div>
                          <div className="v">{stakeValid ? layLiability.toFixed(2) : '—'}</div>
                        </div>
                        <div className="slip-figure">
                          <div className="k">Win if selection loses</div>
                          <div className="v">{stakeValid ? stakeNum.toFixed(2) : '—'}</div>
                        </div>
                      </>
                    )}
                  </div>
                  <Separator />
                  {!user && (
                    <p className="muted small">
                      You need to log in to place a bet. Demo login: demo@sahara.local / demo1234.
                    </p>
                  )}
                  {!liveRatesAvailable && (
                    <p className="muted small" role="status">
                      Live rates unavailable — betting is paused for this match. Betting resumes
                      when live rates return.
                    </p>
                  )}
                  {slipError && <ErrorBox message={slipError} />}
                  <div className="sheet-actions">
                    <Button variant="outline" type="button" className="flex-1" onClick={closeSlip}>
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      className="flex-1"
                      disabled={placing || maintenanceMode || !stakeValid || !liveRatesAvailable}
                      onClick={placeSlip}
                    >
                      {placing
                        ? 'Placing…'
                        : !liveRatesAvailable
                          ? 'Live rates unavailable — betting paused'
                          : user
                            ? `Place ${slip.side === 'back' ? 'Back' : 'Lay'} offer`
                            : 'Log in to place'}
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  )
}
