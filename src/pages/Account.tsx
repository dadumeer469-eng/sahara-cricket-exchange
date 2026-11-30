import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, fetchTransactions, fetchWallet } from '../api'
import type { WalletTx } from '../api'
import { useAuth } from '../auth'
import { NoticeBanner, ErrorBox, Loading, useAutoRefresh } from '../components/Layout'
import { Button } from '../components/ui/button'
import { Card } from '../components/ui/card'

export function Account() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [balance, setBalance] = useState<number | null>(null)
  const [txs, setTxs] = useState<WalletTx[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    if (!user) {
      setLoaded(true)
      return
    }
    try {
      const [w, t] = await Promise.all([fetchWallet(), fetchTransactions()])
      setBalance(w.balance)
      setTxs(t)
      setError(null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load your wallet.')
    } finally {
      setLoaded(true)
    }
  }, [user])

  // Auth resolves after mount: re-run once the user is known.
  useEffect(() => {
    if (user) load()
  }, [user, load])

  useAutoRefresh(load)

  if (!user) {
    return (
      <div>
        <NoticeBanner />
        <h1 className="section-title" style={{ marginTop: 4 }}>Account</h1>
        <div className="card">
          <p className="muted">Log in to see your wallet and transactions.</p>
          <Button type="button" onClick={() => navigate('/login')}>
            Log in
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <NoticeBanner />
      <h1 className="section-title" style={{ marginTop: 4 }}>Account</h1>

      <Card className="p-3 shadow-none">
        <div className="muted">{user.name} · {user.email}</div>
        <div className="muted small">Role: {user.role}</div>
        <div style={{ marginTop: 10 }}>
          <span className="muted small">Main balance</span>
          <div className="wallet-big">
            {balance === null ? '—' : balance.toLocaleString('en-US')} <span className="unit">credits</span>
          </div>
        </div>
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          Funds can only be added or withdrawn by an admin — ask the admin if your balance needs changing.
        </p>
        {user.role === 'admin' && (
          <p style={{ margin: '10px 0 0' }}>
            <Link to="/admin" className="link-44">Open admin panel →</Link>
          </p>
        )}
      </Card>

      <h2 className="section-title">Transactions</h2>
      {error && <ErrorBox message={error} />}
      {!loaded && <Loading />}
      {loaded && txs.length === 0 && !error && (
        <div className="card muted">No transactions yet.</div>
      )}
      {txs.length > 0 && (
        <div className="table-wrap card">
          <table className="data-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Amount</th>
                <th>Balance after</th>
                <th>Note</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.id}>
                  <td>{t.type}</td>
                  <td>{t.amount}</td>
                  <td>{t.balance_after}</td>
                  <td>{t.note ?? ''}</td>
                  <td>{new Date(t.created_at).toLocaleString('en-GB')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <Button variant="secondary" type="button" onClick={() => navigate('/multi')}>
          My Bets
        </Button>
        <Button
          variant="outline"
          type="button"
          onClick={() => {
            logout()
            navigate('/login')
          }}
        >
          Log out
        </Button>
      </div>
    </div>
  )
}
