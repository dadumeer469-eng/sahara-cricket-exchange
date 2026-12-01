import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ApiError,
  adminUserCredit,
  agentCredit,
  approveTopupRequest,
  correctBet,
  createAgent,
  createPromotion,
  createUser,
  deleteUser,
  downloadSettlementCsv,
  fetchAdminBets,
  fetchAdminEvents,
  fetchAdminExposure,
  fetchAdminMatches,
  fetchAdminMatchReport,
  fetchAdminMe,
  fetchAdminOverview,
  fetchAdminSettings,
  fetchAdminStats,
  fetchAdminTransactions,
  fetchAdminTree,
  fetchAdminUserDetail,
  fetchAdminUsers,
  fetchAgentDetail,
  fetchAgentReports,
  fetchAgents,
  fetchAuditLog,
  fetchDashboard,
  fetchLive,
  fetchPlayers,
  fetchPromotions,
  fetchReports,
  fetchRisk,
  fetchSettlement,
  fetchSettlements,
  fetchTopupRequests,
  generateSettlement,
  getVerifyHealth,
  getVerifyLogs,
  getVerifyScraper,
  grantPromotion,
  manualSettleBet,
  rejectTopupRequest,
  resumeMarket,
  resumeVerification,
  setUserBlocked,
  settleEvent,
  suspendMarket,
  suspendVerification,
  updateAdminSetting,
  updateAgentLimits,
  updatePromotion,
  updateUserLimits,
  updateUserRole,
  voidBet,
} from '../api'
import type {
  AdminEvent,
  AdminExposure,
  AdminMatchReport,
  AdminMatchSummary,
  AdminOverview,
  AdminReports,
  AdminRole,
  AdminUserDetail,
  AgentDetail,
  AgentPnl,
  AgentStats,
  AuditEntry,
  Bet,
  DashboardData,
  PlayerRow,
  Promotion,
  RiskData,
  Settlement,
  SiteSettings,
  StaffMe,
  TopupRequest,
  TreeNode,
  UnifiedBetRow,
  User,
  VerifyHealth,
  VerifyLogEntry,
  VerifyLogResult,
  VerifyLogsParams,
  VerifyScraperStatus,
  WalletTx,
} from '../api'
import { useAuth } from '../auth'
import { NoticeBanner, ErrorBox, Loading, useAutoRefresh } from '../components/Layout'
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
  | 'agents'
  | 'players'
  | 'users'
  | 'bets'
  | 'match-reports'
  | 'markets'
  | 'risk'
  | 'monitoring'
  | 'payments'
  | 'promotions'
  | 'reports'
  | 'settlements'
  | 'hierarchy'
  | 'settings'
  | 'audit'

// Master admin sees everything; an agent sees only its own downline —
// never master settings, promotions, markets or the audit log.
const MASTER_SECTIONS: Array<{ id: SectionId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'agents', label: 'Agents' },
  { id: 'players', label: 'Players' },
  { id: 'users', label: 'Users' },
  { id: 'bets', label: 'Bets' },
  { id: 'match-reports', label: 'Match Reports' },
  { id: 'markets', label: 'Markets & Events' },
  { id: 'risk', label: 'Risk & Exposure' },
  { id: 'monitoring', label: 'Puppeteer Monitoring' },
  { id: 'payments', label: 'Payments' },
  { id: 'promotions', label: 'Promotions' },
  { id: 'reports', label: 'Reports' },
  { id: 'settlements', label: 'Settlements' },
  { id: 'hierarchy', label: 'Hierarchy' },
  { id: 'settings', label: 'Settings' },
  { id: 'audit', label: 'Audit Log' },
]

const AGENT_SECTIONS: Array<{ id: SectionId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'players', label: 'My Players' },
  { id: 'bets', label: 'Bets' },
  { id: 'risk', label: 'Risk & Exposure' },
  { id: 'payments', label: 'Payments' },
  { id: 'settlements', label: 'My Settlement' },
]

function fmt(n: number | null | undefined): string {
  return typeof n === 'number' ? n.toLocaleString('en-US') : '—'
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-GB')
}

/** A hung endpoint must never hold a section hostage: give up after 12s
 * (admin endpoints now answer in ~1–2s) and let the section show its own
 * Retry instead of spinning forever. The late response is ignored. */
const SECTION_TIMEOUT_MS = 12000

/** Shape guard (1 Dec 2026): an admin endpoint has returned an error
 * OBJECT with HTTP 200 where the panel expects an ARRAY. Feeding that
 * object straight into a setter crashed the WHOLE panel (topups.filter
 * on an object = blank page). An unexpected shape is a failed section
 * (Retry), never a crash. */
function asArray<T>(v: T[] | object | null | undefined, label: string): T[] {
  if (Array.isArray(v)) return v as T[]
  throw new Error(`${label}: expected an array, got ${v === null ? 'null' : typeof v}`)
}
async function safeTimeout<T>(p: Promise<T>, ms = SECTION_TIMEOUT_MS): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      p,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms)
      }),
    ])
  } catch {
    return null
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** Per-section status line (1 Dec 2026, owner complaint: panel stuck on
 * loading for 30 min) — the panel never shows one global spinner. Each
 * section reports its own state: a loading line while its data is still
 * coming, an honest error + Retry after a failure. Renders nothing once
 * the section has data (a slow refresh never flickers the panel). */
function SectionStatus({ label, pending, failed, onRetry }: {
  label: string
  pending: boolean
  failed: boolean
  onRetry: () => void
}) {
  if (pending) {
    return (
      <div className="card muted" role="status" aria-live="polite">
        Loading {label}…
      </div>
    )
  }
  if (failed) {
    return (
      <div className="card" role="alert">
        <span className="muted">Could not load {label}. </span>
        <button type="button" className="admin-nav-btn" onClick={onRetry}>
          Retry
        </button>
      </div>
    )
  }
  return null
}

function isOpenBet(b: { status: string }): boolean {
  const s = (b.status || '').toLowerCase()
  return s === 'open' || s === 'pending' || s === 'unsettled' || s === 'active'
}

function betUserEmail(b: Bet | UnifiedBetRow): string {
  return (
    (b as UnifiedBetRow).userEmail ??
    (b as Bet).user_email ??
    (b as Bet).email ??
    (b as UnifiedBetRow).backerEmail ??
    ''
  )
}

function betEventLabel(b: Bet | UnifiedBetRow): string {
  return (
    (b as UnifiedBetRow).eventLabel ??
    (b as Bet).event_label ??
    (b as UnifiedBetRow).eventId ??
    (b as Bet).event_id ??
    ''
  )
}

/* ---------------- Unified bet rows (GET /admin/bets, match reports, user history) ----------------
 * One list covers legacy bets, exchange offers and matched pairs — a user with
 * only matched exchange bets used to show "No bets yet" because this panel
 * read the legacy bets table alone. Fancy rows carry market 'Fancy' and the
 * fancy row name as the selection. */

function kindLabel(kind: UnifiedBetRow['kind'] | undefined): string {
  if (kind === 'offer') return 'Offer'
  if (kind === 'pair') return 'Pair'
  return 'Bet'
}

function unifiedCreatedAt(r: UnifiedBetRow): string {
  return r.createdAt ?? r.created_at ?? ''
}

/** Who this row belongs to. Pair rows have no single user — show backer ↔ layer. */
function unifiedBetActors(r: UnifiedBetRow): string {
  if (r.userEmail) return r.userEmail
  if (r.backerEmail || r.layerEmail) {
    if (r.backerEmail && r.layerEmail) return `${r.backerEmail} ↔ ${r.layerEmail}`
    return r.backerEmail ?? r.layerEmail ?? ''
  }
  return betUserEmail(r)
}

/** Newest first — "date-wise" everywhere the unified list is shown. */
function sortUnifiedNewest(rows: UnifiedBetRow[]): UnifiedBetRow[] {
  return [...rows].sort((a, b) => {
    const ta = new Date(unifiedCreatedAt(a)).getTime()
    const tb = new Date(unifiedCreatedAt(b)).getTime()
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta)
  })
}

