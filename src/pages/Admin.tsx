import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ApiError,
  adminDeduct,
  adminTopup,
  approveTopupRequest,
  createPromotion,
  createUser,
  deleteUser,
  fetchAdminBets,
  fetchAdminEvents,
  fetchAdminExposure,
  fetchAdminOverview,
  fetchAdminSettings,
  fetchAdminStats,
  fetchAdminTransactions,
  fetchAdminUserDetail,
  fetchAdminUsers,
  fetchAuditLog,
  fetchLive,
  fetchPromotions,
  fetchReports,
  fetchTopupRequests,
  grantPromotion,
  rejectTopupRequest,
  resumeMarket,
  setUserBlocked,
  settleEvent,
  suspendMarket,
  updateAdminSetting,
  updatePromotion,
  updateUserLimits,
  voidBet,
} from '../api'
import type {
  AdminEvent,
  AdminExposure,
  AdminOverview,
  AdminReports,
  AdminUserDetail,
  AuditEntry,
  Bet,
  Promotion,
  SiteSettings,
  TopupRequest,
  User,
  WalletTx,
} from '../api'
import { useAuth } from '../auth'
import { DemoBanner, ErrorBox, Loading, useAutoRefresh } from '../components/Layout'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card } from '../components/ui/card'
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
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs'

type SectionId =
  | 'overview'
  | 'users'
  | 'bets'
  | 'markets'
  | 'risk'
  | 'payments'
  | 'promotions'
  | 'reports'
  | 'settings'
  | 'audit'

const SECTIONS: Array<{ id: SectionId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'users', label: 'Users' },
  { id: 'bets', label: 'Bets' },
  { id: 'markets', label: 'Markets & Events' },
  { id: 'risk', label: 'Risk & Exposure' },
  { id: 'payments', label: 'Payments' },
  { id: 'promotions', label: 'Promotions' },
  { id: 'reports', label: 'Reports' },
  { id: 'settings', label: 'Settings' },
  { id: 'audit', label: 'Audit Log' },
]

function fmt(n: number | null | undefined): string {
  return typeof n === 'number' ? n.toLocaleString('en-US') : '—'
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-GB')
}

/** A failed new endpoint must never break the panel — return null instead. */
async function safe<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p
  } catch {
    return null
  }
}

function isOpenBet(b: Bet): boolean {
  const s = (b.status || '').toLowerCase()
  return s === 'open' || s === 'pending' || s === 'unsettled' || s === 'active'
}

function betUserEmail(b: Bet): string {
  return b.userEmail ?? b.user_email ?? b.email ?? ''
}

function betEventLabel(b: Bet): string {
  return b.eventLabel ?? b.event_label ?? b.event_id ?? ''
}

/* ---------------- User row (kept from the old panel, + Details) ---------------- */

