// My Bets (design-spec §7.3): two sub-tabs — Open Bets | Positions —
// plus the existing My Offers tab. Positions come from GET
// /exchange/positions (server truth); while that endpoint is undeployed
// the client stopgap aggregates /bets + /exchange/my-offers (approximate —
// labelled as such). Only the logged-in user's own figures, ever.
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ApiError,
  cancelOffer,
  fetchEvents,
  fetchMyBets,
  fetchMyOffers,
  fetchPositions,
} from '../api'
import type { Bet, CricketEvent, Offer } from '../api'
import { useAuth } from '../auth'
import { NoticeBanner, ErrorBox, Loading, useAutoRefresh } from '../components/Layout'
import { Button } from '../components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs'
import { computeStopgapPositions, formatRs, parsePositionsResponse, plClass } from '../positions'
import type { PositionGroup } from '../positions'

export function Multi() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'bets' | 'positions' | 'offers'>('bets')
  const [bets, setBets] = useState<Bet[]>([])
  const [offers, setOffers] = useState<Offer[]>([])
  const [positions, setPositions] = useState<PositionGroup[]>([])
  const [positionsStopgap, setPositionsStopgap] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [actionMsg, setActionMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!user) {
      setLoaded(true)
      return
    }
    try {
      const [b, o, ev] = await Promise.all([
        fetchMyBets(),
        fetchMyOffers(),
        fetchEvents().catch(() => [] as CricketEvent[]),
      ])
      setBets(b)
      setOffers(o)
      const raw = await fetchPositions()
      if (raw !== null) {
        setPositions(parsePositionsResponse(raw, ev) ?? [])
        setPositionsStopgap(false)
      } else {
        setPositions(computeStopgapPositions(b, o, ev))
        setPositionsStopgap(true)
      }
      setError(null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load your bets.')
    } finally {
      setLoaded(true)
    }
  }, [user])

  // Auth resolves after mount: re-run once the user is known.
  useEffect(() => {
    if (user) load()
  }, [user, load])

  useAutoRefresh(load)

  const cancel = async (offerId: string) => {
    setActionMsg(null)
    try {
      await cancelOffer(offerId)
      setActionMsg('Offer cancelled — escrow refunded to your balance.')
      load()
    } catch (e) {
      setActionMsg(e instanceof ApiError ? e.message : 'Could not cancel the offer.')
    }
  }

  if (!user) {
    return (
      <div>
        <NoticeBanner />
        <h1 className="section-title" style={{ marginTop: 4 }}>My Bets</h1>
        <div className="card">
          <p className="muted">Log in to see your bets and offers.</p>
          <Button type="button" onClick={() => navigate('/login')}>
            Log in
          </Button>
        </div>
      </div>
    )
  }

  const openBets = bets.filter(
    (b) => !['settled', 'won', 'lost', 'void', 'cancelled'].includes((b.status || '').toLowerCase()),
  )
  const settledBets = bets.filter((b) =>
    ['settled', 'won', 'lost', 'void'].includes((b.status || '').toLowerCase()),
  )

  return (
    <div>
      <NoticeBanner />
      <h1 className="section-title" style={{ marginTop: 4 }}>My Bets &amp; Offers</h1>
      <Tabs value={tab} onValueChange={(v) => setTab(v as 'bets' | 'positions' | 'offers')} className="my-2.5 gap-0">
        <TabsList aria-label="My bets and offers">
          <TabsTrigger value="bets">Open Bets</TabsTrigger>
          <TabsTrigger value="positions">Positions</TabsTrigger>
          <TabsTrigger value="offers">My Offers</TabsTrigger>
        </TabsList>
      </Tabs>

      {error && <ErrorBox message={error} />}
      {actionMsg && <div className="card">{actionMsg}</div>}
      {!loaded && <Loading />}

      {loaded && tab === 'bets' && (
        <>
          {openBets.length === 0 && settledBets.length === 0 ? (
            <div className="card muted">No bets yet. Open a match and tap a Back or Lay price to place one.</div>
          ) : (
            <>
              {openBets.length > 0 && (
                <div className="table-wrap card">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Market</th>
                        <th>Selection</th>
                        <th>Odds</th>
                        <th>Stake</th>
                        <th>Return</th>
                        <th>Win / Lose</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {openBets.map((b) => {
                        const win = b.stake * (b.odds - 1)
                        return (
                          <tr key={b.id}>
                            <td>{b.market}</td>
                            <td>{b.selection}</td>
                            <td>{b.odds}</td>
                            <td>{b.stake}</td>
                            <td>{b.potential_return}</td>
                            <td>
                              <span className={`pl-${plClass(win)}`}>Wins {formatRs(win)}</span>
                              {' / '}
                              <span className="pl-loss">Loses {formatRs(-b.stake)}</span>
                            </td>
                            <td>{b.status}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {settledBets.length > 0 && (
                <>
                  <h2 className="section-title">Settled</h2>
                  <div className="table-wrap card" style={{ opacity: 0.6 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Market</th>
                          <th>Selection</th>
                          <th>Odds</th>
                          <th>Stake</th>
                          <th>Result</th>
                        </tr>
                      </thead>
                      <tbody>
                        {settledBets.map((b) => {
                          const st = (b.status || '').toLowerCase()
                          const won = st === 'won' || (st === 'settled' && b.potential_return > b.stake)
                          const final = won ? b.potential_return - b.stake : -b.stake
                          return (
                            <tr key={b.id}>
                              <td>{b.market}</td>
                              <td>{b.selection}</td>
                              <td>{b.odds}</td>
                              <td>{b.stake}</td>
                              <td>
                                <span className={`pl-${plClass(final)}`}>
                                  {won ? 'Won ' : 'Lost '}
                                  {formatRs(final)}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}

      {loaded && tab === 'positions' && (
        <>
          {positions.length === 0 ? (
            <div className="card muted">
              No open positions. Place a bet and your per-team profit/loss will show here.
            </div>
          ) : (
            <>
              {positionsStopgap && (
                <p className="muted small" style={{ margin: '0 2px 8px' }}>
                  Positions are estimated from your open bets until the server positions
                  endpoint is live — matched-pair odds may differ slightly.
                </p>
              )}
              {positions.map((g) => (
                <div className="card position-card" key={`${g.eventId}|${g.market}|${g.selection ?? ''}`}>
                  <div className="position-head">
                    <div className="position-title">{g.eventLabel}</div>
                    <div className="muted small">
                      {g.market}
                      {g.selection ? ` · ${g.selection}` : ''}
                    </div>
                  </div>
                  {g.selections.map((s) => (
                    <div className="position-row" key={s.selection}>
                      <span>{s.selection}</span>
                      <span className={`pl-${plClass(s.ifWins)}`}>
                        If {s.selection} wins: {formatRs(s.ifWins)}
                      </span>
                    </div>
                  ))}
                  <div className="position-foot muted small">
                    Open bets: {g.openBets} • Total staked: Rs {Math.round(g.totalStaked).toLocaleString('en-US')}
                  </div>
                </div>
              ))}
            </>
          )}
        </>
      )}

      {loaded && tab === 'offers' && (
        <>
          {offers.length === 0 ? (
            <div className="card muted">No resting offers. Offers you place on the exchange appear here.</div>
          ) : (
            <div className="table-wrap card">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Selection</th>
                    <th>Side</th>
                    <th>Odds</th>
                    <th>Stake</th>
                    <th>Matched</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {offers.map((o) => (
                    <tr key={o.id}>
                      <td>{o.selection}</td>
                      <td>{o.side}</td>
                      <td>{o.odds}</td>
                      <td>{o.stake}</td>
                      <td>{o.matched ?? o.matchedStake ?? 0}</td>
                      <td>{o.status ?? 'open'}</td>
                      <td>
                        {(o.status === 'open' || o.status === 'partially_matched' || !o.status) && (
                          <Button size="sm" variant="outline" type="button" onClick={() => cancel(o.id)}>
                            Cancel
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      <p className="muted small">
        All amounts are virtual credits. <Link to="/account" className="link-44">Account &amp; wallet</Link>
      </p>
    </div>
  )
}
