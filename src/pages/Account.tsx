import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, fetchTransactions, fetchWallet } from '../api'
import type { WalletTx } from '../api'
import { useAuth } from '../auth'
import { NoticeBanner, ErrorBox, Loading, useAutoRefresh } from '../components/Layout'
import { Button } from '../components/ui/button'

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
        <div className="page-head">
          <h1>Account</h1>
          <p>Your balance and transactions.</p>
        </div>
        <div className="empty-state">
          Log in to see your wallet and transactions.
          <div style={{ marginTop: 14 }}>
            <Button type="button" onClick={() => navigate('/login')}>
              Log in
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <NoticeBanner />
      <div className="page-head">
        <h1>Account</h1>
        <p>Your balance and transactions.</p>
      </div>

      <div className="account-hero">
        <div className="who">
          <span className="avatar-initial" aria-hidden="true">
            {(user.name || '?').trim().charAt(0).toUpperCase() || '?'}
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="who-name">{user.name}</div>
            <div className="who-email">{user.email}</div>
          </div>
          <span className="role-pill">{user.role}</span>
        </div>
        <div className="balance-label">Main balance</div>
        <div className="wallet-big">
          {balance === null ? '—' : balance.toLocaleString('en-US')} <span className="unit">credits</span>
        </div>
        <p className="hero-note">
          Funds can only be added or withdrawn by an admin — ask the admin if your balance needs changing.
        </p>
        {user.role === 'admin' && (
          <p style={{ margin: '10px 0 0' }}>
            <Link to="/admin" className="link-44">Open admin panel →</Link>
          </p>
        )}
      </div>

      <div className="list-section-head">
        Transactions
        {txs.length > 0 && <span className="count-pill">{txs.length}</span>}
      </div>
      {error && <ErrorBox message={error} />}
      {!loaded && <Loading />}
      {loaded && txs.length === 0 && !error && (
        <div className="empty-state">No transactions yet.</div>
      )}
      {txs.length > 0 && (
        <div className="card tx-list">
          {txs.map((t) => (
            <div className="tx-row" key={t.id}>
              <div className="tx-main">
                <div className="tx-type">{t.type}</div>
                {t.note ? <div className="tx-note">{t.note}</div> : null}
                <div className="tx-date">{new Date(t.created_at).toLocaleString('en-GB')}</div>
              </div>
              <div className="tx-side">
                <div className={`tx-amount ${t.amount >= 0 ? 'pos' : 'neg'}`}>
                  {t.amount >= 0 ? '+' : ''}
                  {t.amount.toLocaleString('en-US')}
                </div>
                <div className="tx-after">Bal {t.balance_after.toLocaleString('en-US')}</div>
              </div>
            </div>
          ))}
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