function UnifiedBetsTable({
  rows,
  limit = 100,
  showUser = true,
  showEvent = true,
}: {
  rows: UnifiedBetRow[]
  limit?: number
  showUser?: boolean
  showEvent?: boolean
}) {
  const sorted = sortUnifiedNewest(rows).slice(0, limit)
  if (sorted.length === 0) return <p className="muted small">No bets yet.</p>
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Type</th>
            {showEvent && <th>Event / Market</th>}
            {!showEvent && <th>Market</th>}
            <th>Selection</th>
            <th>Rate</th>
            <th>Stake</th>
            <th>Status</th>
            <th>Time &amp; date</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={`${r.kind}-${r.id}`}>
              <td>
                <Badge variant={r.kind === 'offer' ? 'secondary' : r.kind === 'pair' ? 'outline' : 'default'}>
                  {kindLabel(r.kind)}
                </Badge>
                {r.side && (
                  <>
                    <br />
                    <span className="muted small">{r.side}</span>
                  </>
                )}
              </td>
              <td>
                {showEvent && betEventLabel(r) && (
                  <>
                    <strong>{betEventLabel(r)}</strong>
                    <br />
                  </>
                )}
                <span className="muted small">{r.market}</span>
                {showUser && unifiedBetActors(r) && (
                  <>
                    <br />
                    <span className="muted small">{unifiedBetActors(r)}</span>
                  </>
                )}
              </td>
              <td>{r.selection}</td>
              <td>{r.odds}</td>
              <td>
                {fmt(r.stake)}
                {r.kind === 'offer' && r.matchedStake !== undefined && r.matchedStake !== null && (
                  <>
                    <br />
                    <span className="muted small">matched {fmt(r.matchedStake)}</span>
                  </>
                )}
                {r.kind === 'pair' && r.liability !== undefined && r.liability !== null && (
                  <>
                    <br />
                    <span className="muted small">liability {fmt(r.liability)}</span>
                  </>
                )}
                {r.potential_return !== undefined && r.potential_return !== null && (
                  <>
                    <br />
                    <span className="muted small">return {fmt(r.potential_return)}</span>
                  </>
                )}
              </td>
              <td>
                {r.status}
                {r.winner ? (
                  <>
                    <br />
                    <span className="muted small">winner: {r.winner}</span>
                  </>
                ) : null}
                {r.realised !== undefined && r.realised !== null && r.status.toLowerCase() !== 'open' && (
                  <>
                    <br />
                    <span className={r.realised >= 0 ? 'pl-profit' : 'pl-loss'}>
                      {r.realised >= 0 ? '+' : ''}
                      {fmt(r.realised)}
                    </span>
                  </>
                )}
              </td>
              <td>{fmtDate(unifiedCreatedAt(r))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Net P/L figure: green profit, red loss, muted zero. */
function NetCell({ net }: { net: number | null | undefined }) {
  if (net === null || net === undefined) return <>—</>
  if (net === 0) return <span className="pl-zero">0</span>
  return <span className={net > 0 ? 'pl-profit' : 'pl-loss'}>{net > 0 ? '+' : ''}{fmt(net)}</span>
}

/* ---------------- User row (kept from the old panel, + Details) ---------------- */

/* ---------------- Funds control (Add / Withdraw) — Users + Players rows -------- */

function FundsControl({
  userId,
  email,
  disabled,
  onAction,
}: {
  userId: string
  email: string
  disabled?: boolean
  onAction: (fn: () => Promise<void>, okMsg: string) => Promise<void>
}) {
  const [amount, setAmount] = useState('1000')
  const add = () => {
    const amt = Number(amount)
    if (!Number.isFinite(amt) || amt < 1) return
    void onAction(() => adminUserCredit(userId, amt).then(() => undefined), `Added ${amt} credits to ${email}.`)
  }
  const withdraw = () => {
    const amt = Number(amount)
    if (!Number.isFinite(amt) || amt < 1) return
    void onAction(
      () => adminUserCredit(userId, -amt).then(() => undefined),
      `Withdrew ${amt} credits from ${email}.`,
    )
  }
  return (
    <div className="admin-row-actions">
      <Input
        className="amount-input"
        type="number"
        min={1}
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        aria-label={`Amount for ${email}`}
        disabled={disabled}
      />
      <Button size="sm" type="button" onClick={add} disabled={disabled}>
        Add funds
      </Button>
      <Button size="sm" variant="secondary" type="button" onClick={withdraw} disabled={disabled}>
        Withdraw funds
      </Button>
    </div>
  )
}

function roleLabel(role: string): string {
  if (role === 'admin') return 'Master Admin'
  if (role === 'agent') return 'Agent'
  return 'Player'
}

function AdminUserRow({
  u,
  agents,
  masterAdminId,
  onAction,
  onDetails,
}: {
  u: User
  agents: AgentStats[]
  masterAdminId: string | null
  onAction: (fn: () => Promise<void>, okMsg: string) => Promise<void>
  onDetails: (u: User) => void
}) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [roleTarget, setRoleTarget] = useState<AdminRole>(
    u.role === 'admin' ? 'admin' : u.role === 'agent' ? 'agent' : 'user',
  )
  const [roleParentId, setRoleParentId] = useState('')
  const [roleCommission, setRoleCommission] = useState('20')
  const [roleCreditLimit, setRoleCreditLimit] = useState('50000')
  const isAdmin = u.role === 'admin'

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
  const applyRole = () => {
    if (roleTarget === u.role) return
    const payload: { role: AdminRole; parentId?: string; commissionPct?: number; creditLimit?: number } = {
      role: roleTarget,
    }
    if (roleTarget === 'agent') {
      // Parent defaults to the master admin; commission + credit limit are
      // required for an agent and capped by the backend.
      payload.parentId = roleParentId || masterAdminId || undefined
      const comm = Number(roleCommission)
      const limit = Number(roleCreditLimit)
      if (!Number.isFinite(comm) || comm < 0) return
      if (!Number.isFinite(limit) || limit < 0) return
      payload.commissionPct = comm
      payload.creditLimit = limit
    }
    void onAction(
      () => updateUserRole(u.id, payload).then(() => undefined),
      `Role changed: ${u.email} is now ${roleLabel(roleTarget)}.`,
    )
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
        <td>
          {isAdmin ? (
            <Badge>Master Admin</Badge>
          ) : u.role === 'agent' ? (
            <Badge variant="default">Agent · {u.commissionPct ?? 0}%</Badge>
          ) : (
            <Badge variant="secondary">Player</Badge>
          )}
          {u.parentEmail && <><br /><span className="muted small">Agent: {u.parentEmail}</span></>}
        </td>
        <td>
          {u.blocked ? (
            <Badge variant="destructive">Blocked</Badge>
          ) : (
            <Badge variant="outline">Active</Badge>
          )}
        </td>
        <td onClick={(e) => e.stopPropagation()}>
          <FundsControl userId={u.id} email={u.email} disabled={isAdmin} onAction={onAction} />
          <div className="admin-row-actions" style={{ marginTop: 6 }}>
            <select
              value={roleTarget}
              onChange={(e) => setRoleTarget(e.target.value as AdminRole)}
              aria-label={`Role for ${u.email}`}
              disabled={isAdmin}
            >
              <option value="user">Player</option>
              <option value="agent">Agent</option>
              <option value="admin">Master Admin</option>
            </select>
            <Button size="sm" variant="outline" type="button" onClick={applyRole} disabled={isAdmin || roleTarget === u.role}>
              Set role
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
          {roleTarget === 'agent' && !isAdmin && (
            <div className="admin-row-actions" style={{ marginTop: 6 }}>
              <select
                value={roleParentId}
                onChange={(e) => setRoleParentId(e.target.value)}
                aria-label={`Parent for ${u.email} as agent`}
              >
                <option value="">Master admin (default parent)</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>{a.email}</option>
                ))}
              </select>
              <Input
                className="amount-input"
                type="number"
                min={0}
                max={90}
                step={0.5}
                value={roleCommission}
                onChange={(e) => setRoleCommission(e.target.value)}
                aria-label="Commission %"
              />
              <Input
                className="amount-input"
                type="number"
                min={0}
                value={roleCreditLimit}
                onChange={(e) => setRoleCreditLimit(e.target.value)}
                aria-label="Credit limit"
              />
            </div>
          )}
          {roleTarget === 'agent' && !isAdmin && (
            <div className="muted small">As agent: parent, commission % and credit limit above.</div>
          )}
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
  const [maxWin, setMaxWin] = useState('')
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
        setMaxWin(d.user.maxWin === null || d.user.maxWin === undefined ? '' : String(d.user.maxWin))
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
    const mw = maxWin.trim() === '' ? null : Number(maxWin)
    if (mw !== null && (!Number.isFinite(mw) || mw < 0)) {
      setSaveMsg('Max win must be a positive number, or empty for no limit.')
      return
    }
    setSaving(true)
    setSaveMsg(null)
    try {
      await updateUserLimits(user.id, { maxStake: ms, maxWin: mw, vip, tag: tag.trim() || null })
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
          <DialogDescription>{user?.email ?? ''}</DialogDescription>
        </DialogHeader>
        {loading && <Loading />}
        {err && <ErrorBox message={err} />}
        {!loading && !err && !detail && user && (
          <p className="muted small">User detail endpoint not available yet — showing basic info only.</p>
        )}
        {user && (
          <div className="stat-grid" style={{ marginBottom: 0 }}>
            <div className="stat-card">
              <div className="k">Balance (credits)</div>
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
              Escrow held: {fmt(detail.exposure.escrowHeld)} credits · Joined:{' '}
              {fmtDate(detail.user.createdAt)} · {detail.user.vip ? 'VIP' : 'Standard'}
              {detail.user.tag ? ` · Tag: ${detail.user.tag}` : ''}
              {detail.user.parentEmail ? ` · Agent: ${detail.user.parentEmail}` : ''}
              {detail.user.role === 'agent' ? ` · Commission: ${detail.user.commissionPct ?? 0}% · Credit limit: ${fmt(detail.user.creditLimit)}` : ''}
            </p>
            <form onSubmit={saveLimits} style={{ marginTop: 12 }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Limits</h3>
              <div className="field">
                <Label htmlFor="ud-maxstake">Max stake per bet (credits, empty = no limit)</Label>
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
                <Label htmlFor="ud-maxwin">Max win per bet (credits, empty = no limit)</Label>
                <Input
                  id="ud-maxwin"
                  type="number"
                  min={0}
                  value={maxWin}
                  onChange={(e) => setMaxWin(e.target.value)}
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
            <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>
              Bet history ({(detail.betHistory ?? detail.bets ?? []).length})
            </h3>
            {detail.betHistory ? (
              // Unified history: legacy bets + exchange offers + matched pairs,
              // newest first. Fancy rows show market 'Fancy' + the fancy row name.
              <UnifiedBetsTable rows={detail.betHistory} limit={50} showUser={false} showEvent />
            ) : (detail.bets ?? []).length === 0 ? (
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
                    {(detail.bets ?? []).slice(0, 20).map((b) => (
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
            {detail.matchPL && (
              <>
                <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>
                  P/L per match ({detail.matchPL.matches.length})
                </h3>
                {detail.matchPL.matches.length === 0 ? (
                  <p className="muted small">No settled match P/L yet.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Match</th>
                          <th>Staked</th>
                          <th>Won</th>
                          <th>Net</th>
                          <th>Open stake</th>
                          <th>Bets</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.matchPL.matches.map((m) => (
                          <tr key={m.eventId}>
                            <td>
                              <strong>{m.label}</strong>
                              <br />
                              <span className="muted small">{m.league} · {m.status}</span>
                            </td>
                            <td>{fmt(m.staked)}</td>
                            <td>{fmt(m.wonAmount)}</td>
                            <td><NetCell net={m.net} /></td>
                            <td>{fmt(m.openStake)}</td>
                            <td>{m.bets}</td>
                          </tr>
                        ))}
                        <tr>
                          <td><strong>Total</strong></td>
                          <td><strong>{fmt(detail.matchPL.totals.staked)}</strong></td>
                          <td><strong>{fmt(detail.matchPL.totals.wonAmount)}</strong></td>
                          <td><NetCell net={detail.matchPL.totals.net} /></td>
                          <td><strong>{fmt(detail.matchPL.totals.openStake)}</strong></td>
                          <td><strong>{detail.matchPL.totals.bets}</strong></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </>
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

/* ---------------- Agent detail dialog (master: full downline view) ---------------- */

function AgentDetailDialog({
  agentId,
  onClose,
  onAction,
}: {
  agentId: string | null
  onClose: () => void
  onAction: (fn: () => Promise<void>, okMsg: string) => Promise<void>
}) {
  const [detail, setDetail] = useState<AgentDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [creditAmount, setCreditAmount] = useState('10000')
  const [creditDirection, setCreditDirection] = useState<'topup' | 'topdown'>('topup')
  const [creditReason, setCreditReason] = useState('')
  const [limitCredit, setLimitCredit] = useState('')
  const [limitCommission, setLimitCommission] = useState('')

  useEffect(() => {
    if (!agentId) {
      setDetail(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setErr(null)
    fetchAgentDetail(agentId)
      .then((d) => {
        if (cancelled) return
        setDetail(d)
        setLimitCredit(String(d.agent.creditLimit))
        setLimitCommission(String(d.agent.commissionPct))
      })
      .catch((e) => {
        if (!cancelled) setErr(e instanceof ApiError ? e.message : 'Could not load agent detail.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [agentId])

  const a = detail?.agent
  return (
    <Dialog open={agentId !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{a ? `${a.name} — agent` : 'Agent details'}</DialogTitle>
          <DialogDescription>
            {a ? `${a.email} · Commission ${a.commissionPct}%` : ''}
          </DialogDescription>
        </DialogHeader>
        {loading && <Loading />}
        {err && <ErrorBox message={err} />}
        {a && (
          <>
            <div className="stat-grid" style={{ marginBottom: 0 }}>
              <div className="stat-card"><div className="k">Players</div><div className="v">{fmt(a.playersCount)}</div></div>
              <div className="stat-card"><div className="k">Balance</div><div className="v">{fmt(a.balance)}</div></div>
              <div className="stat-card"><div className="k">Credit limit</div><div className="v">{fmt(a.creditLimit)}</div></div>
              <div className="stat-card"><div className="k">Credit used</div><div className="v">{fmt(a.creditUsed)}</div></div>
              <div className="stat-card"><div className="k">Remaining credit</div><div className="v">{fmt(a.remainingCredit)}</div></div>
              <div className="stat-card"><div className="k">Turnover</div><div className="v">{fmt(a.turnover)}</div></div>
              <div className="stat-card"><div className="k">Open exposure</div><div className="v">{fmt(a.openExposure)}</div></div>
              <div className="stat-card"><div className="k">GGR ({a.period})</div><div className="v">{fmt(a.ggr)}</div></div>
              <div className="stat-card"><div className="k">Commission earned ({a.period})</div><div className="v">{fmt(a.commissionEarned)}</div></div>
              <div className="stat-card"><div className="k">Master override</div><div className="v">{fmt(a.masterOverride)}</div></div>
            </div>
            <p className="muted small" style={{ margin: '8px 0 0' }}>
              {a.blocked ? 'BLOCKED — its whole downline cannot bet.' : 'Active.'} Joined {fmtDate(a.createdAt)}
            </p>

            <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Add / withdraw funds</h3>
            <div style={{ display: 'grid', gap: 8 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <Label htmlFor="ag-credit-amount">Amount (credits)</Label>
                <Input id="ag-credit-amount" type="number" min={1} value={creditAmount} onChange={(e) => setCreditAmount(e.target.value)} />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <Label htmlFor="ag-credit-dir">Direction</Label>
                <select id="ag-credit-dir" value={creditDirection} onChange={(e) => setCreditDirection(e.target.value as 'topup' | 'topdown')}>
                  <option value="topup">Add funds (master → agent)</option>
                  <option value="topdown">Withdraw funds (agent → master)</option>
                </select>
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <Label htmlFor="ag-credit-reason">Reason (optional)</Label>
                <Input id="ag-credit-reason" type="text" value={creditReason} onChange={(e) => setCreditReason(e.target.value)} placeholder="e.g. Weekly float" />
              </div>
              <div className="admin-row-actions">
                <Button
                  size="sm"
                  type="button"
                  onClick={() => {
                    const amt = Number(creditAmount)
                    if (!Number.isFinite(amt) || amt < 1) return
                    void onAction(
                      () => agentCredit(a.id, { direction: creditDirection, amount: amt, reason: creditReason.trim() || undefined }).then(() => undefined),
                      `Agent funds ${creditDirection === 'topup' ? 'added' : 'withdrawn'} by ${amt} for ${a.email}.`,
                    )
                  }}
                >
                  {creditDirection === 'topup' ? 'Add funds' : 'Withdraw funds'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  type="button"
                  onClick={() => void onAction(
                    () => setUserBlocked(a.id, !a.blocked).then(() => undefined),
                    `${a.email} ${a.blocked ? 'unblocked' : 'blocked — its whole downline stops betting'}.`,
                  )}
                >
                  {a.blocked ? 'Unblock agent' : 'Block / freeze agent'}
                </Button>
              </div>
            </div>

            <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Limits</h3>
            <div style={{ display: 'grid', gap: 8 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <Label htmlFor="ag-limit-credit">Credit limit (credits)</Label>
                <Input id="ag-limit-credit" type="number" min={0} value={limitCredit} onChange={(e) => setLimitCredit(e.target.value)} />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <Label htmlFor="ag-limit-comm">Commission % (max = ceiling)</Label>
                <Input id="ag-limit-comm" type="number" min={0} max={90} step={0.5} value={limitCommission} onChange={(e) => setLimitCommission(e.target.value)} />
              </div>
              <div>
                <Button
                  size="sm"
                  type="button"
                  onClick={() => {
                    const cl = Number(limitCredit)
                    const cm = Number(limitCommission)
                    if (!Number.isFinite(cl) || !Number.isFinite(cm)) return
                    void onAction(
                      () => updateAgentLimits(a.id, { creditLimit: cl, commissionPct: cm }).then(() => undefined),
                      `Agent limits saved for ${a.email}.`,
                    )
                  }}
                >
                  Save limits
                </Button>
              </div>
            </div>

            {detail && (
              <>
                <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Settlement ({detail.settlement.period})</h3>
                <div className="stat-grid" style={{ marginBottom: 0 }}>
                  <div className="stat-card"><div className="k">Turnover</div><div className="v">{fmt(detail.settlement.turnover)}</div></div>
                  <div className="stat-card"><div className="k">GGR</div><div className="v">{fmt(detail.settlement.ggr)}</div></div>
                  <div className="stat-card"><div className="k">Rate</div><div className="v">{detail.settlement.rate}%</div></div>
                  <div className="stat-card"><div className="k">Commission</div><div className="v">{fmt(detail.settlement.commission)}</div></div>
                  <div className="stat-card"><div className="k">Carried forward</div><div className="v">{fmt(detail.settlement.balanceCarriedForward)}</div></div>
                  <div className="stat-card"><div className="k">Generated</div><div className="v">{detail.settlement.generated ? 'Yes' : 'Not yet'}</div></div>
                </div>

                <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Players ({detail.players.length})</h3>
                {detail.players.length === 0 ? (
                  <p className="muted small">No players under this agent yet.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Player</th><th>Balance</th><th>Status</th></tr></thead>
                      <tbody>
                        {detail.players.map((p) => (
                          <tr key={p.id}>
                            <td><strong>{p.name}</strong><br /><span className="muted small">{p.email}</span></td>
                            <td>{fmt(p.balance)}</td>
                            <td>{p.blocked ? 'Blocked' : 'Active'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Exposure per event</h3>
                {detail.exposurePerEvent.length === 0 ? (
                  <p className="muted small">No open exposure in this downline.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Event</th><th>Open bets</th><th>Staked</th><th>Exposure</th></tr></thead>
                      <tbody>
                        {detail.exposurePerEvent.map((r) => (
                          <tr key={r.eventId}>
                            <td>{r.label}</td>
                            <td>{r.openBets}</td>
                            <td>{fmt(r.staked)}</td>
                            <td>{fmt(r.exposure)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Recent downline bets ({detail.bets.length})</h3>
                {detail.bets.length === 0 ? (
                  <p className="muted small">No bets yet.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Player</th><th>Selection</th><th>Stake</th><th>Status</th></tr></thead>
                      <tbody>
                        {detail.bets.slice(0, 20).map((b) => (
                          <tr key={b.id}>
                            <td>{betUserEmail(b)}</td>
                            <td>{b.selection}<br /><span className="muted small">{b.market}</span></td>
                            <td>{b.stake}</td>
                            <td>{b.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

/* ---------------- Downline hierarchy tree (master only, GET /admin/tree) ---------------- */

function HierarchyTreeNode({ node, depth }: { node: TreeNode; depth: number }) {
  const label = node.role === 'admin' ? 'Master Admin' : node.role === 'agent' ? 'Agent' : 'Player'
  return (
    <li style={{ marginBottom: 8 }}>
      <div className="card" style={{ margin: 0, marginLeft: depth === 0 ? 0 : undefined, borderLeft: depth === 0 ? '4px solid var(--yellow, #f5c518)' : undefined }}>
        <strong>{node.username || node.email}</strong>{' '}
        <Badge variant={node.role === 'admin' ? 'default' : node.role === 'agent' ? 'secondary' : 'outline'}>{label}</Badge>{' '}
        {node.blocked && <Badge variant="destructive">Blocked</Badge>}
        <br />
        <span className="muted small">
          {node.email} · Balance {fmt(node.balance)}
          {node.role === 'agent' ? ` · ${node.commissionPct}% commission · Credit limit ${fmt(node.creditLimit)}` : ''}
        </span>
      </div>
      {node.children.length > 0 && (
        <ul style={{ listStyle: 'none', margin: '8px 0 0', paddingLeft: 18, borderLeft: '2px solid var(--line, #e5e5e5)' }}>
          {node.children.map((child) => (
            <HierarchyTreeNode key={child.id} node={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  )
}

/* ---------------- Main admin panel ---------------- */

export function Admin() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [section, setSection] = useState<SectionId>('overview')

  const [stats, setStats] = useState<Record<string, unknown> | null>(null)
  const [users, setUsers] = useState<User[]>([])
  // Unified list: legacy bets + exchange offers + matched pairs (GET /admin/bets).
  const [bets, setBets] = useState<UnifiedBetRow[]>([])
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
  // Per-section load state (1 Dec 2026 — NO global spinner anymore):
  // how many fetches are still in flight per section, and which sections
  // failed (error/timeout) with no data yet. The shell renders the moment
  // the user is known; each section fills in — or fails — on its own.
  const [pendingCounts, setPendingCounts] = useState<Partial<Record<SectionId, number>>>({})
  const [failedSections, setFailedSections] = useState<ReadonlySet<SectionId>>(new Set())
  const loadGenRef = useRef(0)
  const failedRef = useRef<Set<SectionId>>(new Set())

  // Master-admin hierarchy state (research §13)
  const [me, setMe] = useState<StaffMe | null>(null)
  const [agentsList, setAgentsList] = useState<AgentStats[]>([])
  const [players, setPlayers] = useState<PlayerRow[]>([])
  const [risk, setRisk] = useState<RiskData | null>(null)
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [settlements, setSettlements] = useState<Settlement[]>([])
  const [mySettlement, setMySettlement] = useState<Settlement | null>(null)
  const [agentReports, setAgentReports] = useState<AgentPnl[]>([])
  const [tree, setTree] = useState<TreeNode[]>([])

  // Puppeteer Monitoring (master only — CBVS Slice 3). LAZY: fetched only
  // when the tab is opened, never in load(), and re-polled every 30s while
  // the tab stays open. 401/403 surface as an honest error, never fake data.
  const [verifyHealth, setVerifyHealth] = useState<VerifyHealth | null>(null)
  const [verifyScraper, setVerifyScraper] = useState<VerifyScraperStatus | null>(null)
  const [verifyLogs, setVerifyLogs] = useState<VerifyLogEntry[]>([])
  const [verifyLogsTotal, setVerifyLogsTotal] = useState(0)
  const [verifyLoading, setVerifyLoading] = useState(false)
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const [verifyBusy, setVerifyBusy] = useState(false)
  const [logResult, setLogResult] = useState<'all' | VerifyLogResult>('all')
  const [logReason, setLogReason] = useState('')
  const [logEventId, setLogEventId] = useState('')
  const [logUserId, setLogUserId] = useState('')
  const [logOffset, setLogOffset] = useState(0)
  const verifyReqRef = useRef(0)
  const logOffsetRef = useRef(0)
  const VERIFY_LOG_LIMIT = 50

  const buildLogParams = useCallback(
    (offset: number): VerifyLogsParams => ({
      limit: VERIFY_LOG_LIMIT,
      offset,
      ...(logResult !== 'all' ? { result: logResult } : {}),
      ...(logReason.trim() ? { reason: logReason.trim() } : {}),
      ...(logEventId.trim() ? { eventId: logEventId.trim() } : {}),
      ...(logUserId.trim() ? { userId: logUserId.trim() } : {}),
    }),
    [logResult, logReason, logEventId, logUserId],
  )

  const loadMonitoring = useCallback(
    async (logParams: VerifyLogsParams) => {
      const req = ++verifyReqRef.current
      setVerifyLoading(true)
      try {
        const [h, s, l] = await Promise.all([
          getVerifyHealth(),
          getVerifyScraper(),
          getVerifyLogs(logParams),
        ])
        if (verifyReqRef.current !== req) return
        setVerifyHealth(h)
        setVerifyScraper(s)
        setVerifyLogs(asArray(l?.logs, 'verifyLogs'))
        setVerifyLogsTotal(l?.total ?? 0)
        setVerifyError(null)
      } catch (e) {
        if (verifyReqRef.current !== req) return
        setVerifyError(e instanceof ApiError ? e.message : 'Could not load monitoring data.')
      } finally {
        if (verifyReqRef.current === req) setVerifyLoading(false)
      }
    },
    [],
  )

  // Poll every 30s while the tab is open; leaving the tab (or unmount)
  // clears the interval. The first fetch happens in the nav click handler
  // below (an event, not this effect) so no setState runs inside an effect.
  // Agents never reach this (section is master-only), so no fetch fires
  // for them.
  useEffect(() => {
    if (section !== 'monitoring' || user?.role !== 'admin') return
    const id = window.setInterval(() => loadMonitoring(buildLogParams(logOffsetRef.current)), 30000)
    return () => window.clearInterval(id)
  }, [section, user?.role, loadMonitoring, buildLogParams])

  const toggleVerifyPaused = async () => {
    if (!verifyHealth || verifyBusy) return
    if (!verifyHealth.paused) {
      if (
        !window.confirm(
          'Suspend bet verification? While paused, new bets will be rejected until you resume verification.',
        )
      ) {
        return
      }
    }
    setVerifyBusy(true)
    setVerifyError(null)
    try {
      const res = verifyHealth.paused ? await resumeVerification() : await suspendVerification()
      setVerifyHealth({ ...verifyHealth, paused: res.verifyPaused })
      await loadMonitoring(buildLogParams(logOffsetRef.current))
    } catch (e) {
      setVerifyError(e instanceof ApiError ? e.message : 'Could not change verification state.')
    } finally {
      setVerifyBusy(false)
    }
  }

  const searchVerifyLogs = async () => {
    setLogOffset(0)
    logOffsetRef.current = 0
    await loadMonitoring(buildLogParams(0))
  }

  const pageVerifyLogs = async (next: boolean) => {
    const nextOffset = next
      ? logOffset + VERIFY_LOG_LIMIT
      : Math.max(0, logOffset - VERIFY_LOG_LIMIT)
    if (nextOffset === logOffset) return
    setLogOffset(nextOffset)
    logOffsetRef.current = nextOffset
    await loadMonitoring(buildLogParams(nextOffset))
  }

  // Match reports (master only — they carry admin profit/loss per match).
  const [matchReports, setMatchReports] = useState<AdminMatchSummary[] | null>(null)
  const [expandedMatchId, setExpandedMatchId] = useState<string | null>(null)
  const [matchReport, setMatchReport] = useState<AdminMatchReport | null>(null)
  const [matchReportLoading, setMatchReportLoading] = useState(false)
  const [matchReportErr, setMatchReportErr] = useState<string | null>(null)
  // Guards the expand fetch: a slow response for match A must never overwrite
  // match B's report if the admin taps another match first.
  const matchReportReqRef = useRef(0)

  // Filters
  const [userSearch, setUserSearch] = useState('')
  const [betTab, setBetTab] = useState<'all' | 'open' | 'settled' | 'voided'>('all')
  const [betKind, setBetKind] = useState<'all' | 'bet' | 'offer' | 'pair'>('all')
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
  const [createRole, setCreateRole] = useState<'user' | 'agent'>('user')
  const [createParentId, setCreateParentId] = useState('')
  const [createCommission, setCreateCommission] = useState('20')
  const [createCreditLimit, setCreateCreditLimit] = useState('50000')

  // Agent detail dialog
  const [detailAgentId, setDetailAgentId] = useState<string | null>(null)
  // Create-agent form (master)
  const [agentEmail, setAgentEmail] = useState('')
  const [agentPassword, setAgentPassword] = useState('')
  const [agentName, setAgentName] = useState('')
  const [agentCommission, setAgentCommission] = useState('20')
  const [agentCreditLimit, setAgentCreditLimit] = useState('50000')
  const [creatingAgent, setCreatingAgent] = useState(false)
  // Create-player form (agent + master)
  const [playerEmail, setPlayerEmail] = useState('')
  const [playerPassword, setPlayerPassword] = useState('')
  const [playerName, setPlayerName] = useState('')
  const [playerBalance, setPlayerBalance] = useState('0')
  const [playerParentId, setPlayerParentId] = useState('')
  const [creatingPlayer, setCreatingPlayer] = useState(false)
  // Settlement view
  const [settlementAgentId, setSettlementAgentId] = useState('')
  // Manual settle / correct dialogs
  const [settleBetId, setSettleBetId] = useState<string | null>(null)
  const [settleBetResult, setSettleBetResult] = useState<'won' | 'lost' | 'void'>('won')
  const [correctBetId, setCorrectBetId] = useState<string | null>(null)
  const [correctBetResult, setCorrectBetResult] = useState<'won' | 'lost' | 'void'>('won')
  const [correctBetReason, setCorrectBetReason] = useState('')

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
  const [fCommissionCeiling, setFCommissionCeiling] = useState('')
  const [fLiabilityCeiling, setFLiabilityCeiling] = useState('')
  const [fSiteMaxWin, setFSiteMaxWin] = useState('')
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
    setFCommissionCeiling(String(settings.commissionCeiling ?? 50))
    setFLiabilityCeiling(String(settings.liabilityCeiling ?? 500000))
    setFSiteMaxWin(String(settings.siteMaxWin ?? 500000))
    setFMaintenance(!!settings.maintenanceMode)
    setFAnnouncement(settings.announcement ?? '')
  }, [settings])

  const markPending = useCallback((key: SectionId) => {
    setPendingCounts((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }))
  }, [])
  const unmarkPending = useCallback((key: SectionId) => {
    setPendingCounts((prev) => {
      const next = { ...prev }
      const n = (next[key] ?? 1) - 1
      if (n <= 0) delete next[key]
      else next[key] = n
      return next
    })
  }, [])
  const markFailed = useCallback((key: SectionId) => {
    failedRef.current.add(key)
    setFailedSections((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
  }, [])
  const clearFailed = useCallback((key: SectionId) => {
    failedRef.current.delete(key)
    setFailedSections((prev) => {
      if (!prev.has(key)) return prev
      const next = new Set(prev)
      next.delete(key)
      return next
    })
  }, [])

  // One endpoint, one task: settles its section the moment ITS response
  // lands, capped at 12s. `gen` guards against a stale run overwriting a
  // newer one (30s refresh overlapping a slow fetch).
  const track = useCallback(
    <T,>(gen: number, key: SectionId, p: Promise<T>, apply: (v: T) => void): Promise<void> => {
      markPending(key)
      return safeTimeout(p)
        .then((v) => {
          if (gen !== loadGenRef.current) return
          if (v === null) {
            markFailed(key)
            return
          }
          // The apply itself can throw (e.g. a shape guard) — that is a
          // failed section too, never an unhandled rejection that leaves
          // the section stuck.
          try {
            apply(v)
            clearFailed(key)
          } catch {
            markFailed(key)
          }
        })
        .finally(() => {
          unmarkPending(key)
        })
    },
    [markPending, unmarkPending, markFailed, clearFailed],
  )

  // One section's endpoints, each tracked independently — a slow endpoint
  // delays only its own section, never the panel and never its siblings.
  const loadSection = useCallback(
    (key: SectionId, gen: number, meP?: Promise<StaffMe | null>): Promise<void> => {
      const isMaster = user?.role === 'admin'
      const jobs: Array<Promise<void>> = []
      const run = <T,>(p: Promise<T>, apply: (v: T) => void) => {
        jobs.push(track(gen, key, p, apply))
      }
      switch (key) {
        case 'overview':
          if (meP) run(meP, setMe)
          run(fetchAdminStats(), (s) => setStats(s as Record<string, unknown>))
          run(fetchAdminOverview(), setOverview)
          run(fetchDashboard(), setDashboard)
          run(fetchLive(), (live) => {
            if (live && typeof live === 'object' && 'home' in live) {
              const ev = live as { home: string; away: string; statusText?: string }
              setLiveNote(`Live now: ${ev.home} vs ${ev.away}${ev.statusText ? ` — ${ev.statusText}` : ''}`)
            } else {
              setLiveNote('No live match right now.')
            }
          })
          break
        case 'agents':
          run(fetchAgents().then((v) => asArray(v, 'agents')), setAgentsList)
          run(fetchAgentReports().then((v) => asArray(v, 'agentReports')), setAgentReports)
          break
        case 'players':
          run(fetchPlayers().then((v) => asArray(v, 'players')), setPlayers)
          break
        case 'users':
          run(fetchAdminUsers().then((v) => asArray(v, 'users')), setUsers)
          break
        case 'bets':
          run(fetchAdminBets().then((v) => asArray(v, 'bets')), setBets)
          run(fetchAdminExposure(), setExposure)
          break
        case 'match-reports':
          run(fetchAdminMatches().then((v) => asArray(v, 'matchReports')), setMatchReports)
          break
        case 'markets':
          run(fetchAdminEvents().then((v) => asArray(v, 'events')), setEvents)
          break
        case 'risk':
          run(fetchRisk(), setRisk)
          break
        case 'payments':
          run(fetchTopupRequests().then((v) => asArray(v, 'topups')), setTopups)
          run(fetchAdminTransactions().then((v) => asArray(v, 'transactions')), setTxs)
          break
        case 'promotions':
          run(fetchPromotions().then((v) => asArray(v, 'promotions')), setPromos)
          break
        case 'reports':
          run(fetchReports(reportDaysRef.current), setReports)
          break
        case 'settlements':
          if (isMaster) {
            run(fetchSettlements().then((v) => asArray(v, 'settlements')), setSettlements)
          } else if (meP) {
            // Agents see only their own settlement — needs the me id.
            run(
              meP.then((me) => (me ? fetchSettlement(me.id) : null)),
              (mine) => {
                if (mine) setMySettlement(mine)
              },
            )
          }
          break
        case 'hierarchy':
          run(fetchAdminTree(), (tr) => setTree(asArray(tr?.tree, 'tree')))
          break
        case 'settings':
          run(fetchAdminSettings(), setSettings)
          break
        case 'audit':
          run(fetchAuditLog(100).then((v) => asArray(v, 'audit')), setAudit)
          break
        case 'monitoring':
          // Lazy tab — fetched on open, never in the eager load.
          break
      }
      return Promise.allSettled(jobs).then(() => undefined)
    },
    [user, track],
  )

  // PER-SECTION LOADING (1 Dec 2026, owner complaint: panel stuck on
  // loading for 30 min) — the old load() still had ONE global gate:
  // Phase A awaited Promise.all([me, stats, users, live]) before
  // setLoaded(true), so one hung core endpoint hid the whole panel, and
  // Phase B's single Promise.all made every section wait for the slowest
  // endpoint in the batch. Now there is NO global gate at all: the shell
  // renders the moment the user is known (see the early returns below),
  // every endpoint runs as its own task with a 12s timeout, and each
  // task settles its section the moment ITS response lands. A hung
  // endpoint fails that section only — the section shows its own loading
  // state, then its own Retry — and the rest of the panel keeps working.
  // The 30s auto-refresh re-runs this and updates sections in place; it
  // never blanks the panel.
  const load = useCallback(async () => {
    if (!user || (user.role !== 'admin' && user.role !== 'agent')) {
      return
    }
    const gen = ++loadGenRef.current
    const keys = (user.role === 'admin' ? MASTER_SECTIONS : AGENT_SECTIONS).map((s) => s.id)
    failedRef.current = new Set()
    // One shared identity fetch: the header (overview) and the agent's own
    // settlement both need the me id; fetching it twice would double the
    // slowest call in the panel.
    const meP = safeTimeout(fetchAdminMe())
    await Promise.allSettled(keys.map((key) => loadSection(key, gen, meP)))
    // Global banner only when the whole backend is unreachable: the core
    // identity + users both failed. Anything less is a per-section error
    // with its own Retry (see SectionStatus).
    if (failedRef.current.has('overview') && failedRef.current.has('users')) {
      setError('Could not load admin data.')
    } else {
      setError(null)
    }
  }, [user, loadSection])

  // Retry just this section, under the current generation so an in-flight
  // full refresh cannot overwrite the retry's result.
  const reloadSection = useCallback(
    (key: SectionId) => {
      const gen = loadGenRef.current
      const meP =
        key === 'overview' || key === 'settlements' ? safeTimeout(fetchAdminMe()) : undefined
      void loadSection(key, gen, meP)
    },
    [loadSection],
  )

  // Per-section status line for a section block: shows while the section
  // is still loading with no data yet, or its Retry after a failure.
  // Once the section has data it renders nothing (a slow refresh never
  // flickers the panel).
  const sectionStatus = (key: SectionId, label: string, hasData: boolean) => (
    <SectionStatus
      label={label}
      pending={(pendingCounts[key] ?? 0) > 0 && !hasData}
      failed={failedSections.has(key) && !hasData}
      onRetry={() => reloadSection(key)}
    />
  )

  // Auth resolves after mount: re-run once the user is known, otherwise an
  // admin landing here straight after login sees an empty panel for 30s.
  useEffect(() => {
    if (user) load()
  }, [user, load])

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
        role: createRole,
        parentId: createRole === 'user' && createParentId ? createParentId : undefined,
        commissionPct: createRole === 'agent' ? Number(createCommission) : undefined,
        creditLimit: createRole === 'agent' ? Number(createCreditLimit) : undefined,
      })
      setActionMsg(`${createRole === 'agent' ? 'Agent' : 'User'} created: ${created.email} (${created.balance} credits).`)
      setEmail('')
      setPassword('')
      setName('')
      setInitialBalance('0')
      setCreateParentId('')
      await load()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not create user.')
    } finally {
      setCreating(false)
    }
  }

  const submitCreateAgent = async (e: FormEvent) => {
    e.preventDefault()
    setActionMsg(null)
    setActionError(null)
    if (agentPassword.length < 6) {
      setActionError('Password must be at least 6 characters.')
      return
    }
    const comm = Number(agentCommission)
    const limit = Number(agentCreditLimit)
    if (!Number.isFinite(comm) || comm < 0 || comm > 90) {
      setActionError('Commission must be 0–90%.')
      return
    }
    if (!Number.isFinite(limit) || limit < 0) {
      setActionError('Credit limit must be 0 or more.')
      return
    }
    setCreatingAgent(true)
    try {
      const { user: created } = await createAgent({
        email: agentEmail.trim(),
        password: agentPassword,
        name: agentName.trim() || undefined,
        commissionPct: comm,
        creditLimit: limit,
      })
      setActionMsg(`Agent created: ${created.email} — ${comm}% commission, ${limit.toLocaleString('en-US')} credit limit.`)
      setAgentEmail('')
      setAgentPassword('')
      setAgentName('')
      setAgentCommission('20')
      setAgentCreditLimit('50000')
      await load()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not create agent.')
    } finally {
      setCreatingAgent(false)
    }
  }

  const submitCreatePlayer = async (e: FormEvent) => {
    e.preventDefault()
    setActionMsg(null)
    setActionError(null)
    if (playerPassword.length < 6) {
      setActionError('Password must be at least 6 characters.')
      return
    }
    const init = Number(playerBalance)
    if (!Number.isFinite(init) || init < 0 || init > 100000) {
      setActionError('Initial credits must be between 0 and 100,000.')
      return
    }
    setCreatingPlayer(true)
    try {
      const { user: created } = await createUser({
        email: playerEmail.trim(),
        password: playerPassword,
        name: playerName.trim() || undefined,
        initialBalance: init,
        role: 'user',
        parentId: isMaster && playerParentId ? playerParentId : undefined,
      })
      setActionMsg(`Player created: ${created.email} (${created.balance} credits).`)
      setPlayerEmail('')
      setPlayerPassword('')
      setPlayerName('')
      setPlayerBalance('0')
      setPlayerParentId('')
      await load()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not create player.')
    } finally {
      setCreatingPlayer(false)
    }
  }

  const submitSettleBet = async (e: FormEvent) => {
    e.preventDefault()
    if (!settleBetId) return
    const id = settleBetId
    setSettleBetId(null)
    await runAction(
      () => manualSettleBet(id, settleBetResult).then(() => undefined),
      `Bet settled manually as ${settleBetResult}.`,
    )
  }

  const submitCorrectBet = async (e: FormEvent) => {
    e.preventDefault()
    if (!correctBetId) return
    const id = correctBetId
    const reason = correctBetReason.trim()
    if (!reason) {
      setActionError('A reason is required to correct a settled bet.')
      return
    }
    setCorrectBetId(null)
    setCorrectBetReason('')
    await runAction(
      () => correctBet(id, { result: correctBetResult, reason }).then(() => undefined),
      `Bet corrected to ${correctBetResult} — a reversing commission entry was posted.`,
    )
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
      'Bet voided and stake refunded (credits).',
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
      setActionError('Bonus amount must be at least 1 credit.')
      return
    }
    setPromoBusy(true)
    setActionMsg(null)
    setActionError(null)
    try {
      await createPromotion({ title: promoTitle.trim(), description: promoDesc.trim() || undefined, bonusAmount: bonus })
      setActionMsg(`Promotion created: ${promoTitle.trim()} (+${bonus} credits).`)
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
    const commissionCeiling = Number(fCommissionCeiling)
    const liabilityCeiling = Number(fLiabilityCeiling)
    const siteMaxWin = Number(fSiteMaxWin)
    if ([commission, minStake, maxStake, siteMax, commissionCeiling, liabilityCeiling, siteMaxWin].some((n) => !Number.isFinite(n) || n < 0)) {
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
      await updateAdminSetting('commissionCeiling', commissionCeiling)
      await updateAdminSetting('liabilityCeiling', liabilityCeiling)
      await updateAdminSetting('siteMaxWin', siteMaxWin)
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
    const rows = [['Date', 'Turnover (credits)', 'GGR (credits)', 'Bets']]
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
        <NoticeBanner />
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

  if (user.role !== 'admin' && user.role !== 'agent') {
    return (
      <div>
        <NoticeBanner />
        <h1 className="section-title" style={{ marginTop: 4 }}>Admin panel</h1>
        <ErrorBox message="Access denied — this page is for the master admin and agents only." />
      </div>
    )
  }

  const isMaster = user.role === 'admin'
  const isAgent = user.role === 'agent'
  const sections = isMaster ? MASTER_SECTIONS : AGENT_SECTIONS
  const shownSettlement: Settlement | null = isAgent
    ? mySettlement
    : settlementAgentId
      ? (settlements.find((s) => s.agentId === settlementAgentId) ?? null)
      : (settlements[0] ?? null)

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

  const filteredBets = sortUnifiedNewest(
    bets.filter((b) => {
      if (betTab === 'open' && !isOpenBet(b)) return false
      if (betTab === 'settled' && !['settled', 'won', 'lost'].includes(b.status.toLowerCase())) return false
      if (betTab === 'voided' && !['voided', 'void', 'cancelled'].includes(b.status.toLowerCase())) return false
      if (betKind !== 'all' && (b.kind ?? 'bet') !== betKind) return false
      const eq = betEmail.trim().toLowerCase()
      if (eq && !unifiedBetActors(b).toLowerCase().includes(eq)) return false
      const evq = betEvent.trim().toLowerCase()
      if (evq && !betEventLabel(b).toLowerCase().includes(evq)) return false
      return true
    }),
  )

  const toggleMatchReport = async (eventId: string) => {
    if (expandedMatchId === eventId) {
      setExpandedMatchId(null)
      setMatchReport(null)
      setMatchReportErr(null)
      return
    }
    const req = ++matchReportReqRef.current
    setExpandedMatchId(eventId)
    setMatchReport(null)
    setMatchReportErr(null)
    setMatchReportLoading(true)
    try {
      const report = await fetchAdminMatchReport(eventId)
      if (matchReportReqRef.current !== req) return
      setMatchReport(report)
    } catch (e) {
      if (matchReportReqRef.current !== req) return
      setMatchReportErr(e instanceof ApiError ? e.message : 'Could not load match report.')
    } finally {
      if (matchReportReqRef.current === req) setMatchReportLoading(false)
    }
  }

  const filteredEvents = events.filter((ev) => {
    if (eventStatus === 'all') return true
    return ev.status.toLowerCase() === eventStatus
  })

  const pendingTopups = topups.filter((r) => r.status.toLowerCase() === 'pending')
  const decidedTopups = topups.filter((r) => r.status.toLowerCase() !== 'pending')
  const shownTopups = topupFilter === 'pending' ? pendingTopups : topupFilter === 'decided' ? decidedTopups : topups

  const voidTarget = voidBetId ? bets.find((b) => b.id === voidBetId) ?? null : null

  // Puppeteer Monitoring — derived alerts, straight from the live backend
  // data only; nothing here is invented.
  const verifyTotalRequests =
    (verifyHealth?.totals.verified ?? 0) + (verifyHealth?.totals.rejected ?? 0)
  const rateUnavailableCount = verifyHealth?.totals.byReason['RATE_UNAVAILABLE'] ?? 0
  const rateMismatchCount = verifyHealth?.totals.byReason['RATE_MISMATCH'] ?? 0
  const staleScraperMatches = verifyScraper?.matches.filter((m) => !m.fresh) ?? []
  const lastRejection = verifyHealth?.recentRejections?.[0]
  const hasVerifyAlerts =
    rateUnavailableCount > 0 ||
    rateMismatchCount > 0 ||
    (verifyScraper?.freshCount ?? 0) === 0 ||
    staleScraperMatches.length > 0

  return (
    <div className="admin-shell">
      <NoticeBanner />
      <h1 className="section-title" style={{ marginTop: 4 }}>Admin panel</h1>
      <p className="muted" style={{ margin: '0 2px 12px' }}>
        Signed in as {user.email} ({isMaster ? 'Master Admin' : `Agent${me ? ` · ${me.commissionPct}% commission · ${me.remainingCredit?.toLocaleString('en-US') ?? '—'} remaining credit` : ''}`}).
      </p>

      {error && <ErrorBox message={error} />}
      {actionError && <ErrorBox message={actionError} />}
      {actionMsg && <div className="card">{actionMsg}</div>}

      {/* NO global loading gate (1 Dec 2026): the layout renders the
          moment the user is known; each section shows its own status
          (SectionStatus) and fills in — or fails — on its own. */}
      <div className="admin-layout">
          <nav className="admin-nav" aria-label="Admin sections">
            {sections.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`admin-nav-btn${section === s.id ? ' active' : ''}${(pendingCounts[s.id] ?? 0) > 0 ? ' pending' : ''}`}
                onClick={() => {
                  // Re-opening Monitoring always starts at the first log page
                  // and fetches immediately (lazy — never in the eager load()).
                  if (s.id === 'monitoring') {
                    setLogOffset(0)
                    logOffsetRef.current = 0
                    loadMonitoring(buildLogParams(0))
                  }
                  setSection(s.id)
                }}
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
                {sectionStatus('overview', 'Overview', overview !== null || stats !== null || dashboard !== null)}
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
                    <div className="k">Turnover (credits)</div>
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
                    <div className="k">GGR</div>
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

                <h2 className="section-title">Today&apos;s book</h2>
                {!dashboard ? (
                  <div className="card muted">Today&apos;s book is loading.</div>
                ) : (
                  <>
                    <div className="stat-grid">
                      <div className="stat-card"><div className="k">Turnover today</div><div className="v">{fmt(dashboard.turnoverToday)}</div></div>
                      <div className="stat-card"><div className="k">Bets placed today</div><div className="v">{fmt(dashboard.betsPlaced)}</div></div>
                      <div className="stat-card"><div className="k">Potential payout (open)</div><div className="v">{fmt(dashboard.potentialPayout)}</div></div>
                      <div className="stat-card"><div className="k">Open liability</div><div className="v">{fmt(dashboard.openLiability)}</div></div>
                      <div className="stat-card"><div className="k">Liability — live</div><div className="v">{fmt(dashboard.liabilityLive)}</div></div>
                      <div className="stat-card"><div className="k">Liability — pre-match</div><div className="v">{fmt(dashboard.liabilityPreMatch)}</div></div>
                      <div className="stat-card"><div className="k">GGR today</div><div className="v">{fmt(dashboard.ggrToday)}</div></div>
                      <div className="stat-card"><div className="k">Unsettled but finished</div><div className="v">{fmt(dashboard.unsettledFinished)}</div></div>
                    </div>
                    <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>7-day trend</h3>
                    <div className="table-wrap card">
                      <table className="data-table">
                        <thead><tr><th>Date</th><th>Turnover</th><th>GGR</th><th>Bets</th></tr></thead>
                        <tbody>
                          {dashboard.trend.map((d) => (
                            <tr key={d.date}><td>{d.date}</td><td>{fmt(d.turnover)}</td><td>{fmt(d.ggr)}</td><td>{d.bets}</td></tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', marginTop: 12 }}>
                      <div>
                        <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Top markets (7 days)</h3>
                        {dashboard.topMarkets.length === 0 ? (
                          <div className="card muted">No market turnover yet.</div>
                        ) : (
                          <div className="table-wrap card">
                            <table className="data-table">
                              <thead><tr><th>Market</th><th>Bets</th><th>Turnover</th></tr></thead>
                              <tbody>
                                {dashboard.topMarkets.map((m) => (
                                  <tr key={m.market}><td>{m.market}</td><td>{m.bets}</td><td>{fmt(m.turnover)}</td></tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                      <div>
                        <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Top players today</h3>
                        {dashboard.topPlayers.length === 0 ? (
                          <div className="card muted">No bets placed today yet.</div>
                        ) : (
                          <div className="table-wrap card">
                            <table className="data-table">
                              <thead><tr><th>Player</th><th>Bets</th><th>Turnover</th></tr></thead>
                              <tbody>
                                {dashboard.topPlayers.map((p) => (
                                  <tr key={p.email}><td>{p.email}</td><td>{p.bets}</td><td>{fmt(p.turnover)}</td></tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                    <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Agent leaderboard</h3>
                    {dashboard.leaderboard.length === 0 ? (
                      <div className="card muted">No agents yet.</div>
                    ) : (
                      <div className="table-wrap card">
                        <table className="data-table">
                          <thead><tr><th>Agent</th><th>Players</th><th>Turnover</th><th>GGR</th><th>Commission</th></tr></thead>
                          <tbody>
                            {dashboard.leaderboard.map((a) => (
                              <tr key={a.agentId}>
                                <td>{a.agentEmail}</td>
                                <td>{a.playersCount}</td>
                                <td>{fmt(a.turnover)}</td>
                                <td>{fmt(a.ggr)}</td>
                                <td>{fmt(a.commissionEarned)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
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

            {/* ---------------- Agents (master only) ---------------- */}
            {section === 'agents' && isMaster && (
              <div>
                {sectionStatus('agents', 'Agents', agentsList.length > 0)}
                <h2 className="section-title" style={{ marginTop: 0 }}>Create agent</h2>
                <form className="card" onSubmit={submitCreateAgent}>
                  <div className="field">
                    <Label htmlFor="ag-email">Email</Label>
                    <Input id="ag-email" type="email" value={agentEmail} onChange={(e) => setAgentEmail(e.target.value)} required placeholder="agent@example.com" />
                  </div>
                  <div className="field">
                    <Label htmlFor="ag-password">Password (min 6 characters)</Label>
                    <Input id="ag-password" type="password" value={agentPassword} onChange={(e) => setAgentPassword(e.target.value)} required minLength={6} placeholder="At least 6 characters" />
                  </div>
                  <div className="field">
                    <Label htmlFor="ag-name">Name (optional)</Label>
                    <Input id="ag-name" type="text" value={agentName} onChange={(e) => setAgentName(e.target.value)} placeholder="Full name" />
                  </div>
                  <div className="field">
                    <Label htmlFor="ag-commission">Commission % (max {settings?.commissionCeiling ?? 50}%)</Label>
                    <Input id="ag-commission" type="number" min={0} max={90} step={0.5} value={agentCommission} onChange={(e) => setAgentCommission(e.target.value)} />
                  </div>
                  <div className="field">
                    <Label htmlFor="ag-credit">Credit limit (credits)</Label>
                    <Input id="ag-credit" type="number" min={0} value={agentCreditLimit} onChange={(e) => setAgentCreditLimit(e.target.value)} />
                  </div>
                  <Button type="submit" disabled={creatingAgent}>
                    {creatingAgent ? 'Creating…' : 'Create agent'}
                  </Button>
                  <p className="muted small" style={{ margin: '8px 0 0' }}>
                    The agent&apos;s commission can never exceed the ceiling, and its credit can never exceed what the master allows. Both are enforced by the backend.
                  </p>
                </form>

                <h2 className="section-title">Agents ({agentsList.length})</h2>
                {agentsList.length === 0 ? (
                  <div className="card muted">No agents yet — create one above.</div>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Agent</th>
                          <th>Players</th>
                          <th>Credit (used / limit)</th>
                          <th>Balance</th>
                          <th>Turnover</th>
                          <th>Open exposure</th>
                          <th>GGR</th>
                          <th>Commission</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {agentsList.map((a) => (
                          <tr key={a.id} className="admin-row-click" onClick={() => setDetailAgentId(a.id)}>
                            <td>
                              <strong>{a.name}</strong>
                              <br />
                              <span className="muted small">{a.email}</span>
                            </td>
                            <td>{a.playersCount}</td>
                            <td>{fmt(a.creditUsed)} / {fmt(a.creditLimit)}</td>
                            <td>{fmt(a.balance)}</td>
                            <td>{fmt(a.turnover)}</td>
                            <td>{fmt(a.openExposure)}</td>
                            <td>{fmt(a.ggr)}</td>
                            <td>{a.commissionPct}% · {fmt(a.commissionEarned)}</td>
                            <td>{a.blocked ? <Badge variant="destructive">Blocked</Badge> : <Badge variant="outline">Active</Badge>}</td>
                            <td onClick={(e) => e.stopPropagation()}>
                              <Button size="sm" variant="outline" type="button" onClick={() => setDetailAgentId(a.id)}>
                                Details
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="muted small">Tap a row for the agent&apos;s players, bets, exposure per event, settlement, credit and limits. Blocking an agent freezes its whole downline instantly.</p>
              </div>
            )}

            {/* ---------------- Players (scoped to the viewer's downline) ---------------- */}
            {section === 'players' && (
              <div>
                {sectionStatus('players', 'Players', players.length > 0)}
                <h2 className="section-title" style={{ marginTop: 0 }}>Create player</h2>
                <form className="card" onSubmit={submitCreatePlayer}>
                  <div className="field">
                    <Label htmlFor="pl-email">Email</Label>
                    <Input id="pl-email" type="email" value={playerEmail} onChange={(e) => setPlayerEmail(e.target.value)} required placeholder="player@example.com" />
                  </div>
                  <div className="field">
                    <Label htmlFor="pl-password">Password (min 6 characters)</Label>
                    <Input id="pl-password" type="password" value={playerPassword} onChange={(e) => setPlayerPassword(e.target.value)} required minLength={6} placeholder="At least 6 characters" />
                  </div>
                  <div className="field">
                    <Label htmlFor="pl-name">Name (optional)</Label>
                    <Input id="pl-name" type="text" value={playerName} onChange={(e) => setPlayerName(e.target.value)} placeholder="Full name" />
                  </div>
                  <div className="field">
                    <Label htmlFor="pl-balance">Initial credits (0 – 100,000)</Label>
                    <Input id="pl-balance" type="number" min={0} max={100000} value={playerBalance} onChange={(e) => setPlayerBalance(e.target.value)} />
                  </div>
                  {isMaster && (
                    <div className="field">
                      <Label htmlFor="pl-agent">Owning agent</Label>
                      <select id="pl-agent" value={playerParentId} onChange={(e) => setPlayerParentId(e.target.value)}>
                        <option value="">Master admin (no agent)</option>
                        {agentsList.map((a) => (
                          <option key={a.id} value={a.id}>{a.email}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {isAgent && (
                    <p className="muted small">The player will be created under you ({user.email}). Initial credits come out of your remaining credit.</p>
                  )}
                  <Button type="submit" disabled={creatingPlayer}>
                    {creatingPlayer ? 'Creating…' : 'Create player'}
                  </Button>
                </form>

                <h2 className="section-title">Players ({players.length})</h2>
                {players.length === 0 ? (
                  <div className="card muted">No players in your downline yet.</div>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Player</th>
                          <th>Agent</th>
                          <th>Balance</th>
                          <th>Open exposure</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {players.map((p) => (
                          <tr key={p.id} className="admin-row-click" onClick={() => setDetailUser(p)}>
                            <td>
                              <strong>{p.name}</strong>
                              <br />
                              <span className="muted small">{p.email}</span>
                            </td>
                            <td>{p.agentEmail ?? '—'}</td>
                            <td>{fmt(p.balance)}</td>
                            <td>{fmt(p.openExposure)} ({p.openBets} bets)</td>
                            <td>{p.blocked ? <Badge variant="destructive">Blocked</Badge> : <Badge variant="outline">Active</Badge>}</td>
                            <td onClick={(e) => e.stopPropagation()}>
                              <FundsControl userId={p.id} email={p.email} onAction={runAction} />
                              <div className="admin-row-actions" style={{ marginTop: 6 }}>
                                <Button size="sm" variant="outline" type="button" onClick={() => setDetailUser(p)}>
                                  Details
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="muted small">Tap a row for balance, exposure, limits (max stake / max win), bet history and transactions.</p>
              </div>
            )}

            {/* ---------------- Users ---------------- */}
            {section === 'users' && (
              <div>
                {sectionStatus('users', 'Users', users.length > 0)}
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
                  {isMaster && (
                    <>
                      <div className="field">
                        <Label htmlFor="cu-role">Role</Label>
                        <select id="cu-role" value={createRole} onChange={(e) => setCreateRole(e.target.value as 'user' | 'agent')}>
                          <option value="user">Player</option>
                          <option value="agent">Agent</option>
                        </select>
                      </div>
                      {createRole === 'user' && (
                        <div className="field">
                          <Label htmlFor="cu-parent">Owning agent (optional)</Label>
                          <select id="cu-parent" value={createParentId} onChange={(e) => setCreateParentId(e.target.value)}>
                            <option value="">Master admin (no agent)</option>
                            {agentsList.map((a) => (
                              <option key={a.id} value={a.id}>{a.email}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      {createRole === 'agent' && (
                        <>
                          <div className="field">
                            <Label htmlFor="cu-commission">Commission % (max {settings?.commissionCeiling ?? 50}%)</Label>
                            <Input id="cu-commission" type="number" min={0} max={90} step={0.5} value={createCommission} onChange={(e) => setCreateCommission(e.target.value)} />
                          </div>
                          <div className="field">
                            <Label htmlFor="cu-credit">Credit limit (credits)</Label>
                            <Input id="cu-credit" type="number" min={0} value={createCreditLimit} onChange={(e) => setCreateCreditLimit(e.target.value)} />
                          </div>
                        </>
                      )}
                    </>
                  )}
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
                          <AdminUserRow key={u.id} u={u} agents={agentsList} masterAdminId={me?.id ?? null} onAction={runAction} onDetails={setDetailUser} />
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
                {sectionStatus('bets', 'Bets', bets.length > 0)}
                <h2 className="section-title" style={{ marginTop: 0 }}>Bets ({filteredBets.length} of {bets.length})</h2>
                <p className="muted small" style={{ margin: '0 0 8px' }}>
                  Unified list — legacy bets, exchange offers and matched pairs. Fancy rows show market
                  &lsquo;Fancy&rsquo; and the fancy row name.
                </p>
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
                  <div className="field" style={{ marginBottom: 0 }}>
                    <Label htmlFor="bet-kind">Type</Label>
                    <select id="bet-kind" value={betKind} onChange={(e) => setBetKind(e.target.value as typeof betKind)}>
                      <option value="all">All types</option>
                      <option value="bet">Bets</option>
                      <option value="offer">Offers</option>
                      <option value="pair">Matched pairs</option>
                    </select>
                  </div>
                </div>
                {filteredBets.length === 0 ? (
                  <div className="card muted" style={{ marginTop: 10 }}>No bets match these filters.</div>
                ) : (
                  <div className="table-wrap card" style={{ marginTop: 10 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Type</th>
                          <th>Event / Market</th>
                          <th>Selection</th>
                          <th>Rate</th>
                          <th>Stake</th>
                          <th>Status</th>
                          <th>Time &amp; date</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredBets.slice(0, 100).map((b) => {
                          // Void / settle / correct act on a legacy bet id only —
                          // offers and matched pairs have no such endpoint.
                          const isLegacyBet = (b.kind ?? 'bet') === 'bet'
                          return (
                            <tr key={`${b.kind}-${b.id}`}>
                              <td>
                                <Badge variant={b.kind === 'offer' ? 'secondary' : b.kind === 'pair' ? 'outline' : 'default'}>
                                  {kindLabel(b.kind)}
                                </Badge>
                                {b.side && (
                                  <>
                                    <br />
                                    <span className="muted small">{b.side}</span>
                                  </>
                                )}
                              </td>
                              <td>
                                {betEventLabel(b) && (
                                  <>
                                    <strong>{betEventLabel(b)}</strong>
                                    <br />
                                  </>
                                )}
                                <span className="muted small">{b.market}</span>
                                {unifiedBetActors(b) && (
                                  <>
                                    <br />
                                    <span className="muted small">{unifiedBetActors(b)}</span>
                                  </>
                                )}
                              </td>
                              <td>{b.selection}</td>
                              <td>{b.odds}</td>
                              <td>
                                {fmt(b.stake)}
                                {b.kind === 'offer' && b.matchedStake !== undefined && b.matchedStake !== null && (
                                  <>
                                    <br />
                                    <span className="muted small">matched {fmt(b.matchedStake)}</span>
                                  </>
                                )}
                                {b.kind === 'pair' && b.liability !== undefined && b.liability !== null && (
                                  <>
                                    <br />
                                    <span className="muted small">liability {fmt(b.liability)}</span>
                                  </>
                                )}
                                {b.potential_return !== undefined && b.potential_return !== null && (
                                  <>
                                    <br />
                                    <span className="muted small">return {fmt(b.potential_return)}</span>
                                  </>
                                )}
                              </td>
                              <td>
                                {b.status}
                                {b.winner ? (
                                  <>
                                    <br />
                                    <span className="muted small">winner: {b.winner}</span>
                                  </>
                                ) : null}
                                {b.realised !== undefined && b.realised !== null && b.status.toLowerCase() !== 'open' && (
                                  <>
                                    <br />
                                    <span className={b.realised >= 0 ? 'pl-profit' : 'pl-loss'}>
                                      {b.realised >= 0 ? '+' : ''}
                                      {fmt(b.realised)}
                                    </span>
                                  </>
                                )}
                              </td>
                              <td>{fmtDate(unifiedCreatedAt(b))}</td>
                              <td>
                                {!isLegacyBet ? (
                                  <span className="muted small">—</span>
                                ) : isOpenBet(b) ? (
                                  <>
                                    <Button size="sm" variant="outline" type="button" onClick={() => { setVoidBetId(b.id); setVoidReason('') }}>
                                      Void
                                    </Button>{' '}
                                    {isMaster && (
                                      <Button size="sm" type="button" onClick={() => { setSettleBetId(b.id); setSettleBetResult('won') }}>
                                        Settle
                                      </Button>
                                    )}
                                  </>
                                ) : (
                                  isMaster && (b.status === 'won' || b.status === 'lost') && (
                                    <Button size="sm" variant="outline" type="button" onClick={() => { setCorrectBetId(b.id); setCorrectBetResult(b.status === 'won' ? 'lost' : 'won'); setCorrectBetReason('') }}>
                                      Correct
                                    </Button>
                                  )
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ---------------- Match Reports (master only) ---------------- */}
            {section === 'match-reports' && isMaster && (
              <div>
                {sectionStatus('match-reports', 'Match Reports', matchReports !== null && matchReports.length > 0)}
                <h2 className="section-title" style={{ marginTop: 0 }}>
                  Match Reports ({matchReports?.length ?? 0})
                </h2>
                <p className="muted small" style={{ margin: '0 0 8px' }}>
                  Admin profit / loss per match, who bet, who won and who lost. Tap a match to expand
                  it.
                </p>
                {!matchReports ? (
                  <div className="admin-note">
                    Match reports endpoint not available yet — it will fill in once the backend deploy lands.
                  </div>
                ) : matchReports.length === 0 ? (
                  <div className="card muted">No matches with bets yet.</div>
                ) : (
                  <>
                    <div className="stat-grid">
                      <div className="stat-card">
                        <div className="k">Admin profit (all matches)</div>
                        <div className="v">{fmt(matchReports.reduce((s, m) => s + (m.adminProfit ?? 0), 0))}</div>
                      </div>
                      <div className="stat-card">
                        <div className="k">Admin loss (all matches)</div>
                        <div className="v">{fmt(matchReports.reduce((s, m) => s + (m.adminLoss ?? 0), 0))}</div>
                      </div>
                      <div className="stat-card">
                        <div className="k">Admin net (all matches)</div>
                        <div className="v">
                          <NetCell net={matchReports.reduce((s, m) => s + (m.adminNet ?? 0), 0)} />
                        </div>
                      </div>
                      <div className="stat-card">
                        <div className="k">Total bets</div>
                        <div className="v">{fmt(matchReports.reduce((s, m) => s + (m.betsCount ?? 0), 0))}</div>
                      </div>
                    </div>
                    <div className="table-wrap card">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Match</th>
                            <th>Admin profit</th>
                            <th>Admin loss</th>
                            <th>Net</th>
                            <th>Bettors</th>
                            <th>Winners</th>
                            <th>Losers</th>
                            <th>Bets</th>
                            <th>Latest bet</th>
                            <th></th>
                          </tr>
                        </thead>
                        <tbody>
                          {matchReports.map((m) => {
                            const expanded = expandedMatchId === m.eventId
                            return (
                              <Fragment key={m.eventId}>
                                <tr className="admin-row-click" onClick={() => void toggleMatchReport(m.eventId)}>
                                  <td>
                                    <strong>{m.label}</strong>
                                    <br />
                                    <span className="muted small">{m.league} · {m.status}</span>
                                  </td>
                                  <td>{fmt(m.adminProfit)}</td>
                                  <td>{fmt(m.adminLoss)}</td>
                                  <td><NetCell net={m.adminNet} /></td>
                                  <td>{m.bettorCount}</td>
                                  <td>{m.winnersCount}</td>
                                  <td>{m.losersCount}</td>
                                  <td>{m.betsCount}</td>
                                  <td>{fmtDate(m.latestBetAt)}</td>
                                  <td>
                                    <Button size="sm" variant="outline" type="button" onClick={(e) => { e.stopPropagation(); void toggleMatchReport(m.eventId) }}>
                                      {expanded ? 'Hide' : 'View'}
                                    </Button>
                                  </td>
                                </tr>
                                {expanded && (
                                  <tr key={`${m.eventId}-detail`}>
                                    <td colSpan={10}>
                                      {matchReportLoading && <Loading />}
                                      {matchReportErr && <ErrorBox message={matchReportErr} />}
                                      {!matchReportLoading && !matchReportErr && matchReport && (
                                        <div style={{ padding: '4px 0 8px' }}>
                                          <div className="stat-grid">
                                            <div className="stat-card"><div className="k">Admin profit</div><div className="v">{fmt(matchReport.adminProfit)}</div></div>
                                            <div className="stat-card"><div className="k">Admin loss</div><div className="v">{fmt(matchReport.adminLoss)}</div></div>
                                            <div className="stat-card"><div className="k">Admin net</div><div className="v"><NetCell net={matchReport.adminNet} /></div></div>
                                            <div className="stat-card"><div className="k">Total staked</div><div className="v">{fmt(matchReport.totalStaked)}</div></div>
                                            <div className="stat-card"><div className="k">Total matched</div><div className="v">{fmt(matchReport.totalMatched)}</div></div>
                                            <div className="stat-card"><div className="k">Bettors</div><div className="v">{fmt(matchReport.bettorCount)}</div></div>
                                          </div>

                                          <h3 style={{ margin: '12px 0 8px', fontSize: 15 }}>
                                            Bettors ({matchReport.users.length})
                                          </h3>
                                          {matchReport.users.length === 0 ? (
                                            <p className="muted small">No bettors on this match.</p>
                                          ) : (
                                            <div className="table-wrap">
                                              <table className="data-table">
                                                <thead>
                                                  <tr>
                                                    <th>User</th>
                                                    <th>Staked</th>
                                                    <th>Won</th>
                                                    <th>Net</th>
                                                    <th>Open stake</th>
                                                    <th>Bets</th>
                                                  </tr>
                                                </thead>
                                                <tbody>
                                                  {matchReport.users.map((u) => (
                                                    <tr key={u.userId}>
                                                      <td>
                                                        {u.email}
                                                        {u.isBot && (
                                                          <>
                                                            <br />
                                                            <span className="muted small">Bot</span>
                                                          </>
                                                        )}
                                                      </td>
                                                      <td>{fmt(u.staked)}</td>
                                                      <td>{fmt(u.wonAmount)}</td>
                                                      <td><NetCell net={u.net} /></td>
                                                      <td>{fmt(u.openStake)}</td>
                                                      <td>{u.bets}</td>
                                                    </tr>
                                                  ))}
                                                </tbody>
                                              </table>
                                            </div>
                                          )}

                                          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', marginTop: 12 }}>
                                            <div>
                                              <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>
                                                Winners ({matchReport.winners.length})
                                              </h3>
                                              {matchReport.winners.length === 0 ? (
                                                <p className="muted small">No winners yet.</p>
                                              ) : (
                                                <div className="table-wrap">
                                                  <table className="data-table">
                                                    <thead><tr><th>User</th><th>Net</th></tr></thead>
                                                    <tbody>
                                                      {matchReport.winners.map((u) => (
                                                        <tr key={u.userId}>
                                                          <td>{u.email}{u.isBot ? ' · Bot' : ''}</td>
                                                          <td><NetCell net={u.net} /></td>
                                                        </tr>
                                                      ))}
                                                    </tbody>
                                                  </table>
                                                </div>
                                              )}
                                            </div>
                                            <div>
                                              <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>
                                                Losers ({matchReport.losers.length})
                                              </h3>
                                              {matchReport.losers.length === 0 ? (
                                                <p className="muted small">No losers yet.</p>
                                              ) : (
                                                <div className="table-wrap">
                                                  <table className="data-table">
                                                    <thead><tr><th>User</th><th>Net</th></tr></thead>
                                                    <tbody>
                                                      {matchReport.losers.map((u) => (
                                                        <tr key={u.userId}>
                                                          <td>{u.email}{u.isBot ? ' · Bot' : ''}</td>
                                                          <td><NetCell net={u.net} /></td>
                                                        </tr>
                                                      ))}
                                                    </tbody>
                                                  </table>
                                                </div>
                                              )}
                                            </div>
                                          </div>

                                          <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>
                                            Bets ({matchReport.bets.length})
                                          </h3>
                                          <UnifiedBetsTable rows={matchReport.bets} limit={200} showUser showEvent={false} />
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ---------------- Markets & Events ---------------- */}
            {section === 'markets' && (
              <div>
                {sectionStatus('markets', 'Markets & Events', events.length > 0)}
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
                {sectionStatus('risk', 'Risk & Exposure', risk !== null)}
                <h2 className="section-title" style={{ marginTop: 0 }}>Risk &amp; Exposure</h2>
                <div className="stat-grid">
                  <div className="stat-card">
                    <div className="k">Total exposure (credits)</div>
                    <div className="v">{fmt(exposure?.totalExposure ?? overview?.openExposure)}</div>
                  </div>
                  <div className="stat-card">
                    <div className="k">Site-wide max stake (credits)</div>
                    <div className="v">{fmt(settings?.siteMaxStake)}</div>
                  </div>
                </div>
                {!exposure && (
                  <div className="admin-note">Exposure endpoint not available yet — it will fill in once the backend deploy lands.</div>
                )}
                {settings && (
                  <p className="muted small">
                    Per-bet limits: min {fmt(settings.minStake)} · max {fmt(settings.maxStake)} credits.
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

                {risk && (
                  <>
                    <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Liability ceiling</h3>
                    <div className="card">
                      Ceiling: {fmt(risk.liabilityCeiling)} credits · Total open exposure: {fmt(risk.totalExposure)}
                      {risk.liabilityBreached && <p style={{ color: '#f87171', fontWeight: 700, margin: '6px 0 0' }}>Liability ceiling breached — suspend markets or cut limits.</p>}
                      {!risk.liabilityBreached && risk.liabilityWarning && <p style={{ color: '#fbbf24', fontWeight: 700, margin: '6px 0 0' }}>Warning: open exposure is at 80% or more of the ceiling.</p>}
                      {!risk.liabilityWarning && <p className="muted small" style={{ margin: '6px 0 0' }}>Exposure is within the ceiling.</p>}
                    </div>
                    <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Top selections — what they are all backing</h3>
                    {risk.topSelections.length === 0 ? (
                      <div className="card muted">No open selections right now.</div>
                    ) : (
                      <div className="table-wrap card">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Event / Market</th>
                              <th>Selection</th>
                              <th>Bets</th>
                              <th>Stake</th>
                              <th>Potential payout</th>
                              <th>Net exposure</th>
                            </tr>
                          </thead>
                          <tbody>
                            {risk.topSelections.map((s, i) => (
                              <tr key={`${s.eventId}-${s.market}-${s.selection}-${i}`}>
                                <td>
                                  <strong>{s.eventLabel}</strong>
                                  <br />
                                  <span className="muted small">{s.market}</span>
                                </td>
                                <td>{s.selection}</td>
                                <td>{s.bets}</td>
                                <td>{fmt(s.stake)}</td>
                                <td>{fmt(s.potentialPayout)}</td>
                                <td>{fmt(s.netExposure)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Exposure per agent</h3>
                    {risk.perAgent.length === 0 ? (
                      <div className="card muted">No agents yet.</div>
                    ) : (
                      <div className="table-wrap card">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Agent</th>
                              <th>Open bets</th>
                              <th>Open stake</th>
                              <th>Exposure</th>
                            </tr>
                          </thead>
                          <tbody>
                            {risk.perAgent.map((a) => (
                              <tr key={a.agentId}>
                                <td>{a.agentEmail}</td>
                                <td>{a.openBets}</td>
                                <td>{fmt(a.openStake)}</td>
                                <td>{fmt(a.exposure)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Unsettled but finished ({risk.unsettledFinished.length})</h3>
                    {risk.unsettledFinished.length === 0 ? (
                      <div className="card muted">Nothing left unpaid — every finished event is settled.</div>
                    ) : (
                      <div className="table-wrap card">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Event</th>
                              <th>Open bets</th>
                              <th>Open stake</th>
                            </tr>
                          </thead>
                          <tbody>
                            {risk.unsettledFinished.map((q) => (
                              <tr key={q.eventId}>
                                <td>{q.label}</td>
                                <td>{q.openBets}</td>
                                <td>{fmt(q.openStake)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ---------------- Puppeteer Monitoring (master only) ---------------- */}
            {section === 'monitoring' && isMaster && (
              <div>
                {sectionStatus('monitoring', 'Puppeteer Monitoring', verifyHealth !== null)}
                <h2 className="section-title" style={{ marginTop: 0 }}>Puppeteer Monitoring</h2>
                {verifyError && <ErrorBox message={verifyError} />}
                {verifyLoading && !verifyHealth && <Loading />}
                {!verifyLoading && !verifyHealth && !verifyError && (
                  <div className="admin-note">Monitoring data not loaded yet.</div>
                )}
                {verifyHealth && (
                  <>
                    <div
                      className="admin-note"
                      style={
                        verifyHealth.paused
                          ? { borderColor: '#f87171', background: '#3b1520', color: '#fecaca' }
                          : undefined
                      }
                    >
                      {verifyHealth.paused ? (
                        <>
                          <strong>Verification is PAUSED</strong> — new bets are being rejected
                          until verification is resumed.
                        </>
                      ) : (
                        <>
                          Verification is <strong>running</strong> — bets are checked against
                          the live scraper feed.
                        </>
                      )}
                    </div>
                    <div className="admin-row-actions" style={{ marginBottom: 12 }}>
                      <Button type="button" onClick={toggleVerifyPaused} disabled={verifyBusy}>
                        {verifyBusy
                          ? 'Working…'
                          : verifyHealth.paused
                            ? 'Resume verification'
                            : 'Suspend verification'}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => loadMonitoring(buildLogParams(logOffsetRef.current))}
                        disabled={verifyLoading}
                      >
                        Refresh now
                      </Button>
                      <span className="muted small">Auto-refreshes every 30s while this tab is open.</span>
                    </div>
                    <div className="stat-grid">
                      <div className="stat-card">
                        <div className="k">Verified</div>
                        <div className="v">{fmt(verifyHealth.totals.verified)}</div>
                      </div>
                      <div className="stat-card">
                        <div className="k">Rejected</div>
                        <div className="v">{fmt(verifyHealth.totals.rejected)}</div>
                      </div>
                      <div className="stat-card">
                        <div className="k">Total requests</div>
                        <div className="v">{fmt(verifyTotalRequests)}</div>
                      </div>
                      <div className="stat-card">
                        <div className="k">Latency p50 / p95</div>
                        <div className="v">
                          {verifyHealth.latencyMs.p50 === null ? '—' : `${verifyHealth.latencyMs.p50} ms`}
                          {' / '}
                          {verifyHealth.latencyMs.p95 === null ? '—' : `${verifyHealth.latencyMs.p95} ms`}
                        </div>
                        <div className="muted small">{fmt(verifyHealth.latencyMs.samples)} samples</div>
                      </div>
                      <div className="stat-card">
                        <div className="k">Last successful verification</div>
                        <div className="v" style={{ fontSize: 15 }}>{fmtDate(verifyHealth.lastVerificationAt)}</div>
                      </div>
                      <div className="stat-card">
                        <div className="k">Last rejection</div>
                        <div className="v" style={{ fontSize: 15 }}>{fmtDate(verifyHealth.lastRejectionAt)}</div>
                        <div className="muted small">
                          {lastRejection?.reason_code ?? 'No rejection recorded'}
                        </div>
                      </div>
                    </div>
                    {Object.keys(verifyHealth.totals.byReason).length > 0 && (
                      <>
                        <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Rejections by reason</h3>
                        <div className="table-wrap card">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>Reason code</th>
                                <th>Count</th>
                              </tr>
                            </thead>
                            <tbody>
                              {Object.entries(verifyHealth.totals.byReason).map(([code, count]) => (
                                <tr key={code}>
                                  <td>{code}</td>
                                  <td>{fmt(count)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </>
                )}

                <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Scraper feed</h3>
                {!verifyScraper ? (
                  <div className="admin-note">Scraper status not loaded yet.</div>
                ) : (
                  <>
                    <div className="admin-note">
                      Scraper key configured: {verifyScraper.scraperKeyConfigured ? 'Yes' : 'No'}
                      {' · '}Real mode: {verifyScraper.realMode ? 'Yes' : 'No'}
                      {' · '}Matches: {verifyScraper.total} ({verifyScraper.freshCount} fresh)
                      {' · '}Phantom rows dropped: {fmt(verifyScraper.phantomRowsDroppedTotal)}
                    </div>
                    {verifyScraper.matches.length === 0 ? (
                      <div className="card muted">No scraper snapshots yet — the scraper has not pushed any match.</div>
                    ) : (
                      <div className="table-wrap card">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Match</th>
                              <th>Fresh</th>
                              <th>Age</th>
                              <th>Last push</th>
                              <th>Parser</th>
                              <th>Seq</th>
                              <th>Seq gap</th>
                              <th>F / B / P</th>
                            </tr>
                          </thead>
                          <tbody>
                            {verifyScraper.matches.map((m) => (
                              <tr key={m.matchKey}>
                                <td>
                                  <strong>{m.home} vs {m.away}</strong>
                                  <br />
                                  <span className="muted small">{m.matchKey}</span>
                                </td>
                                <td>{m.fresh ? 'Fresh' : 'Stale'}</td>
                                <td>{m.ageSec}s</td>
                                <td>{fmtDate(m.receivedAt)}</td>
                                <td>{m.parserVersion}</td>
                                <td>{m.seq}</td>
                                <td>
                                  {m.seqGap}
                                  {m.seqGapNote ? ` — ${m.seqGapNote}` : ''}
                                </td>
                                <td>
                                  {m.marketFlags
                                    ? `${m.marketFlags.fancy ? 'F' : '–'}${m.marketFlags.bookmaker ? 'B' : '–'}${m.marketFlags.premium ? 'P' : '–'}${m.fbpQualified ? ' · Qualified' : ' · Not qualified'}`
                                    : 'Not observed'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}

                {verifyHealth && verifyScraper && (
                  <>
                    <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Alerts</h3>
                    {!hasVerifyAlerts ? (
                      <div className="card muted">No alerts — the verification feed is fresh and no rejections are recorded.</div>
                    ) : (
                      <>
                        {rateUnavailableCount > 0 && (
                          <div className="admin-note">
                            Market unavailable: {rateUnavailableCount} verification(s) rejected
                            with RATE_UNAVAILABLE — the scraper had no live rate for the market.
                          </div>
                        )}
                        {rateMismatchCount > 0 && (
                          <div className="admin-note">
                            Rate mismatch: {rateMismatchCount} verification(s) rejected with
                            RATE_MISMATCH — the offered rate did not match the live rate.
                          </div>
                        )}
                        {verifyScraper.freshCount === 0 && (
                          <div className="admin-note">
                            Feed stale: no fresh snapshots — scraper feed paused or scraper not running.
                          </div>
                        )}
                        {staleScraperMatches.map((m) => (
                          <div key={m.matchKey} className="admin-note">
                            Feed stale: {m.home} vs {m.away} — last snapshot {m.ageSec}s ago.
                          </div>
                        ))}
                      </>
                    )}
                  </>
                )}

                <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Verification logs</h3>
                <div className="admin-row-actions" style={{ marginBottom: 8 }}>
                  <select
                    value={logResult}
                    onChange={(e) => setLogResult(e.target.value as 'all' | VerifyLogResult)}
                    aria-label="Filter logs by result"
                    style={{
                      background: 'var(--navy-800)',
                      border: '1px solid var(--line)',
                      color: 'var(--text)',
                      borderRadius: 6,
                      padding: '12px 8px',
                      minHeight: 44,
                    }}
                  >
                    <option value="all">All results</option>
                    <option value="VERIFIED">VERIFIED</option>
                    <option value="REJECTED">REJECTED</option>
                    <option value="PENDING">PENDING</option>
                  </select>
                  <Input
                    placeholder="Reason code (e.g. RATE_MISMATCH)"
                    value={logReason}
                    onChange={(e) => setLogReason(e.target.value)}
                  />
                  <Input
                    placeholder="Event ID"
                    value={logEventId}
                    onChange={(e) => setLogEventId(e.target.value)}
                  />
                  <Input
                    placeholder="User ID"
                    value={logUserId}
                    onChange={(e) => setLogUserId(e.target.value)}
                  />
                  <Button type="button" onClick={searchVerifyLogs} disabled={verifyLoading}>
                    Search
                  </Button>
                </div>
                {verifyLogs.length === 0 ? (
                  <div className="card muted">No verification logs match these filters.</div>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Time</th>
                          <th>Result</th>
                          <th>Reason</th>
                          <th>Event / Market</th>
                          <th>Selection</th>
                          <th>Side</th>
                          <th>Odds</th>
                          <th>Latency</th>
                        </tr>
                      </thead>
                      <tbody>
                        {verifyLogs.map((l) => (
                          <tr key={l.id}>
                            <td>{fmtDate(l.created_at)}</td>
                            <td>{l.result}</td>
                            <td>{l.reason_code ?? '—'}</td>
                            <td>
                              <strong>{l.event_id}</strong>
                              <br />
                              <span className="muted small">{l.market}</span>
                            </td>
                            <td>{l.selection}</td>
                            <td>{l.side}</td>
                            <td>{l.odds}</td>
                            <td>{l.latency_ms === null ? '—' : `${l.latency_ms} ms`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="admin-row-actions" style={{ marginTop: 8 }}>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => pageVerifyLogs(false)}
                    disabled={verifyLoading || logOffset === 0}
                  >
                    ← Prev
                  </Button>
                  <span className="muted small">
                    Showing {verifyLogs.length} of {fmt(verifyLogsTotal)} · page{' '}
                    {Math.floor(logOffset / VERIFY_LOG_LIMIT) + 1}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => pageVerifyLogs(true)}
                    disabled={verifyLoading || logOffset + VERIFY_LOG_LIMIT >= verifyLogsTotal}
                  >
                    Next →
                  </Button>
                </div>
              </div>
            )}

            {/* ---------------- Payments ---------------- */}
            {section === 'payments' && (
              <div>
                {sectionStatus('payments', 'Payments', topups.length > 0 || txs.length > 0)}
                <h2 className="section-title" style={{ marginTop: 0 }}>Top-up requests (credits)</h2>
                <Tabs value={topupFilter} onValueChange={(v) => setTopupFilter(v as typeof topupFilter)} className="gap-0">
                  <TabsList aria-label="Top-up request filter">
                    <TabsTrigger value="all">All</TabsTrigger>
                    <TabsTrigger value="pending">Pending ({pendingTopups.length})</TabsTrigger>
                    <TabsTrigger value="decided">Decided</TabsTrigger>
                  </TabsList>
                </Tabs>
                {topups.length === 0 && (
                  <div className="admin-note" style={{ marginTop: 10 }}>
                    No top-up requests yet. Players cannot request credits — funds are added by an admin.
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
                          {r.agentEmail && <div className="muted small">Agent: {r.agentEmail}</div>}
                          <div className="muted small">
                            Requested {fmtDate(r.createdAt)}
                            {r.decidedAt ? ` · decided ${fmtDate(r.decidedAt)}${r.decidedBy ? ` by ${r.decidedBy}` : ''}` : ''}
                          </div>
                        </div>
                        <Badge variant={pending ? 'default' : r.status.toLowerCase() === 'approved' ? 'outline' : 'destructive'}>
                          {r.status}
                        </Badge>
                      </div>
                      <div style={{ fontSize: 18, fontWeight: 800, marginTop: 6 }}>{fmt(r.amount)} credits</div>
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
                            <Button size="sm" type="button" onClick={() => void runAction(() => approveTopupRequest(r.id).then(() => undefined), `Top-up approved: ${fmt(r.amount)} credits to ${r.userEmail}.`)}>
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
                {sectionStatus('promotions', 'Promotions', promos.length > 0)}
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
                    <Label htmlFor="promo-bonus">Bonus amount (credits)</Label>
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
                          {p.description || 'No description'} · Bonus {fmt(p.bonusAmount)} credits · Created {fmtDate(p.createdAt)}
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
                            `Granted ${p.title} (+${fmt(p.bonusAmount)} credits).`,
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
                {sectionStatus('reports', 'Reports', reports !== null)}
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
                <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Daily turnover / GGR (credits)</h3>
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
                          <th>Net (credits)</th>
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
                          <th>Net (credits)</th>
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
                {isMaster && (
                  <>
                    <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Per-agent P&amp;L (current week)</h3>
                    {agentReports.length === 0 ? (
                      <div className="card muted">No agents yet.</div>
                    ) : (
                      <div className="table-wrap card">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Agent</th>
                              <th>Players</th>
                              <th>Turnover</th>
                              <th>GGR</th>
                              <th>Rate</th>
                              <th>Commission</th>
                              <th>Master override</th>
                              <th>Open exposure</th>
                            </tr>
                          </thead>
                          <tbody>
                            {agentReports.map((a) => (
                              <tr key={a.agentId}>
                                <td>{a.agentEmail}</td>
                                <td>{a.playersCount}</td>
                                <td>{fmt(a.turnover)}</td>
                                <td>{fmt(a.ggr)}</td>
                                <td>{a.commissionPct}%</td>
                                <td>{fmt(a.commissionEarned)}</td>
                                <td>{fmt(a.masterOverride)}</td>
                                <td>{fmt(a.openExposure)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ---------------- Settlements ---------------- */}
            {section === 'settlements' && (
              <div>
                {sectionStatus('settlements', 'Settlements', settlements.length > 0 || mySettlement !== null)}
                <h2 className="section-title" style={{ marginTop: 0 }}>
                  {isAgent ? 'My weekly settlement' : 'Weekly settlements (differential commission)'}
                </h2>
                <p className="muted small">
                  Each agent earns its own rate on its downline&apos;s settled GGR; the master earns the
                  difference between its rate and the agent&apos;s rate. Computed from settled bets only,
                  rounded once at the period total. Corrections post reversing entries — history is never edited.
                </p>
                {isMaster && settlements.length > 0 && (
                  <div className="field">
                    <Label htmlFor="stl-agent">Agent</Label>
                    <select
                      id="stl-agent"
                      value={settlementAgentId || settlements[0]?.agentId || ''}
                      onChange={(e) => setSettlementAgentId(e.target.value)}
                    >
                      {settlements.map((s) => (
                        <option key={s.agentId} value={s.agentId}>{s.agentEmail}</option>
                      ))}
                    </select>
                  </div>
                )}
                {!shownSettlement ? (
                  <div className="card muted">No settlement to show yet — create an agent first.</div>
                ) : (
                  <>
                    <div className="stat-grid">
                      <div className="stat-card"><div className="k">Agent</div><div className="v" style={{ fontSize: 15, overflowWrap: 'anywhere' }}>{shownSettlement.agentEmail}</div></div>
                      <div className="stat-card"><div className="k">Period (ISO week)</div><div className="v">{shownSettlement.period}</div></div>
                      <div className="stat-card"><div className="k">Turnover</div><div className="v">{fmt(shownSettlement.turnover)}</div></div>
                      <div className="stat-card"><div className="k">GGR</div><div className="v">{fmt(shownSettlement.ggr)}</div></div>
                      <div className="stat-card"><div className="k">Settled bets</div><div className="v">{fmt(shownSettlement.settledBets)}</div></div>
                      <div className="stat-card"><div className="k">Rate</div><div className="v">{shownSettlement.rate}%</div></div>
                      <div className="stat-card"><div className="k">Commission earned</div><div className="v">{fmt(shownSettlement.commission)}</div></div>
                      <div className="stat-card"><div className="k">Balance carried forward</div><div className="v">{fmt(shownSettlement.balanceCarriedForward)}</div></div>
                      <div className="stat-card"><div className="k">Master override</div><div className="v">{fmt(shownSettlement.masterOverride)}</div></div>
                      <div className="stat-card"><div className="k">Generated</div><div className="v">{shownSettlement.generated ? `Yes${shownSettlement.generatedAt ? ` · ${fmtDate(shownSettlement.generatedAt)}` : ''}` : 'Not yet'}</div></div>
                    </div>
                    <div className="admin-row-actions" style={{ marginTop: 10 }}>
                      {isMaster && (
                        <Button
                          size="sm"
                          type="button"
                          onClick={() => void runAction(
                            () => generateSettlement(shownSettlement.agentId, shownSettlement.period).then((s) => { setSettlements((prev) => prev.map((x) => (x.agentId === s.agentId ? s : x))) }),
                            `Settlement generated for ${shownSettlement.agentEmail} (${shownSettlement.period}).`,
                          )}
                        >
                          {shownSettlement.generated ? 'Regenerate settlement' : 'Generate settlement'}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        type="button"
                        onClick={() => void runAction(
                          () => downloadSettlementCsv(shownSettlement.agentId, shownSettlement.period),
                          `Settlement CSV downloaded for ${shownSettlement.agentEmail}.`,
                        )}
                      >
                        Export CSV
                      </Button>
                    </div>
                    {shownSettlement.entries && shownSettlement.entries.length > 0 && (
                      <>
                        <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>Commission ledger entries</h3>
                        <div className="table-wrap card">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>Kind</th>
                                <th>GGR</th>
                                <th>Rate</th>
                                <th>Amount</th>
                                <th>Note</th>
                                <th>Date</th>
                              </tr>
                            </thead>
                            <tbody>
                              {shownSettlement.entries.map((en) => (
                                <tr key={en.id}>
                                  <td>{en.kind}</td>
                                  <td>{fmt(en.ggr)}</td>
                                  <td>{en.rate}%</td>
                                  <td>{fmt(en.amount)}</td>
                                  <td>{en.note ?? ''}</td>
                                  <td>{fmtDate(en.createdAt)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                    {isMaster && settlements.length > 1 && (
                      <>
                        <h3 style={{ margin: '14px 0 8px', fontSize: 15 }}>All agents — current week</h3>
                        <div className="table-wrap card">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>Agent</th>
                                <th>Turnover</th>
                                <th>GGR</th>
                                <th>Rate</th>
                                <th>Commission</th>
                                <th>Carried forward</th>
                                <th>Generated</th>
                              </tr>
                            </thead>
                            <tbody>
                              {settlements.map((s) => (
                                <tr key={s.agentId} className="admin-row-click" onClick={() => setSettlementAgentId(s.agentId)}>
                                  <td>{s.agentEmail}</td>
                                  <td>{fmt(s.turnover)}</td>
                                  <td>{fmt(s.ggr)}</td>
                                  <td>{s.rate}%</td>
                                  <td>{fmt(s.commission)}</td>
                                  <td>{fmt(s.balanceCarriedForward)}</td>
                                  <td>{s.generated ? 'Yes' : 'No'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ---------------- Hierarchy ---------------- */}
            {section === 'hierarchy' && isMaster && (
              <div>
                {sectionStatus('hierarchy', 'Hierarchy', tree.length > 0)}
                <h2 className="section-title" style={{ marginTop: 0 }}>Downline hierarchy</h2>
                <p className="muted small">
                  The whole tree — master admin → agents → players — with balance, commission % and credit limit at each level.
                </p>
                {tree.length === 0 ? (
                  <div className="card muted">No hierarchy data yet — the tree endpoint is still landing, or no agents exist.</div>
                ) : (
                  <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                    {tree.map((node) => (
                      <HierarchyTreeNode key={node.id} node={node} depth={0} />
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* ---------------- Settings ---------------- */}
            {section === 'settings' && (
              <div>
                {sectionStatus('settings', 'Settings', settings !== null)}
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
                    <Label htmlFor="set-minstake">Min stake (credits)</Label>
                    <Input id="set-minstake" type="number" min={0} value={fMinStake} onChange={(e) => setFMinStake(e.target.value)} />
                  </div>
                  <div className="field">
                    <Label htmlFor="set-maxstake">Max stake per bet (credits)</Label>
                    <Input id="set-maxstake" type="number" min={0} value={fMaxStake} onChange={(e) => setFMaxStake(e.target.value)} />
                  </div>
                  <div className="field">
                    <Label htmlFor="set-sitemax">Site max stake (credits)</Label>
                    <Input id="set-sitemax" type="number" min={0} value={fSiteMaxStake} onChange={(e) => setFSiteMaxStake(e.target.value)} />
                  </div>
                  <div className="field">
                    <Label htmlFor="set-commission-ceiling">Commission ceiling % (max agent rate)</Label>
                    <Input id="set-commission-ceiling" type="number" min={0} max={90} step={1} value={fCommissionCeiling} onChange={(e) => setFCommissionCeiling(e.target.value)} />
                  </div>
                  <div className="field">
                    <Label htmlFor="set-liability">Liability ceiling (credits — warns at 80%)</Label>
                    <Input id="set-liability" type="number" min={0} value={fLiabilityCeiling} onChange={(e) => setFLiabilityCeiling(e.target.value)} />
                  </div>
                  <div className="field">
                    <Label htmlFor="set-sitemaxwin">Site max win per bet (credits)</Label>
                    <Input id="set-sitemaxwin" type="number" min={0} value={fSiteMaxWin} onChange={(e) => setFSiteMaxWin(e.target.value)} />
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, fontWeight: 600 }}>
                    <input type="checkbox" checked={fMaintenance} onChange={(e) => setFMaintenance(e.target.checked)} style={{ width: 20, height: 20 }} />
                    Maintenance mode (disables placing bets)
                  </label>
                  <div className="field" style={{ marginTop: 10 }}>
                    <Label htmlFor="set-announcement">Announcement banner text (empty = no banner)</Label>
                    <Input id="set-announcement" type="text" value={fAnnouncement} onChange={(e) => setFAnnouncement(e.target.value)} placeholder="e.g. Maintenance tonight" />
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
                {sectionStatus('audit', 'Audit Log', audit.length > 0)}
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

      {/* User detail dialog */}
      <UserDetailDialog user={detailUser} onClose={() => setDetailUser(null)} onSaved={() => void load()} />

      {/* Agent detail dialog */}
      <AgentDetailDialog agentId={detailAgentId} onClose={() => { setDetailAgentId(null); void load() }} onAction={runAction} />

      {/* Manual settle bet dialog */}
      <Dialog open={settleBetId !== null} onOpenChange={(open) => { if (!open) setSettleBetId(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Settle bet manually</DialogTitle>
            <DialogDescription>Settle this open bet when the feed cannot settle it. The result is audit-logged.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitSettleBet}>
            <div className="field">
              <Label htmlFor="settle-bet-result">Result</Label>
              <select id="settle-bet-result" value={settleBetResult} onChange={(e) => setSettleBetResult(e.target.value as 'won' | 'lost' | 'void')}>
                <option value="won">Won (pay the potential return)</option>
                <option value="lost">Lost (stake kept)</option>
                <option value="void">Void (refund the stake)</option>
              </select>
            </div>
            <DialogFooter>
              <Button variant="outline" type="button" onClick={() => setSettleBetId(null)}>Cancel</Button>
              <Button type="submit">Settle bet</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Correct settled bet dialog */}
      <Dialog open={correctBetId !== null} onOpenChange={(open) => { if (!open) { setCorrectBetId(null); setCorrectBetReason('') } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Correct a settled bet</DialogTitle>
            <DialogDescription>
              Changes the result and adjusts the balance by the difference. If a settlement was already
              generated for that week, a reversing commission entry is posted — history is never edited.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitCorrectBet}>
            <div className="field">
              <Label htmlFor="correct-bet-result">Corrected result</Label>
              <select id="correct-bet-result" value={correctBetResult} onChange={(e) => setCorrectBetResult(e.target.value as 'won' | 'lost' | 'void')}>
                <option value="won">Won</option>
                <option value="lost">Lost</option>
                <option value="void">Void</option>
              </select>
            </div>
            <div className="field">
              <Label htmlFor="correct-bet-reason">Reason (required)</Label>
              <Input id="correct-bet-reason" type="text" value={correctBetReason} onChange={(e) => setCorrectBetReason(e.target.value)} required placeholder="e.g. Wrong winner recorded" />
            </div>
            <DialogFooter>
              <Button variant="outline" type="button" onClick={() => { setCorrectBetId(null); setCorrectBetReason('') }}>Cancel</Button>
              <Button type="submit">Correct bet</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Void bet dialog */}
      <Dialog open={voidBetId !== null} onOpenChange={(open) => { if (!open) { setVoidBetId(null); setVoidReason('') } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Void bet?</DialogTitle>
            <DialogDescription>
              {voidTarget
                ? `Void ${voidTarget.selection} @ ${voidTarget.odds} for ${voidTarget.stake} credits? The stake will be refunded.`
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
