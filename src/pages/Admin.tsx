import { useCallback, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ApiError,
  adminDeduct,
  adminTopup,
  createUser,
  deleteUser,
  fetchAdminBets,
  fetchAdminStats,
  fetchAdminTransactions,
  fetchAdminUsers,
  fetchLive,
  setUserBlocked,
} from '../api'
import type { AdminStats, Bet, User, WalletTx } from '../api'
import { useAuth } from '../auth'
import { DemoBanner, ErrorBox, Loading, useAutoRefresh } from '../components/Layout'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'

function AdminUserRow({
  u,
  onAction,
}: {
  u: User
  onAction: (fn: () => Promise<void>, okMsg: string) => Promise<void>
}) {
  const [amount, setAmount] = useState('1000')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const isAdmin = u.role === 'admin'

  const credit = () => {
    const amt = Number(amount)
    if (!Number.isFinite(amt) || amt < 1) return
    void onAction(() => adminTopup(u.id, amt).then(() => undefined), `Credited ${amt} demo credits to ${u.email}.`)
  }
  const deduct = () => {
    const amt = Number(amount)
    if (!Number.isFinite(amt) || amt < 1) return
    void onAction(() => adminDeduct(u.id, amt).then(() => undefined), `Deducted ${amt} demo credits from ${u.email}.`)
  }
  const toggleBlock = () =>
    void onAction(
      () => setUserBlocked(u.id, !u.blocked).then(() => undefined),
      `${u.email} ${u.blocked ? 'unblocked' : 'blocked'}.`,
    )
  const remove = () => setConfirmDelete(true)
  const confirmRemove = () => {
    setConfirmDelete(false)
    void onAction(() => deleteUser(u.id).then(() => undefined), `Deleted ${u.email}.`)
  }

  return (
    <>
      <tr>
        <td>
          <strong>{u.name}</strong>
          <br />
          <span className="muted small">{u.email}</span>
        </td>
        <td>{u.balance.toLocaleString('en-US')}</td>
        <td>
          {isAdmin ? <Badge>Admin</Badge> : <Badge variant="secondary">User</Badge>}
        </td>
        <td>
          {u.blocked ? (
            <Badge variant="destructive">Blocked</Badge>
          ) : (
            <Badge variant="outline">Active</Badge>
          )}
        </td>
        <td>
          <div className="admin-row-actions">
            <Input
              className="amount-input"
              type="number"
              min={1}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-label={`Amount for ${u.email}`}
              disabled={isAdmin}
            />
            <Button size="sm" type="button" onClick={credit} disabled={isAdmin}>
              Credit
            </Button>
            <Button size="sm" variant="secondary" type="button" onClick={deduct} disabled={isAdmin}>
              Deduct
            </Button>
            <Button size="sm" variant="outline" type="button" onClick={toggleBlock} disabled={isAdmin}>
              {u.blocked ? 'Unblock' : 'Block'}
            </Button>
            <Button
              size="sm"
              variant="destructive"
              type="button"
              className="bg-[#b91c1c] text-white hover:bg-[#991b1b]"
              onClick={remove}
              disabled={isAdmin}
            >
              Delete
            </Button>
          </div>
          {isAdmin && <div className="muted small">Admin accounts are protected.</div>}
        </td>
      </tr>
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete user?</DialogTitle>
            <DialogDescription>
              Delete {u.email}? This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" type="button" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-[#b91c1c] text-white hover:bg-[#991b1b]"
              onClick={confirmRemove}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function Admin() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [users, setUsers] = useState<User[]>([])
  const [bets, setBets] = useState<Bet[]>([])
  const [txs, setTxs] = useState<WalletTx[]>([])
  const [liveNote, setLiveNote] = useState<string>('—')
  const [error, setError] = useState<string | null>(null)
  const [actionMsg, setActionMsg] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  // Create-user form
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [initialBalance, setInitialBalance] = useState('0')
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    if (!user || user.role !== 'admin') {
      setLoaded(true)
      return
    }
    try {
      const [s, u, b, t, live] = await Promise.all([
        fetchAdminStats(),
        fetchAdminUsers(),
        fetchAdminBets(),
        fetchAdminTransactions(),
        fetchLive().catch(() => null),
      ])
      setStats(s)
      setUsers(u)
      setBets(b)
      setTxs(t)
      if (live && 'home' in live) {
        setLiveNote(`Live now: ${live.home} vs ${live.away}${live.statusText ? ` — ${live.statusText}` : ''}`)
      } else {
        setLiveNote('No live match right now.')
      }
      setError(null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load admin data.')
    } finally {
      setLoaded(true)
    }
  }, [user])

  useAutoRefresh(load)

  const runAction = useCallback(
    async (fn: () => Promise<void>, okMsg: string) => {
      setActionMsg(null)
      setActionError(null)
      try {
        await fn()
        setActionMsg(okMsg)
        await load()
      } catch (e) {
        setActionError(e instanceof ApiError ? e.message : 'Action failed.')
      }
    },
    [load],
  )

  const submitCreate = async (e: FormEvent) => {
    e.preventDefault()
    setActionMsg(null)
    setActionError(null)
    if (password.length < 6) {
      setActionError('Password must be at least 6 characters.')
      return
    }
    const init = Number(initialBalance)
    if (!Number.isFinite(init) || init < 0 || init > 100000) {
      setActionError('Initial credits must be between 0 and 100,000.')
      return
    }
    setCreating(true)
    try {
      const { user: created } = await createUser({
        email: email.trim(),
        password,
        name: name.trim() || undefined,
        initialBalance: init,
      })
      setActionMsg(`User created: ${created.email} (${created.balance} demo credits).`)
      setEmail('')
      setPassword('')
      setName('')
      setInitialBalance('0')
      await load()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not create user.')
    } finally {
      setCreating(false)
    }
  }

  if (!user) {
    return (
      <div>
        <DemoBanner />
        <h1 className="section-title" style={{ marginTop: 4 }}>Admin panel</h1>
        <div className="card">
          <p className="muted">Log in as an admin to open this panel.</p>
          <Button type="button" onClick={() => navigate('/login')}>
            Log in
          </Button>
        </div>
      </div>
    )
  }

  if (user.role !== 'admin') {
    return (
      <div>
        <DemoBanner />
        <h1 className="section-title" style={{ marginTop: 4 }}>Admin panel</h1>
        <ErrorBox message="Access denied — this page is for admins only." />
      </div>
    )
  }

  const stat = (key: string): string => {
    const v = stats?.[key]
    return typeof v === 'number' ? v.toLocaleString('en-US') : '—'
  }
  const poller = stats?.poller

  return (
    <div>
      <DemoBanner />
      <h1 className="section-title" style={{ marginTop: 4 }}>Admin panel</h1>
      <p className="muted" style={{ margin: '0 2px 12px' }}>
        Signed in as {user.email}. All amounts are virtual demo credits.
      </p>

      {error && <ErrorBox message={error} />}
      {actionError && <ErrorBox message={actionError} />}
      {actionMsg && <div className="card">{actionMsg}</div>}
      {!loaded && <Loading />}

      {loaded && (
        <>
          <div className="stat-grid">
            <div className="stat-card">
              <div className="k">Users</div>
              <div className="v">{stat('users') !== '—' ? stat('users') : stat('totalUsers')}</div>
            </div>
            <div className="stat-card">
              <div className="k">Open bets</div>
              <div className="v">{stat('openBets')}</div>
            </div>
            <div className="stat-card">
              <div className="k">Settled bets</div>
              <div className="v">{stat('settledBets')}</div>
            </div>
            <div className="stat-card">
              <div className="k">Volume (credits)</div>
              <div className="v">{stat('volume')}</div>
            </div>
            <div className="stat-card">
              <div className="k">Credits in circulation</div>
              <div className="v">
                {stat('creditsInCirculation') !== '—' ? stat('creditsInCirculation') : '—'}
              </div>
            </div>
            <div className="stat-card">
              <div className="k">Top-ups</div>
              <div className="v">{stat('topups')}</div>
            </div>
          </div>

          <div className="card">
            <strong>Live matches</strong>
            <p className="muted small" style={{ margin: '4px 0 0' }}>{liveNote}</p>
            {poller && (
              <p className="muted small" style={{ margin: '4px 0 0' }}>
                Match feed: {poller.status ?? 'unknown'}
                {poller.source ? ` · source: ${poller.source}` : ''}
                {poller.lastPoll ? ` · last poll: ${new Date(poller.lastPoll).toLocaleString('en-GB')}` : ''}
                {poller.lastError ? ` · last error: ${poller.lastError}` : ''}
              </p>
            )}
          </div>

          <h2 className="section-title">Create user</h2>
          <form className="card" onSubmit={submitCreate}>
            <div className="field">
              <Label htmlFor="cu-email">Email</Label>
              <Input
                id="cu-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="newuser@example.com"
              />
            </div>
            <div className="field">
              <Label htmlFor="cu-password">Password (min 6 characters)</Label>
              <Input
                id="cu-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                placeholder="At least 6 characters"
              />
            </div>
            <div className="field">
              <Label htmlFor="cu-name">Name (optional)</Label>
              <Input
                id="cu-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full name"
              />
            </div>
            <div className="field">
              <Label htmlFor="cu-balance">Initial credits (0 – 100,000)</Label>
              <Input
                id="cu-balance"
                type="number"
                min={0}
                max={100000}
                value={initialBalance}
                onChange={(e) => setInitialBalance(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={creating}>
              {creating ? 'Creating…' : 'Create user'}
            </Button>
            <p className="muted small" style={{ margin: '8px 0 0' }}>
              Only admins can create accounts — there is no public registration.
            </p>
          </form>

          <h2 className="section-title">Users ({users.length})</h2>
          {users.length === 0 ? (
            <div className="card muted">No users found.</div>
          ) : (
            <div className="table-wrap card">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Balance</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <AdminUserRow key={u.id} u={u} onAction={runAction} />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h2 className="section-title">Bets ({bets.length})</h2>
          {bets.length === 0 ? (
            <div className="card muted">No bets yet.</div>
          ) : (
            <div className="table-wrap card">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Market</th>
                    <th>Selection</th>
                    <th>Odds</th>
                    <th>Stake</th>
                    <th>Status</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {bets.slice(0, 50).map((b) => (
                    <tr key={b.id}>
                      <td>{b.market}</td>
                      <td>{b.selection}</td>
                      <td>{b.odds}</td>
                      <td>{b.stake}</td>
                      <td>{b.status}</td>
                      <td>{new Date(b.created_at).toLocaleString('en-GB')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h2 className="section-title">Transactions ({txs.length})</h2>
          {txs.length === 0 ? (
            <div className="card muted">No transactions yet.</div>
          ) : (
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
                  {txs.slice(0, 50).map((t) => (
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
          <p className="muted small">Data refreshes every 30 seconds, or tap the refresh icon in the top bar.</p>
        </>
      )}
    </div>
  )
}
