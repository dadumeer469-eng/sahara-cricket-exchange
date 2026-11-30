import { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, cancelOffer, fetchMyBets, fetchMyOffers } from '../api'
import type { Bet, Offer } from '../api'
import { useAuth } from '../auth'
import { DemoBanner, ErrorBox, Loading, useAutoRefresh } from '../components/Layout'

export function Multi() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'bets' | 'offers'>('bets')
  const [bets, setBets] = useState<Bet[]>([])
  const [offers, setOffers] = useState<Offer[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [actionMsg, setActionMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!user) {
      setLoaded(true)
      return
    }
    try {
      const [b, o] = await Promise.all([fetchMyBets(), fetchMyOffers()])
      setBets(b)
      setOffers(o)
      setError(null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load your bets.')
    } finally {
      setLoaded(true)
    }
  }, [user])

  useAutoRefresh(load)

  const cancel = async (offerId: string) => {
    setActionMsg(null)
    try {
      await cancelOffer(offerId)
      setActionMsg('Offer cancelled — escrow refunded to your demo balance.')
      load()
    } catch (e) {
      setActionMsg(e instanceof ApiError ? e.message : 'Could not cancel the offer.')
    }
  }

  if (!user) {
    return (
      <div>
        <DemoBanner />
        <h1 className="section-title" style={{ marginTop: 4 }}>My Bets</h1>
        <div className="card">
          <p className="muted">Log in to see your bets and offers.</p>
          <button className="btn" type="button" onClick={() => navigate('/login')}>
            Log in
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <DemoBanner />
      <h1 className="section-title" style={{ marginTop: 4 }}>My Bets &amp; Offers</h1>
      <div className="tabs">
        <button type="button" className={`tab${tab === 'bets' ? ' active' : ''}`} onClick={() => setTab('bets')}>
          My Bets
        </button>
        <button type="button" className={`tab${tab === 'offers' ? ' active' : ''}`} onClick={() => setTab('offers')}>
          My Offers
        </button>
      </div>

      {error && <ErrorBox message={error} />}
      {actionMsg && <div className="card">{actionMsg}</div>}
      {!loaded && <Loading />}

      {loaded && tab === 'bets' && (
        <>
          {bets.length === 0 ? (
            <div className="card muted">No bets yet. Open a match and tap a Back or Lay price to place one.</div>
          ) : (
            <div className="table-wrap card">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Market</th>
                    <th>Selection</th>
                    <th>Odds</th>
                    <th>Stake</th>
                    <th>Return</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {bets.map((b) => (
                    <tr key={b.id}>
                      <td>{b.market}</td>
                      <td>{b.selection}</td>
                      <td>{b.odds}</td>
                      <td>{b.stake}</td>
                      <td>{b.potential_return}</td>
                      <td>{b.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
                      <td>{o.status ?? 'open'}</td>
                      <td>
                        {(o.status === 'open' || !o.status) && (
                          <button className="btn btn-sm btn-ghost" type="button" onClick={() => cancel(o.id)}>
                            Cancel
                          </button>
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
        All amounts are virtual demo credits. <Link to="/account">Account &amp; wallet</Link>
      </p>
    </div>
  )
}
