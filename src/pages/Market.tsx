import { useCallback, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ApiError, fetchBook, fetchEvent, formatLeagueName, formatScore, placeOffer } from '../api'
import type { CricketEvent, ExchangeBook, Market as EventMarket } from '../api'
import { useAuth } from '../auth'
import { DemoBanner, ErrorBox, triggerRefresh, useAutoRefresh } from '../components/Layout'
import { MarketSkeleton } from '../components/loading-skeletons'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import { Separator } from '../components/ui/separator'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../components/ui/sheet'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs'

type FancyCat = 'Popular' | 'Match' | 'Innings' | 'Over' | 'Batsman'

const PREMIUM_TABS: FancyCat[] = ['Popular', 'Match', 'Innings', 'Over', 'Batsman']
const FANCY_TABS = ['All', 'Fancy', 'Ball by Ball', 'Khadda', 'Lottery', 'Odd-Even']

function fancyCategory(m: EventMarket): FancyCat {
  const n = m.name.toLowerCase()
  if (n.includes('over runs')) return 'Over'
  if (n.includes('innings total')) return 'Innings'
  if (n.includes('fall of') || n.includes('wicket')) return 'Match'
  if (n.includes('batsman')) return 'Batsman'
  return 'Popular'
}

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
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [premiumTab, setPremiumTab] = useState<'All' | FancyCat>('All')
  const [fancyTab, setFancyTab] = useState<string>('All')
  const [slip, setSlip] = useState<Slip | null>(null)
  const [stake, setStake] = useState<string>('100')
  const [placing, setPlacing] = useState(false)
  const [slipError, setSlipError] = useState<string | null>(null)
  const [slipDone, setSlipDone] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!eventId) return
    try {
      const [ev, bk] = await Promise.all([
        fetchEvent(eventId),
        fetchBook(eventId).catch(() => null),
      ])
      setEvent(ev)
      setBook(bk)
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
      setSlipError(e instanceof ApiError ? e.message : 'Could not place the offer. Try again.')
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
  const marketOpen = matchWinner ? matchWinner.status === 'open' : event.status !== 'finished'

  // Rows come from the market's own selections — a T20 has no Draw, so never invent one.
  const selections: string[] = matchWinner?.selections?.map((s) => s.name) ?? [event.home, event.away]
  const modelOddsFor = (sel: string): number | null => {
    if (book?.modelOdds && book.modelOdds[sel] !== undefined) return book.modelOdds[sel]
    return matchWinner?.selections?.find((s) => s.name === sel)?.odds ?? null
  }

  const premiumVisible: Array<'All' | FancyCat> = [
    'All',
    ...PREMIUM_TABS.filter((t) => fancyMarkets.some((m) => fancyCategory(m) === t)),
  ]
  const fancyFiltered =
    premiumTab === 'All' ? fancyMarkets : fancyMarkets.filter((m) => fancyCategory(m) === premiumTab)
  const fancyShown = fancyTab === 'All' || fancyTab === 'Fancy' ? fancyFiltered : []

  const stakeNum = Number(stake)
  const stakeValid = Number.isFinite(stakeNum) && stakeNum >= 1
  const backReturn = stakeValid && slip ? stakeNum * slip.odds : 0
  const backProfit = stakeValid && slip ? stakeNum * (slip.odds - 1) : 0
  const layLiability = stakeValid && slip ? stakeNum * (slip.odds - 1) : 0

  return (
    <div>
      <DemoBanner />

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

      {/* ---- Match Odds ---- */}
      <div className="odds-pill-row">
        <span className="odds-pill">Match Odds</span>
        <span className="matched">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
            <rect x="4" y="12" width="4" height="8" rx="1" />
            <rect x="10" y="7" width="4" height="13" rx="1" />
            <rect x="16" y="3" width="4" height="17" rx="1" />
          </svg>
          Matched {book && book.totalMatched > 0 ? `${book.totalMatched.toLocaleString('en-US')} credits` : '—'}
        </span>
      </div>

      {matchWinner ? (
        <table className="odds-table" aria-label="Match Odds">
          <thead>
            <tr>
              <th className="team-h">Selection</th>
              <th className="back-h">Back</th>
              <th className="lay-h">Lay</th>
            </tr>
          </thead>
          <tbody>
            {selections.map((sel) => {
              const entry = book?.book?.[sel]
              const backLevel = entry?.availableToBack?.[0]
              const layLevel = entry?.availableToLay?.[0]
              const model = modelOddsFor(sel)
              const backPrice = backLevel?.odds ?? model
              const layPrice = layLevel?.odds ?? model
              return (
                <tr key={sel}>
                  <td className="team-cell">{sel}</td>
                  <td>
                    <button
                      type="button"
                      className="odds-cell"
                      disabled={!marketOpen || backPrice === null}
                      onClick={() =>
                        backPrice !== null &&
                        openSlip({ marketName: 'Match Winner', selection: sel, side: 'back', odds: backPrice })
                      }
                    >
                      <span className="price">{backPrice === null ? '—' : backPrice}</span>
                      <span className="amount">{backLevel ? `${backLevel.amount} credits` : '—'}</span>
                    </button>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="odds-cell lay"
                      disabled={!marketOpen || layPrice === null}
                      onClick={() =>
                        layPrice !== null &&
                        openSlip({ marketName: 'Match Winner', selection: sel, side: 'lay', odds: layPrice })
                      }
                    >
                      <span className="price">{layPrice === null ? '—' : layPrice}</span>
                      <span className="amount">{layLevel ? `${layLevel.amount} credits` : '—'}</span>
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : (
        <div className="card muted">No Match Winner market for this match yet.</div>
      )}
      <p className="muted small" style={{ margin: '6px 2px 0' }}>
        Prices come from the exchange book; amounts are matched demo credits. Where no offer
        exists, the model price is shown with “—” for the amount.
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
            {selections.map((sel) => (
              <tr key={sel}>
                <td className="team-cell">{sel}</td>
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

      {/* ---- Fancy Bet ---- */}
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
              {premiumVisible.map((t) => (
                <TabsTrigger key={t} value={t}>
                  {t}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>

        {!isLive && fancyMarkets.length === 0 && (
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
          fancyShown.map((m, idx) => {
            // Settled markets arrive WITHOUT selections — guard before reading them.
            const sels = m.selections ?? []
            const overSel = sels.find((s) => /^over/i.test(s.name))
            const underSel = sels.find((s) => /^under/i.test(s.name))
            const settled = m.status === 'settled'
            return (
              <div className="fancy-row" key={`${m.name}-${idx}`}>
                <div className="fancy-name">
                  {m.name}
                  {m.line !== undefined && <span className="line">Line {m.line}</span>}
                  {settled && m.result?.winningSelection && (
                    <span className="line">Result: {m.result.winningSelection}
                      {m.result.actual !== undefined ? ` (actual ${m.result.actual})` : ''}
                    </span>
                  )}
                </div>
                {settled && <Badge variant="outline">Settled</Badge>}
                <button
                  type="button"
                  className="fancy-btn no"
                  disabled={settled || !underSel}
                  onClick={() =>
                    underSel &&
                    openSlip({ marketName: m.name, selection: underSel.name, side: 'back', odds: underSel.odds })
                  }
                >
                  <span className="side-label">No</span>
                  {underSel ? underSel.odds : '—'}
                </button>
                <button
                  type="button"
                  className="fancy-btn yes"
                  disabled={settled || !overSel}
                  onClick={() =>
                    overSel &&
                    openSlip({ marketName: m.name, selection: overSel.name, side: 'back', odds: overSel.odds })
                  }
                >
                  <span className="side-label">Yes</span>
                  {overSel ? overSel.odds : '—'}
                </button>
              </div>
            )
          })}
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
                  {slipError && <ErrorBox message={slipError} />}
                  <div className="sheet-actions">
                    <Button variant="outline" type="button" className="flex-1" onClick={closeSlip}>
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      className="flex-1"
                      disabled={placing || !stakeValid}
                      onClick={placeSlip}
                    >
                      {placing ? 'Placing…' : user ? `Place ${slip.side === 'back' ? 'Back' : 'Lay'} offer` : 'Log in to place'}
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