function AdminUserRow({
  u,
  onAction,
  onDetails,
}: {
  u: User
  onAction: (fn: () => Promise<void>, okMsg: string) => Promise<void>
  onDetails: (u: User) => void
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
      <tr className="admin-row-click" onClick={() => onDetails(u)}>
        <td>
          <strong>{u.name}</strong>
          <br />
          <span className="muted small">{u.email}</span>
        </td>
        <td>{u.balance.toLocaleString('en-US')}</td>
        <td>{isAdmin ? <Badge>Admin</Badge> : <Badge variant="secondary">User</Badge>}</td>
        <td>
          {u.blocked ? (
            <Badge variant="destructive">Blocked</Badge>
          ) : (
            <Badge variant="outline">Active</Badge>
          )}
        </td>
        <td onClick={(e) => e.stopPropagation()}>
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
            <Button size="sm" variant="outline" type="button" onClick={() => onDetails(u)}>
              Details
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
            <DialogDescription>Delete {u.email}? This cannot be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" type="button" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button type="button" className="bg-[#b91c1c] text-white hover:bg-[#991b1b]" onClick={confirmRemove}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/* ---------------- User detail dialog (balance, exposure, limits, history) ---------------- */

function UserDetailDialog({
  user,
  onClose,
  onSaved,
}: {
  user: User | null
  onClose: () => void
  onSaved: () => void
}) {
  const [detail, setDetail] = useState<AdminUserDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [maxStake, setMaxStake] = useState('')
  const [vip, setVip] = useState(false)
  const [tag, setTag] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!user) {
      setDetail(null)
      setErr(null)
      setSaveMsg(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setErr(null)
    setDetail(null)
    fetchAdminUserDetail(user.id)
      .then((d) => {
        if (cancelled) return
        setDetail(d)
        setMaxStake(d.user.maxStake === null || d.user.maxStake === undefined ? '' : String(d.user.maxStake))
        setVip(!!d.user.vip)
        setTag(d.user.tag ?? '')
      })
      .catch((e) => {
        if (!cancelled) setErr(e instanceof ApiError ? e.message : 'Could not load user detail.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [user])

  const saveLimits = async (e: FormEvent) => {
    e.preventDefault()
    if (!user) return
    const ms = maxStake.trim() === '' ? null : Number(maxStake)
    if (ms !== null && (!Number.isFinite(ms) || ms < 0)) {
      setSaveMsg('Max stake must be a positive number, or empty for no limit.')
      return
    }
    setSaving(true)
    setSaveMsg(null)
    try {
      await updateUserLimits(user.id, { maxStake: ms, vip, tag: tag.trim() || null })
      setSaveMsg('Limits saved.')
      onSaved()
    } catch (e2) {
      setSaveMsg(e2 instanceof ApiError ? e2.message : 'Could not save limits.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={user !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{user ? `${user.name} — details` : 'User details'}</DialogTitle>
          <DialogDescription>{user?.email ?? ''} · All amounts are virtual demo credits.</DialogDescription>
        </DialogHeader>
        {loading && <Loading />}
        {err && <ErrorBox message={err} />}
        {!loading && !err && !detail && user && (
          <p className="muted small">User detail endpoint not available yet — showing basic info only.</p>
        )}
        {user && (
          <div className="stat-grid" style={{ marginBottom: 0 }}>
            <div className="stat-card">
              <div className="k">Balance (demo credits)</div>
              <div className="v">{fmt(detail?.user.balance ?? user.balance)}</div>
            </div>
            <div className="stat-card">
              <div className="k">Open stake</div>
              <div className="v">{fmt(detail?.exposure.openStake)}</div>
            </div>
            <div className="stat-card">
              <div className="k">Open bets</div>
              <div className="v">{fmt(detail?.exposure.openBets)}</div>
            </div>
            <div className="stat-card">
              <div className="k">Max payout</div>
              <div className="v">{fmt(detail?.exposure.maxPayout)}</div>
            </div>
          </div>
        )}
        {detail && (
          <>
            <p className="muted small" style={{ margin: '8px 0 0' }}>
              Escrow held: {fmt(detail.exposure.escrowHeld)} demo credits · Joined:{' '}
              {fmtDate(detail.user.createdAt)} · {detail.user.vip ? 'VIP' : 'Standard'}
              {detail.user.tag ? ` · Tag: ${detail.user.tag}` : ''}
            </p>
            <form onSubmit={saveLimits} style={{ marginTop: 12 }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Limits</h3>
              <div className="field">
                <Label htmlFor="ud-maxstake">Max stake per bet (demo credits, empty = no limit)</Label>
                <Input
                  id="ud-maxstake"
                  type="number"
                  min={0}
                  value={maxStake}
                  onChange={(e) => setMaxStake(e.target.value)}
                  placeholder="No limit"
                />
              </div>
              <div className="field">
                <Label htmlFor="ud-tag">Tag (optional)</Label>
                <Input
                  id="ud-tag"
                  type="text"
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                  placeholder="e.g. high-value"
                />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, fontWeight: 600 }}>
                <input type="checkbox" checked={vip} onChange={(e) => setVip(e.target.checked)} style={{ width: 20, height: 20 }} />
                VIP user
              </label>
              {saveMsg && <div className="card" style={{ margin: '8px 0' }}>{saveMsg}</div>}
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : 'Save limits'}
              </Button>
            </form>
            <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Bet history ({detail.bets.length})</h3>
            {detail.bets.length === 0 ? (
              <p className="muted small">No bets yet.</p>
            ) : (
              <div className="table-wrap">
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
                    {detail.bets.slice(0, 20).map((b) => (
                      <tr key={b.id}>
                        <td>{b.market}</td>
                        <td>{b.selection}</td>
                        <td>{b.odds}</td>
                        <td>{b.stake}</td>
                        <td>{b.status}</td>
                        <td>{fmtDate(b.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Transactions ({detail.transactions.length})</h3>
            {detail.transactions.length === 0 ? (
              <p className="muted small">No transactions yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Amount</th>
                      <th>Balance after</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.transactions.slice(0, 20).map((t) => (
                      <tr key={t.id}>
                        <td>{t.type}</td>
                        <td>{t.amount}</td>
                        <td>{t.balance_after}</td>
                        <td>{fmtDate(t.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

/* ---------------- Main admin panel ---------------- */

export function Admin() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [section, setSection] = useState<SectionId>('overview')

  const [stats, setStats] = useState<Record<string, unknown> | null>(null)
  const [users, setUsers] = useState<User[]>([])
  const [bets, setBets] = useState<Bet[]>([])
  const [txs, setTxs] = useState<WalletTx[]>([])
  const [liveNote, setLiveNote] = useState<string>('—')
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [events, setEvents] = useState<AdminEvent[]>([])
  const [exposure, setExposure] = useState<AdminExposure | null>(null)
  const [topups, setTopups] = useState<TopupRequest[]>([])
  const [promos, setPromos] = useState<Promotion[]>([])
  const [reports, setReports] = useState<AdminReports | null>(null)
  const [settings, setSettings] = useState<SiteSettings | null>(null)
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const [actionMsg, setActionMsg] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  // Filters
  const [userSearch, setUserSearch] = useState('')
  const [betTab, setBetTab] = useState<'all' | 'open' | 'settled' | 'voided'>('all')
  const [betEmail, setBetEmail] = useState('')
  const [betEvent, setBetEvent] = useState('')
  const [eventStatus, setEventStatus] = useState<'all' | 'live' | 'upcoming' | 'finished'>('all')
  const [topupFilter, setTopupFilter] = useState<'all' | 'pending' | 'decided'>('all')
  const [reportDays, setReportDays] = useState(7)
  const reportDaysRef = useRef(reportDays)
  useEffect(() => {
    reportDaysRef.current = reportDays
  }, [reportDays])

  // Detail / void / settle dialogs
  const [detailUser, setDetailUser] = useState<User | null>(null)
  const [voidBetId, setVoidBetId] = useState<string | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const [expandedEvent, setExpandedEvent] = useState<string | null>(null)
  const [settleEventTarget, setSettleEventTarget] = useState<AdminEvent | null>(null)
  const [settleWinner, setSettleWinner] = useState('')
  const [settleVoid, setSettleVoid] = useState(false)
  const [settleReason, setSettleReason] = useState('')

  // Create-user form
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [initialBalance, setInitialBalance] = useState('0')
  const [creating, setCreating] = useState(false)

  // Promotions form
  const [promoTitle, setPromoTitle] = useState('')
  const [promoDesc, setPromoDesc] = useState('')
  const [promoBonus, setPromoBonus] = useState('1000')
  const [promoBusy, setPromoBusy] = useState(false)
  const [grantUserByPromo, setGrantUserByPromo] = useState<Record<string, string>>({})

  // Payments
  const [rejectNoteByReq, setRejectNoteByReq] = useState<Record<string, string>>({})

  // Settings form
  const [fCommission, setFCommission] = useState('')
  const [fMinStake, setFMinStake] = useState('')
  const [fMaxStake, setFMaxStake] = useState('')
  const [fSiteMaxStake, setFSiteMaxStake] = useState('')
  const [fMaintenance, setFMaintenance] = useState(false)
  const [fAnnouncement, setFAnnouncement] = useState('')
  const [settingsSaved, setSettingsSaved] = useState<string | null>(null)
  const [settingsBusy, setSettingsBusy] = useState(false)

  useEffect(() => {
    if (!settings) return
    setFCommission(String(settings.commissionPct))
    setFMinStake(String(settings.minStake))
    setFMaxStake(String(settings.maxStake))
    setFSiteMaxStake(String(settings.siteMaxStake))
    setFMaintenance(!!settings.maintenanceMode)
    setFAnnouncement(settings.announcement ?? '')
  }, [settings])

  const load = useCallback(async () => {
    if (!user || user.role !== 'admin') {
      setLoaded(true)
      return
    }
    const [s, u, b, t, live] = await Promise.all([
      safe(fetchAdminStats()),
      safe(fetchAdminUsers()),
      safe(fetchAdminBets()),
      safe(fetchAdminTransactions()),
      safe(fetchLive()),
    ])
    if (s) setStats(s as Record<string, unknown>)
    if (u) setUsers(u)
    if (b) setBets(b)
    if (t) setTxs(t)
    if (live && typeof live === 'object' && 'home' in live) {
      const ev = live as { home: string; away: string; statusText?: string }
      setLiveNote(`Live now: ${ev.home} vs ${ev.away}${ev.statusText ? ` — ${ev.statusText}` : ''}`)
    } else {
      setLiveNote('No live match right now.')
    }
    if (!s && !u) {
      setError('Could not load admin data.')
    } else {
      setError(null)
    }
    // New endpoints — each degrades independently if the backend hasn't deployed them yet.
    const [ov, evs, exp, tu, pr, rep, st, au] = await Promise.all([
      safe(fetchAdminOverview()),
      safe(fetchAdminEvents()),
      safe(fetchAdminExposure()),
      safe(fetchTopupRequests()),
      safe(fetchPromotions()),
      safe(fetchReports(reportDaysRef.current)),
      safe(fetchAdminSettings()),
      safe(fetchAuditLog(100)),
    ])
    if (ov) setOverview(ov)
    if (evs) setEvents(evs)
    if (exp) setExposure(exp)
    if (tu) setTopups(tu)
    if (pr) setPromos(pr)
    if (rep) setReports(rep)
    if (st) setSettings(st)
    if (au) setAudit(au)
    setLoaded(true)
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

  const submitVoidBet = async (e: FormEvent) => {
    e.preventDefault()
    if (!voidBetId) return
    const reason = voidReason.trim()
    if (!reason) {
      setActionError('A reason is required to void a bet.')
      return
    }
    setVoidBetId(null)
    setVoidReason('')
    await runAction(
      () => voidBet(voidBetId, reason).then(() => undefined),
      'Bet voided and stake refunded (demo credits).',
    )
  }

  const submitSettle = async (e: FormEvent) => {
    e.preventDefault()
    if (!settleEventTarget) return
    const ev = settleEventTarget
    setSettleEventTarget(null)
    if (settleVoid) {
      await runAction(
        () => settleEvent(ev.id, { void: true, reason: settleReason.trim() || undefined }).then(() => undefined),
        `Event voided: ${ev.home} vs ${ev.away}.`,
      )
    } else {
      if (!settleWinner) {
        setActionError('Pick a winner to settle the event.')
        return
      }
      await runAction(
        () => settleEvent(ev.id, { winner: settleWinner }).then(() => undefined),
        `Event settled: ${settleWinner} won — ${ev.home} vs ${ev.away}.`,
      )
    }
    setSettleWinner('')
    setSettleVoid(false)
    setSettleReason('')
  }

  const submitPromo = async (e: FormEvent) => {
    e.preventDefault()
    const bonus = Number(promoBonus)
    if (!promoTitle.trim()) {
      setActionError('Promotion title is required.')
      return
    }
    if (!Number.isFinite(bonus) || bonus < 1) {
      setActionError('Bonus amount must be at least 1 demo credit.')
      return
    }
    setPromoBusy(true)
    setActionMsg(null)
    setActionError(null)
    try {
      await createPromotion({ title: promoTitle.trim(), description: promoDesc.trim() || undefined, bonusAmount: bonus })
      setActionMsg(`Promotion created: ${promoTitle.trim()} (+${bonus} demo credits).`)
      setPromoTitle('')
      setPromoDesc('')
      setPromoBonus('1000')
      await load()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not create promotion.')
    } finally {
      setPromoBusy(false)
    }
  }

  const saveSettings = async (e: FormEvent) => {
    e.preventDefault()
    const commission = Number(fCommission)
    const minStake = Number(fMinStake)
    const maxStake = Number(fMaxStake)
    const siteMax = Number(fSiteMaxStake)
    if ([commission, minStake, maxStake, siteMax].some((n) => !Number.isFinite(n) || n < 0)) {
      setSettingsSaved('All numeric settings must be 0 or more.')
      return
    }
    setSettingsBusy(true)
    setSettingsSaved(null)
    setActionError(null)
    try {
      await updateAdminSetting('commissionPct', commission)
      await updateAdminSetting('minStake', minStake)
      await updateAdminSetting('maxStake', maxStake)
      await updateAdminSetting('siteMaxStake', siteMax)
      await updateAdminSetting('maintenanceMode', fMaintenance)
      await updateAdminSetting('announcement', fAnnouncement)
      setSettingsSaved('Settings saved.')
      await load()
    } catch (err) {
      setSettingsSaved(err instanceof ApiError ? err.message : 'Could not save settings.')
    } finally {
      setSettingsBusy(false)
    }
  }

  const exportReportsCsv = () => {
    if (!reports || reports.daily.length === 0) return
    const rows = [['Date', 'Turnover (demo credits)', 'GGR (demo credits)', 'Bets']]
    for (const d of reports.daily) {
      rows.push([d.date, String(d.turnover), String(d.ggr), String(d.bets)])
    }
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `sahara-reports-${reportDays}d.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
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

  const statNum = (key: string): number | undefined => {
    const v = stats?.[key]
    return typeof v === 'number' ? v : undefined
  }
  const poller = stats?.poller as { status?: string; lastPoll?: string; lastError?: string | null; source?: string } | undefined

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase()
    if (!q) return true
    return u.email.toLowerCase().includes(q) || u.name.toLowerCase().includes(q)
  })

  const filteredBets = bets.filter((b) => {
    if (betTab === 'open' && !isOpenBet(b)) return false
    if (betTab === 'settled' && b.status.toLowerCase() !== 'settled') return false
    if (betTab === 'voided' && b.status.toLowerCase() !== 'voided' && b.status.toLowerCase() !== 'void') return false
    const eq = betEmail.trim().toLowerCase()
    if (eq && !betUserEmail(b).toLowerCase().includes(eq)) return false
    const evq = betEvent.trim().toLowerCase()
    if (evq && !betEventLabel(b).toLowerCase().includes(evq)) return false
    return true
  })

  const filteredEvents = events.filter((ev) => {
    if (eventStatus === 'all') return true
    return ev.status.toLowerCase() === eventStatus
  })

  const pendingTopups = topups.filter((r) => r.status.toLowerCase() === 'pending')
  const decidedTopups = topups.filter((r) => r.status.toLowerCase() !== 'pending')
  const shownTopups = topupFilter === 'pending' ? pendingTopups : topupFilter === 'decided' ? decidedTopups : topups

  const voidTarget = voidBetId ? bets.find((b) => b.id === voidBetId) ?? null : null

  return (
    <div className="admin-shell">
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
        <div className="admin-layout">
          <nav className="admin-nav" aria-label="Admin sections">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`admin-nav-btn${section === s.id ? ' active' : ''}`}
                onClick={() => setSection(s.id)}
                aria-current={section === s.id ? 'page' : undefined}
              >
                {s.label}
              </button>
            ))}
          </nav>

          <div style={{ minWidth: 0 }}>
            {/* ---------------- Overview ---------------- */}
            {section === 'overview' && (
              <div>
                <div className="stat-grid">
                  <div className="stat-card">
                    <div className="k">Total users</div>
                    <div className="v">{fmt(overview?.totalUsers ?? statNum('totalUsers') ?? statNum('users'))}</div>
                  </div>
                  <div className="stat-card">
                    <div className="k">Active today</div>
                    <div className="v">{fmt(overview?.activeToday)}</div>
                  </div>
                  <div className="stat-card">
                    <div className="k">Turnover (demo credits)</div>
                    <div className="v">{fmt(overview?.turnover ?? statNum('volume'))}</div>
                  </div>
                  <div className="stat-card">
                    <div className="k">Turnover today</div>
                    <div className="v">{fmt(overview?.turnoverToday)}</div>
                  </div>
                  <div className="stat-card">
                    <div className="k">Open bets</div>
                    <div className="v">{fmt(overview?.openBets ?? statNum('openBets'))}</div>
                  </div>
                  <div className="stat-card">
                    <div className="k">Open exposure</div>
                    <div className="v">{fmt(overview?.openExposure)}</div>
                  </div>
                  <div className="stat-card">
                    <div className="k">Demo GGR</div>
                    <div className="v">{fmt(overview?.ggr)}</div>
                  </div>
                  <div className="stat-card">
                    <div className="k">GGR today</div>
                    <div className="v">{fmt(overview?.ggrToday)}</div>
                  </div>
                  <div className="stat-card">
                    <div className="k">Live events</div>
                    <div className="v">{fmt(overview?.liveEvents)}</div>
                  </div>
                  <div className="stat-card">
                    <div className="k">Upcoming / Finished</div>
                    <div className="v">
                      {fmt(overview?.upcomingEvents)} / {fmt(overview?.finishedEvents)}
                    </div>
                  </div>
                </div>
                {!overview && (
                  <div className="admin-note">
                    Overview endpoint not available yet — showing the basic stats above. It will fill in once the backend deploy lands.
                  </div>
                )}

                <div className="card">
                  <strong>Live matches</strong>
                  <p className="muted small" style={{ margin: '4px 0 0' }}>{liveNote}</p>
                  {poller && (
                    <p className="muted small" style={{ margin: '4px 0 0' }}>
                      Match feed: {poller.status ?? 'unknown'}
                      {poller.source ? ` · source: ${poller.source}` : ''}
                      {poller.lastPoll ? ` · last poll: ${fmtDate(poller.lastPoll)}` : ''}
                      {poller.lastError ? ` · last error: ${poller.lastError}` : ''}
                    </p>
                  )}
                </div>

                <h2 className="section-title">Recent activity</h2>
                {!overview ? (
                  <div className="card muted">No recent activity yet.</div>
                ) : overview.recentActivity.length === 0 ? (
                  <div className="card muted">No recent activity yet.</div>
                ) : (
                  <div className="card">
                    {overview.recentActivity.slice(0, 20).map((a) => (
                      <div key={a.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
                        <div style={{ fontSize: 13.5 }}>{a.text}</div>
                        <div className="muted small">
                          {a.kind} · {fmtDate(a.createdAt)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ---------------- Users ---------------- */}
            {section === 'users' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Create user</h2>
                <form className="card" onSubmit={submitCreate}>
                  <div className="field">
                    <Label htmlFor="cu-email">Email</Label>
                    <Input id="cu-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="newuser@example.com" />
                  </div>
                  <div className="field">
                    <Label htmlFor="cu-password">Password (min 6 characters)</Label>
                    <Input id="cu-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} placeholder="At least 6 characters" />
                  </div>
                  <div className="field">
                    <Label htmlFor="cu-name">Name (optional)</Label>
                    <Input id="cu-name" type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" />
                  </div>
                  <div className="field">
                    <Label htmlFor="cu-balance">Initial credits (0 – 100,000)</Label>
                    <Input id="cu-balance" type="number" min={0} max={100000} value={initialBalance} onChange={(e) => setInitialBalance(e.target.value)} />
                  </div>
                  <Button type="submit" disabled={creating}>
                    {creating ? 'Creating…' : 'Create user'}
                  </Button>
                  <p className="muted small" style={{ margin: '8px 0 0' }}>
                    Only admins can create accounts — there is no public registration.
                  </p>
                </form>

                <h2 className="section-title">Users ({filteredUsers.length} of {users.length})</h2>
                <div className="field">
                  <Label htmlFor="user-search">Search by email or name</Label>
                  <Input
                    id="user-search"
                    type="search"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search users…"
                  />
                </div>
                <p className="muted small">Tap a row for balance, exposure, limits, bet history and transactions.</p>
                {filteredUsers.length === 0 ? (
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
                        {filteredUsers.map((u) => (
                          <AdminUserRow key={u.id} u={u} onAction={runAction} onDetails={setDetailUser} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ---------------- Bets ---------------- */}
            {section === 'bets' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Bets ({filteredBets.length} of {bets.length})</h2>
                <Tabs value={betTab} onValueChange={(v) => setBetTab(v as typeof betTab)} className="gap-0">
                  <TabsList aria-label="Bet status filter">
                    <TabsTrigger value="all">All</TabsTrigger>
                    <TabsTrigger value="open">Open</TabsTrigger>
                    <TabsTrigger value="settled">Settled</TabsTrigger>
                    <TabsTrigger value="voided">Voided</TabsTrigger>
                  </TabsList>
                </Tabs>
                <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <Label htmlFor="bet-email">Filter by user email</Label>
                    <Input id="bet-email" type="search" value={betEmail} onChange={(e) => setBetEmail(e.target.value)} placeholder="user@example.com" />
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <Label htmlFor="bet-event">Filter by event</Label>
                    <Input id="bet-event" type="search" value={betEvent} onChange={(e) => setBetEvent(e.target.value)} placeholder="Team name or event id" />
                  </div>
                </div>
                {filteredBets.length === 0 ? (
                  <div className="card muted" style={{ marginTop: 10 }}>No bets match these filters.</div>
                ) : (
                  <div className="table-wrap card" style={{ marginTop: 10 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Event / Market</th>
                          <th>Selection</th>
                          <th>Odds</th>
                          <th>Stake</th>
                          <th>Return</th>
                          <th>Status</th>
                          <th>Date</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredBets.slice(0, 100).map((b) => (
                          <tr key={b.id}>
                            <td>
                              {betEventLabel(b) !== b.event_id && <strong>{betEventLabel(b)}</strong>}
                              {betEventLabel(b) !== b.event_id && <br />}
                              <span className="muted small">{b.market}</span>
                              {betUserEmail(b) && (
                                <>
                                  <br />
                                  <span className="muted small">{betUserEmail(b)}</span>
                                </>
                              )}
                            </td>
                            <td>{b.selection}</td>
                            <td>{b.odds}</td>
                            <td>{b.stake}</td>
                            <td>{b.potential_return}</td>
                            <td>{b.status}</td>
                            <td>{fmtDate(b.created_at)}</td>
                            <td>
                              {isOpenBet(b) && (
                                <Button size="sm" variant="outline" type="button" onClick={() => { setVoidBetId(b.id); setVoidReason('') }}>
                                  Void
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ---------------- Markets & Events ---------------- */}
            {section === 'markets' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Markets &amp; Events ({filteredEvents.length})</h2>
                <Tabs value={eventStatus} onValueChange={(v) => setEventStatus(v as typeof eventStatus)} className="gap-0">
                  <TabsList aria-label="Event status filter">
                    <TabsTrigger value="all">All</TabsTrigger>
                    <TabsTrigger value="live">Live</TabsTrigger>
                    <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
                    <TabsTrigger value="finished">Finished</TabsTrigger>
                  </TabsList>
                </Tabs>
                {events.length === 0 && (
                  <div className="admin-note">
                    No events from the admin endpoint yet — it may still be deploying. The public event list on the Sports pages is unaffected.
                  </div>
                )}
                {filteredEvents.length === 0 && events.length > 0 && (
                  <div className="card muted">No events with this status.</div>
                )}
                {filteredEvents.map((ev) => {
                  const expanded = expandedEvent === ev.id
                  return (
                    <Card key={ev.id} className="p-3 shadow-none" style={{ marginTop: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                        <div style={{ minWidth: 0 }}>
                          <strong>{ev.home} vs {ev.away}</strong>
                          <div className="muted small">
                            {ev.league} · {fmtDate(ev.startTime)}
                          </div>
                        </div>
                        <Badge variant={ev.status === 'live' ? 'default' : 'secondary'}>{ev.status}</Badge>
                      </div>
                      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                        <Button size="sm" variant="outline" type="button" onClick={() => setExpandedEvent(expanded ? null : ev.id)}>
                          {expanded ? 'Hide markets' : `Markets (${ev.markets?.length ?? 0})`}
                        </Button>
                        {ev.status !== 'finished' && (
                          <Button
                            size="sm"
                            type="button"
                            onClick={() => { setSettleEventTarget(ev); setSettleWinner(ev.home); setSettleVoid(false); setSettleReason('') }}
                          >
                            Settle
                          </Button>
                        )}
                      </div>
                      {expanded && (
                        <div style={{ marginTop: 10 }}>
                          {(ev.markets ?? []).length === 0 && <p className="muted small">No markets on this event.</p>}
                          {(ev.markets ?? []).map((m) => (
                            <div key={m.name} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid var(--line)', flexWrap: 'wrap' }}>
                              <div style={{ flex: 1, minWidth: 140 }}>
                                <strong style={{ fontSize: 13.5 }}>{m.name}</strong>
                                <div className="muted small">{m.kind} · {m.selections} selections</div>
                              </div>
                              <Badge variant={m.status === 'open' ? 'outline' : 'secondary'}>{m.status}</Badge>
                              {m.status === 'open' ? (
                                <Button size="sm" variant="outline" type="button" onClick={() => void runAction(() => suspendMarket(ev.id, m.name).then(() => undefined), `Market suspended: ${m.name}.`)}>
                                  Suspend
                                </Button>
                              ) : (
                                <Button size="sm" variant="outline" type="button" onClick={() => void runAction(() => resumeMarket(ev.id, m.name).then(() => undefined), `Market resumed: ${m.name}.`)}>
                                  Resume
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </Card>
                  )
                })}
              </div>
            )}

            {/* ---------------- Risk & Exposure ---------------- */}
            {section === 'risk' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Risk &amp; Exposure</h2>
                <div className="stat-grid">
                  <div className="stat-card">
                    <div className="k">Total exposure (demo credits)</div>
                    <div className="v">{fmt(exposure?.totalExposure ?? overview?.openExposure)}</div>
                  </div>
                  <div className="stat-card">
                    <div className="k">Site-wide max stake (demo credits)</div>
                    <div className="v">{fmt(settings?.siteMaxStake)}</div>
                  </div>
                </div>
                {!exposure && (
                  <div className="admin-note">Exposure endpoint not available yet — it will fill in once the backend deploy lands.</div>
                )}
                {settings && (
                  <p className="muted small">
                    Per-bet limits: min {fmt(settings.minStake)} · max {fmt(settings.maxStake)} demo credits.
                  </p>
                )}
                <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Exposure per event</h3>
                {!exposure || exposure.perEvent.length === 0 ? (
                  <div className="card muted">No open exposure right now.</div>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Event</th>
                          <th>Open bets</th>
                          <th>Staked</th>
                          <th>Max payout</th>
                          <th>Pair liability</th>
                          <th>Exposure</th>
                        </tr>
                      </thead>
                      <tbody>
                        {exposure.perEvent.map((r) => (
                          <tr key={r.eventId}>
                            <td>
                              <strong>{r.label}</strong>
                              <br />
                              <span className="muted small">{r.league} · {r.status}</span>
                            </td>
                            <td>{r.openBets}</td>
                            <td>{fmt(r.staked)}</td>
                            <td>{fmt(r.maxPayout)}</td>
                            <td>{fmt(r.pairLiability)}</td>
                            <td>{fmt(r.exposure)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Biggest backers</h3>
                {!exposure || exposure.topBackers.length === 0 ? (
                  <div className="card muted">No backers with open exposure.</div>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>User</th>
                          <th>Open stake</th>
                          <th>Exposure</th>
                        </tr>
                      </thead>
                      <tbody>
                        {exposure.topBackers.map((b) => (
                          <tr key={b.email}>
                            <td>{b.email}</td>
                            <td>{fmt(b.openStake)}</td>
                            <td>{fmt(b.exposure)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ---------------- Payments ---------------- */}
            {section === 'payments' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Top-up requests (demo credits)</h2>
                <Tabs value={topupFilter} onValueChange={(v) => setTopupFilter(v as typeof topupFilter)} className="gap-0">
                  <TabsList aria-label="Top-up request filter">
                    <TabsTrigger value="all">All</TabsTrigger>
                    <TabsTrigger value="pending">Pending ({pendingTopups.length})</TabsTrigger>
                    <TabsTrigger value="decided">Decided</TabsTrigger>
                  </TabsList>
                </Tabs>
                {topups.length === 0 && (
                  <div className="admin-note" style={{ marginTop: 10 }}>
                    No top-up requests yet — the endpoint may still be deploying. Users request demo credits from their Account page.
                  </div>
                )}
                {shownTopups.length === 0 && topups.length > 0 && (
                  <div className="card muted" style={{ marginTop: 10 }}>No requests in this view.</div>
                )}
                {shownTopups.map((r) => {
                  const pending = r.status.toLowerCase() === 'pending'
                  return (
                    <Card key={r.id} className="p-3 shadow-none" style={{ marginTop: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                        <div>
                          <strong>{r.userEmail}</strong>
                          <div className="muted small">
                            Requested {fmtDate(r.createdAt)}
                            {r.decidedAt ? ` · decided ${fmtDate(r.decidedAt)}${r.decidedBy ? ` by ${r.decidedBy}` : ''}` : ''}
                          </div>
                        </div>
                        <Badge variant={pending ? 'default' : r.status.toLowerCase() === 'approved' ? 'outline' : 'destructive'}>
                          {r.status}
                        </Badge>
                      </div>
                      <div style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>{fmt(r.amount)} demo credits</div>
                      {r.note && <p className="muted small" style={{ margin: '4px 0 0' }}>Note: {r.note}</p>}
                      {pending && (
                        <div style={{ marginTop: 10 }}>
                          <div className="field" style={{ marginBottom: 8 }}>
                            <Label htmlFor={`reject-note-${r.id}`}>Reject note (optional)</Label>
                            <Input
                              id={`reject-note-${r.id}`}
                              type="text"
                              value={rejectNoteByReq[r.id] ?? ''}
                              onChange={(e) => setRejectNoteByReq((prev) => ({ ...prev, [r.id]: e.target.value }))}
                              placeholder="Reason for rejecting"
                            />
                          </div>
                          <div className="admin-row-actions">
                            <Button size="sm" type="button" onClick={() => void runAction(() => approveTopupRequest(r.id).then(() => undefined), `Top-up approved: ${fmt(r.amount)} demo credits to ${r.userEmail}.`)}>
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              type="button"
                              onClick={() => void runAction(() => rejectTopupRequest(r.id, rejectNoteByReq[r.id]).then(() => undefined), `Top-up rejected for ${r.userEmail}.`)}
                            >
                              Reject
                            </Button>
                          </div>
                        </div>
                      )}
                    </Card>
                  )
                })}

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
                            <td>{fmtDate(t.created_at)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ---------------- Promotions ---------------- */}
            {section === 'promotions' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Create promotion</h2>
                <form className="card" onSubmit={submitPromo}>
                  <div className="field">
                    <Label htmlFor="promo-title">Title</Label>
                    <Input id="promo-title" type="text" value={promoTitle} onChange={(e) => setPromoTitle(e.target.value)} required placeholder="e.g. Welcome bonus" />
                  </div>
                  <div className="field">
                    <Label htmlFor="promo-desc">Description (optional)</Label>
                    <Input id="promo-desc" type="text" value={promoDesc} onChange={(e) => setPromoDesc(e.target.value)} placeholder="What is this bonus for?" />
                  </div>
                  <div className="field">
                    <Label htmlFor="promo-bonus">Bonus amount (demo credits)</Label>
                    <Input id="promo-bonus" type="number" min={1} value={promoBonus} onChange={(e) => setPromoBonus(e.target.value)} required />
                  </div>
                  <Button type="submit" disabled={promoBusy}>
                    {promoBusy ? 'Creating…' : 'Create promotion'}
                  </Button>
                </form>

                <h2 className="section-title">Promotions ({promos.length})</h2>
                {promos.length === 0 && (
                  <div className="admin-note">No promotions yet — the endpoint may still be deploying.</div>
                )}
                {promos.map((p) => (
                  <Card key={p.id} className="p-3 shadow-none" style={{ marginTop: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <div>
                        <strong>{p.title}</strong>
                        <div className="muted small">
                          {p.description || 'No description'} · Bonus {fmt(p.bonusAmount)} demo credits · Created {fmtDate(p.createdAt)}
                          {p.createdBy ? ` by ${p.createdBy}` : ''}
                        </div>
                      </div>
                      <Badge variant={p.active ? 'default' : 'secondary'}>{p.active ? 'Active' : 'Inactive'}</Badge>
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                      <Button
                        size="sm"
                        variant="outline"
                        type="button"
                        onClick={() => void runAction(() => updatePromotion(p.id, { active: !p.active }).then(() => undefined), `Promotion ${p.active ? 'deactivated' : 'activated'}: ${p.title}.`)}
                      >
                        {p.active ? 'Deactivate' : 'Activate'}
                      </Button>
                      <div className="field" style={{ marginBottom: 0, flex: '1 1 180px' }}>
                        <Label htmlFor={`grant-${p.id}`}>Grant to user</Label>
                        <select
                          id={`grant-${p.id}`}
                          value={grantUserByPromo[p.id] ?? ''}
                          onChange={(e) => setGrantUserByPromo((prev) => ({ ...prev, [p.id]: e.target.value }))}
                        >
                          <option value="">Select a user…</option>
                          {users.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.email}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Button
                        size="sm"
                        type="button"
                        disabled={!grantUserByPromo[p.id]}
                        onClick={() => {
                          const uid = grantUserByPromo[p.id]
                          if (!uid) return
                          void runAction(
                            () => grantPromotion(p.id, uid).then(() => undefined),
                            `Granted ${p.title} (+${fmt(p.bonusAmount)} demo credits).`,
                          )
                        }}
                      >
                        Grant
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}

            {/* ---------------- Reports ---------------- */}
            {section === 'reports' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Reports</h2>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Tabs value={String(reportDays)} onValueChange={(v) => { setReportDays(Number(v)); setTimeout(() => void load(), 0) }} className="gap-0">
                    <TabsList aria-label="Report range">
                      <TabsTrigger value="7">7 days</TabsTrigger>
                      <TabsTrigger value="30">30 days</TabsTrigger>
                      <TabsTrigger value="90">90 days</TabsTrigger>
                    </TabsList>
                  </Tabs>
                  <Button variant="outline" type="button" onClick={exportReportsCsv} disabled={!reports || reports.daily.length === 0}>
                    Export CSV
                  </Button>
                </div>
                {!reports && (
                  <div className="admin-note">Reports endpoint not available yet — it will fill in once the backend deploy lands.</div>
                )}
                <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Daily turnover / GGR (demo credits)</h3>
                {!reports || reports.daily.length === 0 ? (
                  <div className="card muted">No daily data for this range.</div>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Turnover</th>
                          <th>GGR</th>
                          <th>Bets</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reports.daily.map((d) => (
                          <tr key={d.date}>
                            <td>{d.date}</td>
                            <td>{fmt(d.turnover)}</td>
                            <td>{fmt(d.ggr)}</td>
                            <td>{d.bets}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Top winners</h3>
                {!reports || reports.topWinners.length === 0 ? (
                  <div className="card muted">No winners in this range.</div>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>User</th>
                          <th>Net (demo credits)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reports.topWinners.map((w) => (
                          <tr key={w.email}>
                            <td>{w.email}</td>
                            <td>{fmt(w.net)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Top losers</h3>
                {!reports || reports.topLosers.length === 0 ? (
                  <div className="card muted">No losers in this range.</div>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>User</th>
                          <th>Net (demo credits)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reports.topLosers.map((l) => (
                          <tr key={l.email}>
                            <td>{l.email}</td>
                            <td>{fmt(l.net)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ---------------- Settings ---------------- */}
            {section === 'settings' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Site settings</h2>
                {!settings && (
                  <div className="admin-note">Settings endpoint not available yet — the form will fill in once the backend deploy lands.</div>
                )}
                <form className="card" onSubmit={saveSettings}>
                  <div className="field">
                    <Label htmlFor="set-commission">Commission %</Label>
                    <Input id="set-commission" type="number" min={0} step={0.1} value={fCommission} onChange={(e) => setFCommission(e.target.value)} />
                  </div>
                  <div className="field">
                    <Label htmlFor="set-minstake">Min stake (demo credits)</Label>
                    <Input id="set-minstake" type="number" min={0} value={fMinStake} onChange={(e) => setFMinStake(e.target.value)} />
                  </div>
                  <div className="field">
                    <Label htmlFor="set-maxstake">Max stake per bet (demo credits)</Label>
                    <Input id="set-maxstake" type="number" min={0} value={fMaxStake} onChange={(e) => setFMaxStake(e.target.value)} />
                  </div>
                  <div className="field">
                    <Label htmlFor="set-sitemax">Site max stake (demo credits)</Label>
                    <Input id="set-sitemax" type="number" min={0} value={fSiteMaxStake} onChange={(e) => setFSiteMaxStake(e.target.value)} />
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, fontWeight: 600 }}>
                    <input type="checkbox" checked={fMaintenance} onChange={(e) => setFMaintenance(e.target.checked)} style={{ width: 20, height: 20 }} />
                    Maintenance mode (disables placing bets)
                  </label>
                  <div className="field" style={{ marginTop: 10 }}>
                    <Label htmlFor="set-announcement">Announcement banner text (empty = no banner)</Label>
                    <Input id="set-announcement" type="text" value={fAnnouncement} onChange={(e) => setFAnnouncement(e.target.value)} placeholder="e.g. Demo maintenance tonight" />
                  </div>
                  {settingsSaved && <div className="card" style={{ marginBottom: 10 }}>{settingsSaved}</div>}
                  <Button type="submit" disabled={settingsBusy}>
                    {settingsBusy ? 'Saving…' : 'Save settings'}
                  </Button>
                </form>
              </div>
            )}

            {/* ---------------- Audit Log ---------------- */}
            {section === 'audit' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Audit log ({audit.length})</h2>
                {audit.length === 0 ? (
                  <div className="card muted">No admin actions logged yet — the endpoint may still be deploying.</div>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>When</th>
                          <th>Admin</th>
                          <th>Action</th>
                          <th>Detail</th>
                        </tr>
                      </thead>
                      <tbody>
                        {audit.map((a) => (
                          <tr key={a.id}>
                            <td>{fmtDate(a.createdAt)}</td>
                            <td>{a.adminEmail}</td>
                            <td>{a.action}</td>
                            <td>{a.detail}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <p className="muted small">Data refreshes every 30 seconds, or tap the refresh icon in the top bar.</p>
          </div>
        </div>
      )}

      {/* User detail dialog */}
      <UserDetailDialog user={detailUser} onClose={() => setDetailUser(null)} onSaved={() => void load()} />

      {/* Void bet dialog */}
      <Dialog open={voidBetId !== null} onOpenChange={(open) => { if (!open) { setVoidBetId(null); setVoidReason('') } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Void bet?</DialogTitle>
            <DialogDescription>
              {voidTarget
                ? `Void ${voidTarget.selection} @ ${voidTarget.odds} for ${voidTarget.stake} demo credits? The stake will be refunded.`
                : 'Void this bet? The stake will be refunded.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitVoidBet}>
            <div className="field">
              <Label htmlFor="void-reason">Reason (required)</Label>
              <Input id="void-reason" type="text" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} required placeholder="e.g. Market error" />
            </div>
            <DialogFooter>
              <Button variant="outline" type="button" onClick={() => { setVoidBetId(null); setVoidReason('') }}>
                Cancel
              </Button>
              <Button type="submit">Void bet</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Settle event dialog */}
      <Dialog open={settleEventTarget !== null} onOpenChange={(open) => { if (!open) setSettleEventTarget(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Settle event</DialogTitle>
            <DialogDescription>
              {settleEventTarget ? `${settleEventTarget.home} vs ${settleEventTarget.away} — pick the Match Winner, or void the event.` : ''}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitSettle}>
            <div className="field">
              <Label htmlFor="settle-winner">Winner</Label>
              <select
                id="settle-winner"
                value={settleWinner}
                onChange={(e) => setSettleWinner(e.target.value)}
                disabled={settleVoid}
              >
                {settleEventTarget && [settleEventTarget.home, settleEventTarget.away].map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, fontWeight: 600 }}>
              <input type="checkbox" checked={settleVoid} onChange={(e) => setSettleVoid(e.target.checked)} style={{ width: 20, height: 20 }} />
              Void this event instead (refund all open bets)
            </label>
            {settleVoid && (
              <div className="field" style={{ marginTop: 8 }}>
                <Label htmlFor="settle-reason">Void reason (optional)</Label>
                <Input id="settle-reason" type="text" value={settleReason} onChange={(e) => setSettleReason(e.target.value)} placeholder="e.g. Match abandoned" />
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" type="button" onClick={() => setSettleEventTarget(null)}>
                Cancel
              </Button>
              <Button type="submit">{settleVoid ? 'Void event' : 'Settle event'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
