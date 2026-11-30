import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, fetchTransactions, fetchWallet, requestTopup, topup } from '../api'
import type { WalletTx } from '../api'
import { useAuth } from '../auth'
import { DemoBanner, ErrorBox, Loading, useAutoRefresh } from '../components/Layout'
import { Button } from '../components/ui/button'
import { Card } from '../components/ui/card'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'

export function Account() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [balance, setBalance] = useState<number | null>(null)
  const [txs, setTxs] = useState<WalletTx[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [amount, setAmount] = useState('1000')
  const [topupMsg, setTopupMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [reqAmount, setReqAmount] = useState('1000')
  const [reqMsg, setReqMsg] = useState<string | null>(null)
  const [reqBusy, setReqBusy] = useState(false)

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

  useAutoRefresh(load)

  const doTopup = async (e: FormEvent) => {
    e.preventDefault()
    const amt = Number(amount)
    if (!Number.isFinite(amt) || amt < 1 || amt > 100000) {
      setTopupMsg('Enter an amount between 1 and 100,000 demo credits.')
      return
    }
    setBusy(true)
    setTopupMsg(null)
    try {
      const res = await topup(amt)
      setBalance(res.balance)
      setTopupMsg(`Topped up ${amt} demo credits. New balance: ${res.balance}.`)
      load()
    } catch (err) {
      setTopupMsg(err instanceof ApiError ? err.message : 'Top-up failed.')
    } finally {
      setBusy(false)
    }
  }

  const doRequestTopup = async (e: FormEvent) => {
    e.preventDefault()
    const amt = Number(reqAmount)
    if (!Number.isFinite(amt) || amt < 1 || amt > 100000) {
      setReqMsg('Enter an amount between 1 and 100,000 demo credits.')
      return
    }
    setReqBusy(true)
    setReqMsg(null)
    try {
      const res = await requestTopup(amt)
      setReqMsg(
        `Request sent: ${amt} demo credits (${res.request?.status ?? 'pending'}). An admin will approve it — your balance will update once approved.`,
      )
    } catch (err) {
      setReqMsg(err instanceof ApiError ? err.message : 'Request failed.')
    } finally {
      setReqBusy(false)
    }
  }

  if (!user) {
    return (
      <div>
        <DemoBanner />
        <h1 className="section-title" style={{ marginTop: 4 }}>Account</h1>
        <div className="card">
          <p className="muted">Log in to see your wallet, transactions and top-up.</p>
          <Button type="button" onClick={() => navigate('/login')}>
            Log in
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <DemoBanner />
      <h1 className="section-title" style={{ marginTop: 4 }}>Account</h1>

      <Card className="p-3 shadow-none">
        <div className="muted">{user.name} · {user.email}</div>
        <div className="muted small">Role: {user.role}</div>
        <div style={{ marginTop: 10 }}>
          <span className="muted small">Main balance</span>
          <div className="wallet-big">
            {balance === null ? '—' : balance.toLocaleString('en-US')} <span className="unit">credits (demo)</span>
          </div>
        </div>
        {user.role === 'admin' && (
          <p style={{ margin: '10px 0 0' }}>
            <Link to="/admin">Open admin panel →</Link>
          </p>
        )}
      </Card>

      <Card className="p-3 shadow-none">
        <strong>Top up (demo credits)</strong>
        <p className="muted small" style={{ margin: '4px 0 10px' }}>
          Demo self top-up — virtual credits only, no real money.
        </p>
        <form onSubmit={doTopup}>
          <div className="field">
            <Label htmlFor="topup-amount">Amount (1 – 100,000)</Label>
            <Input
              id="topup-amount"
              type="number"
              min={1}
              max={100000}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          {topupMsg && <div className="card" style={{ marginBottom: 10 }}>{topupMsg}</div>}
          <Button type="submit" disabled={busy}>
            {busy ? 'Topping up…' : 'Top up'}
          </Button>
        </form>
      </Card>

      <Card className="p-3 shadow-none">
        <strong>Request demo credits</strong>
        <p className="muted small" style={{ margin: '4px 0 10px' }}>
          Ask an admin for demo credits — your request stays pending until an admin approves it. Virtual credits only, no real money.
        </p>
        <form onSubmit={doRequestTopup}>
          <div className="field">
            <Label htmlFor="request-amount">Amount (1 – 100,000)</Label>
            <Input
              id="request-amount"
              type="number"
              min={1}
              max={100000}
              value={reqAmount}
              onChange={(e) => setReqAmount(e.target.value)}
            />
          </div>
          {reqMsg && <div className="card" style={{ marginBottom: 10 }}>{reqMsg}</div>}
          <Button type="submit" disabled={reqBusy}>
            {reqBusy ? 'Sending…' : 'Request demo credits'}
          </Button>
        </form>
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
