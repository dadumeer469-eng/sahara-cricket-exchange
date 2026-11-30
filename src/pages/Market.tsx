import { useCallback, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ApiError, fetchBook, fetchEvent, fetchScrapedRates, formatLeagueName, formatScore, placeOffer } from '../api'
import type { CricketEvent, ExchangeBook } from '../api'
import { useAuth } from '../auth'
import { DemoBanner, ErrorBox, triggerRefresh, useAutoRefresh, useSiteSettings } from '../components/Layout'
import { MarketSkeleton } from '../components/loading-skeletons'
import { isFreshSnapshot, modelFancyToDisplay, pickScrapedSnapshot } from '../scraped'
import type { FancyCat, FancyDisplayRow, ScrapedSnapshot } from '../scraped'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs'
import { BetSlipSheet } from '../components/BetSlipSheet'
import type { SlipState } from '../components/BetSlipSheet'
import { ScrapedMarketView } from '../components/ScrapedMarketView'
import type { SlipRequest } from '../components/ScrapedMarketView'

const PREMIUM_TABS: FancyCat[] = ['Popular', 'Match', 'Innings', 'Over', 'Batsman']
const FANCY_TABS = ['All', 'Fancy', 'Ball by Ball', 'Khadda', 'Lottery', 'Odd-Even']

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
  const [slip, setSlip] = useState<SlipState | null>(null)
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

  const openSlip = (s: SlipRequest) => {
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
  const sData = scraped?.data ?? null

  // Fail-closed bet validation: placing is allowed only while a FRESH scraped
  // snapshot exists for this event (same 60s rule as the display). `scraped`
  // is already null when stale (pickScrapedSnapshot), isFreshSnapshot makes
  // the rule explicit here. Display fallback is untouched — model odds still
  // show when this is false.
  const liveRatesAvailable = isFreshSnapshot(scraped)

  // ---- Model fallback (only rendered when no fresh scraped snapshot) ----
  const modelSelections: string[] = matchWinner?.selections?.map((s) => s.name) ?? [event.home, event.away]
  const modelOddsFor = (sel: string): number | null => {
    if (book?.modelOdds && book.modelOdds[sel] !== undefined) return book.modelOdds[sel]
    return matchWinner?.selections?.find((s) => s.name === sel)?.odds ?? null
  }
  const modelOddsSelections = modelSelections.map((sel) => {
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
  const modelMatchedText =
    book && book.totalMatched > 0 ? `${book.totalMatched.toLocaleString('en-US')} credits` : '—'
  const modelMarketOpen = matchWinner ? matchWinner.status === 'open' : event.status !== 'finished'
  const modelFancy: FancyDisplayRow[] = fancyMarkets.map(modelFancyToDisplay)
  const modelPremiumVisible: Array<'All' | FancyCat> = [
    'All',
    ...PREMIUM_TABS.filter((t) => modelFancy.some((m) => m.category === t)),
  ]
  const modelFancyFiltered =
    premiumTab === 'All' ? modelFancy : modelFancy.filter((m) => m.category === premiumTab)
  const modelFancyShown = fancyTab === 'All' || fancyTab === 'Fancy' ? modelFancyFiltered : []

  return (
    <div>
      <DemoBanner />
      {maintenanceMode && (
        <div className="error-box" role="alert">
          Maintenance mode is on — placing bets and offers is disabled.
        </div>
      )}

      {sData ? (
        <ScrapedMarketView
          data={sData}
          home={event.home}
          away={event.away}
          league={event.league}
          venue={event.venue}
          matchFormat={event.matchFormat}
          statusText={event.statusText}
          sport="cricket"
          crexScoreText={formatScore(event.score) || null}
          marketOpen={event.status !== 'finished'}
          maintenanceMode={maintenanceMode}
          onOpenSlip={openSlip}
        />
      ) : (
        <div>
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
            {formatScore(event.score) && (
              <div className="meta" style={{ marginTop: 4, color: 'var(--text)', fontWeight: 700 }}>
                {formatScore(event.score)}
              </div>
            )}
          </div>

          <div className="odds-pill-row">
            <span className="odds-pill">Match Odds</span>
            <span className="matched">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
                <rect x="4" y="12" width="4" height="8" rx="1" />
                <rect x="10" y="7" width="4" height="13" rx="1" />
                <rect x="16" y="3" width="4" height="17" rx="1" />
              </svg>
              Matched {modelMatchedText}
            </span>
          </div>

          {matchWinner !== null ? (
            <table className="odds-table" aria-label="Match Odds">
              <thead>
                <tr>
                  <th className="team-h">Selection</th>
                  <th className="back-h">Back</th>
                  <th className="lay-h">Lay</th>
                </tr>
              </thead>
              <tbody>
                {modelOddsSelections.map((row) => (
                  <tr key={row.team}>
                    <td className="team-cell">{row.team}</td>
                    <td>
                      <button
                        type="button"
                        className="odds-cell"
                        disabled={!modelMarketOpen || maintenanceMode || row.backPrice === null}
                        onClick={() =>
                          row.backPrice !== null &&
                          openSlip({ marketName: 'Match Winner', selection: row.team, side: 'back', odds: row.backPrice })
                        }
                      >
                        <span className="price">{row.backPrice === null ? '—' : row.backPrice}</span>
                        <span className="amount">{row.backAmount ?? '—'}</span>
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="odds-cell lay"
                        disabled={!modelMarketOpen || maintenanceMode || row.layPrice === null}
                        onClick={() =>
                          row.layPrice !== null &&
                          openSlip({ marketName: 'Match Winner', selection: row.team, side: 'lay', odds: row.layPrice })
                        }
                      >
                        <span className="price">{row.layPrice === null ? '—' : row.layPrice}</span>
                        <span className="amount">{row.layAmount ?? '—'}</span>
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
            Prices come from the exchange book; amounts are matched demo credits. Where no offer exists, the model price is shown with “—” for the amount.
          </p>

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
                {modelOddsSelections.map((row) => (
                  <tr key={row.team}>
                    <td className="team-cell">{row.team}</td>
                    <td>
                      <button type="button" className="odds-cell suspended" disabled>
                        <span className="price">Suspend</span>
                      </button>
                    </td>
                    <td>
                      <button type="button" className="odds-cell lay suspended" disabled>
                        <span className="price">Suspend</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small" style={{ margin: '6px 2px 0' }}>
              Bookmaker prices are suspended — there is no bookmaker feed in this learning demo.
            </p>
          </div>

          <div className="market-section">
            <div className="section-header teal">
              <span>Fancy Bet</span>
              <span className="sub">Odds only — no invented amounts</span>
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
                  {modelPremiumVisible.map((t) => (
                    <TabsTrigger key={t} value={t}>
                      {t}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>

            {!isLive && modelFancy.length === 0 && (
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
              modelFancyShown.map((m, idx) => (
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
            {(fancyTab === 'All' || fancyTab === 'Fancy') && isLive && modelFancyShown.length === 0 && (
              <div className="card muted">No fancy markets in this category for this match.</div>
            )}
          </div>
        </div>
      )}

      <BetSlipSheet
        slip={slip}
        stake={stake}
        onStakeChange={setStake}
        placing={placing}
        slipError={slipError}
        slipDone={slipDone}
        user={user}
        liveRatesAvailable={liveRatesAvailable}
        bettingAvailable={true}
        maintenanceMode={maintenanceMode}
        eventLabel={`${event.home} vs ${event.away}`}
        onClose={closeSlip}
        onPlace={placeSlip}
      />
    </div>
  )
}
