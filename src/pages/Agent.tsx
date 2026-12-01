import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import {
  ApiError,
  adminUserCredit,
  createUser,
  downloadSettlementCsv,
  fetchAdminBets,
  fetchAdminMe,
  fetchAdminUserDetail,
  fetchAgentDetail,
  fetchPlayers,
  fetchRisk,
  fetchSettlement,
  fetchSettlements,
  setUserBlocked,
} from '../api'
import type {
  AdminUserDetail,
  AgentDetail,
  PlayerRow,
  Settlement,
  StaffMe,
  UnifiedBetRow,
  User,
} from '../api'
import { useAuth } from '../auth'
import { ErrorBox, Loading, NoticeBanner, useAutoRefresh } from '../components/Layout'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card } from '../components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'

type SectionId = 'overview' | 'players' | 'bets' | 'risk' | 'settlement' | 'tree'

const SECTIONS: Array<{ id: SectionId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'players', label: 'My Players' },
  { id: 'bets', label: 'Bets' },
  { id: 'risk', label: 'Risk & Exposure' },
  { id: 'settlement', label: 'My Settlement' },
  { id: 'tree', label: 'Downline' },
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

function isOpenBet(b: { status: string }): boolean {
  const s = (b.status || '').toLowerCase()
  return s === 'open' || s === 'pending' || s === 'unsettled' || s === 'active'
}

function betActors(r: UnifiedBetRow): string {
  if (r.userEmail) return r.userEmail
  if (r.backerEmail || r.layerEmail) {
    if (r.backerEmail && r.layerEmail) return `${r.backerEmail} ↔ ${r.layerEmail}`
    return r.backerEmail ?? r.layerEmail ?? ''
  }
  return r.user_email ?? ''
}

function betEventLabel(r: UnifiedBetRow): string {
  return r.eventLabel ?? r.event_label ?? r.eventId ?? r.event_id ?? ''
}

function betCreatedAt(r: UnifiedBetRow): string {
  return r.createdAt ?? r.created_at ?? ''
}

function sortNewest(rows: UnifiedBetRow[]): UnifiedBetRow[] {
  return [...rows].sort((a, b) => {
    const ta = new Date(betCreatedAt(a)).getTime()
    const tb = new Date(betCreatedAt(b)).getTime()
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta)
  })
}

function plClass(n: number | null | undefined): string {
  if (n === null || n === undefined) return ''
  if (n === 0) return ''
  return n > 0 ? 'pl-profit' : 'pl-loss'
}

/* ---------------- Player detail dialog: balance, exposure, bet history, per-match P/L ---------------- */

function PlayerDetailDialog({ player, onClose }: { player: User | null; onClose: () => void }) {
  const [detail, setDetail] = useState<AdminUserDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!player) {
      setDetail(null)
      setErr(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setErr(null)
    setDetail(null)
    fetchAdminUserDetail(player.id)
      .then((d) => {
        if (!cancelled) setDetail(d)
      })
      .catch((e) => {
        if (!cancelled) setErr(e instanceof ApiError ? e.message : 'Could not load player details.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [player])

  const history = detail?.betHistory ?? detail?.bets ?? []
  const matchPL = detail?.matchPL

  return (
    <Dialog open={player !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{player ? `${player.name || player.email} — player` : 'Player details'}</DialogTitle>
          <DialogDescription>
            {player ? `${player.email} · All amounts are virtual credits.` : ''}
          </DialogDescription>
        </DialogHeader>
        {loading && <Loading />}
        {err && <ErrorBox message={err} />}
        {detail && (
          <>
            <div className="stat-grid" style={{ marginBottom: 0 }}>
              <div className="stat-card"><div className="k">Balance</div><div className="v">{fmt(detail.user.balance)}</div></div>
              <div className="stat-card"><div className="k">Status</div><div className="v" style={{ fontSize: 15 }}>{detail.user.blocked ? 'Blocked' : 'Active'}</div></div>
              <div className="stat-card"><div className="k">Open stake</div><div className="v">{fmt(detail.exposure.openStake)}</div></div>
              <div className="stat-card"><div className="k">Open bets</div><div className="v">{fmt(detail.exposure.openBets)}</div></div>
              <div className="stat-card"><div className="k">Max payout</div><div className="v">{fmt(detail.exposure.maxPayout)}</div></div>
              <div className="stat-card"><div className="k">Escrow held</div><div className="v">{fmt(detail.exposure.escrowHeld)}</div></div>
            </div>
            <p className="muted small" style={{ margin: '8px 0 0' }}>
              Joined {fmtDate(detail.user.createdAt)}
              {detail.user.maxStake !== null && detail.user.maxStake !== undefined ? ` · Max stake ${fmt(detail.user.maxStake)}` : ''}
              {detail.user.maxWin !== null && detail.user.maxWin !== undefined ? ` · Max win ${fmt(detail.user.maxWin)}` : ''}
            </p>

            <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Bet history ({history.length})</h3>
            {history.length === 0 ? (
              <p className="muted small">No bets yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Event / Market</th>
                      <th>Selection</th>
                      <th>Rate</th>
                      <th>Stake</th>
                      <th>Status</th>
                      <th>Time &amp; date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortNewest(history as UnifiedBetRow[]).slice(0, 50).map((r) => (
                      <tr key={`${(r as UnifiedBetRow).kind ?? 'bet'}-${r.id}`}>
                        <td>{betEventLabel(r as UnifiedBetRow)}<br /><span className="muted small">{r.market}</span></td>
                        <td>{r.selection}</td>
                        <td>{r.odds}</td>
                        <td>{fmt(r.stake)}</td>
                        <td>{r.status}</td>
                        <td>{fmtDate(betCreatedAt(r as UnifiedBetRow))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {matchPL && (
              <>
                <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>
                  P/L per match ({matchPL.matches.length})
                </h3>
                {matchPL.matches.length === 0 ? (
                  <p className="muted small">No settled matches yet.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Match</th>
                          <th>Staked</th>
                          <th>Won</th>
                          <th>Net P/L</th>
                          <th>Open</th>
                        </tr>
                      </thead>
                      <tbody>
                        {matchPL.matches.map((m) => (
                          <tr key={m.eventId}>
                            <td>{m.label}<br /><span className="muted small">{m.status} · {m.bets} bets</span></td>
                            <td>{fmt(m.staked)}</td>
                            <td>{fmt(m.wonAmount)}</td>
                            <td><span className={plClass(m.net)}>{m.net > 0 ? '+' : ''}{fmt(m.net)}</span></td>
                            <td>{fmt(m.openStake)}</td>
                          </tr>
                        ))}
                        <tr>
                          <td><strong>Total</strong></td>
                          <td><strong>{fmt(matchPL.totals.staked)}</strong></td>
                          <td><strong>{fmt(matchPL.totals.wonAmount)}</strong></td>
                          <td><strong><span className={plClass(matchPL.totals.net)}>{matchPL.totals.net > 0 ? '+' : ''}{fmt(matchPL.totals.net)}</span></strong></td>
                          <td><strong>{fmt(matchPL.totals.openStake)}</strong></td>
                        </tr>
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

/* ---------------- Downline tree: me → my players ---------------- */

function DownlineTree({ agentName, agentEmail, players }: { agentName: string; agentEmail: string; players: PlayerRow[] }) {
  return (
    <div>
      <div className="card" style={{ borderLeft: '4px solid var(--yellow, #f5c518)' }}>
        <strong>{agentName || agentEmail}</strong>
        <br />
        <span className="muted small">{agentEmail} · Agent (you)</span>
      </div>
      {players.length === 0 ? (
        <p className="muted small" style={{ margin: '10px 0 0 12px' }}>No players under you yet — create your first player above.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: '10px 0 0', paddingLeft: 18, borderLeft: '2px solid var(--line, #e5e5e5)' }}>
          {players.map((p) => (
            <li key={p.id} style={{ marginBottom: 8 }}>
              <div className="card" style={{ margin: 0 }}>
                <strong>{p.name || p.email}</strong>
                <br />
                <span className="muted small">
                  {p.email} · Player · Balance {fmt(p.balance)} · Open exposure {fmt(p.openExposure)}
                </span>{' '}
                {p.blocked ? <Badge variant="destructive">Blocked</Badge> : <Badge variant="outline">Active</Badge>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/* ---------------- Main agent panel ---------------- */

export function Agent() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [section, setSection] = useState<SectionId>('overview')

  const [me, setMe] = useState<StaffMe | null>(null)
  const [detail, setDetail] = useState<AgentDetail | null>(null)
  const [players, setPlayers] = useState<PlayerRow[]>([])
  const [bets, setBets] = useState<UnifiedBetRow[]>([])
  const [settlement, setSettlement] = useState<Settlement | null>(null)
  const [pastSettlements, setPastSettlements] = useState<Settlement[]>([])
  const [riskExposure, setRiskExposure] = useState<number | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionMsg, setActionMsg] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // Create-player form
  const [pEmail, setPEmail] = useState('')
  const [pPassword, setPPassword] = useState('')
  const [pName, setPName] = useState('')
  const [pBalance, setPBalance] = useState('0')
  const [creatingPlayer, setCreatingPlayer] = useState(false)

  // Player detail dialog
  const [detailPlayer, setDetailPlayer] = useState<User | null>(null)

  // Bets filters
  const [betTab, setBetTab] = useState<'all' | 'open' | 'settled'>('all')
  const [betSearch, setBetSearch] = useState('')

  const load = useCallback(async () => {
    if (!user || user.role !== 'agent') {
      setLoaded(true)
      return
    }
    const [meData, det, pls, b, stl, stls, rk] = await Promise.all([
      safe(fetchAdminMe()),
      safe(fetchAgentDetail(user.id)),
      safe(fetchPlayers()),
      safe(fetchAdminBets()),
      safe(fetchSettlement(user.id)),
      safe(fetchSettlements()),
      safe(fetchRisk()),
    ])
    if (meData) setMe(meData)
    if (det) setDetail(det)
    if (pls) {
      // Own downline only: rows parented to me (by id or by my email).
      setPlayers(pls.filter((p) => p.parentId === user.id || p.agentEmail === user.email))
    } else if (det) {
      setPlayers(det.players as PlayerRow[])
    }
    if (b) setBets(b)
    if (stl) setSettlement(stl)
    else if (det) setSettlement(det.settlement)
    if (stls) setPastSettlements(stls.filter((s) => s.agentId === user.id))
    if (rk) {
      const mine = rk.perAgent.find((a) => a.agentId === user.id || a.agentEmail === user.email)
      if (mine) setRiskExposure(mine.exposure)
    }
    if (!meData && !det && !pls) {
      setError('Could not load agent data.')
    } else {
      setError(null)
    }
    setLoaded(true)
  }, [user])

  useEffect(() => {
    if (user) void load()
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

  const a = detail?.agent
  const remainingCredit = me?.remainingCredit ?? a?.remainingCredit ?? null
  const creditLimit = me?.creditLimit ?? a?.creditLimit ?? null
  const creditUsed = a ? a.creditLimit - a.remainingCredit : null
  const creditPct = creditLimit && creditLimit > 0 && creditUsed !== null
    ? Math.min(100, Math.max(0, (creditUsed / creditLimit) * 100))
    : 0

  // Downline player emails — the bets list is scoped to these only.
  const downlineEmails = useMemo(() => {
    const s = new Set<string>()
    for (const p of players) s.add(p.email.toLowerCase())
    for (const p of detail?.players ?? []) s.add(p.email.toLowerCase())
    return s
  }, [players, detail])

  const myBets = useMemo(() => {
    if (downlineEmails.size === 0) return []
    return sortNewest(
      bets.filter((b) => {
        const actors = betActors(b).toLowerCase()
        if (!actors) return false
        for (const e of downlineEmails) {
          if (actors.includes(e)) return true
        }
        return false
      }),
    )
  }, [bets, downlineEmails])

  const filteredBets = myBets.filter((b) => {
    if (betTab === 'open' && !isOpenBet(b)) return false
    if (betTab === 'settled' && !['settled', 'won', 'lost'].includes(b.status.toLowerCase())) return false
    const q = betSearch.trim().toLowerCase()
    if (q && !betActors(b).toLowerCase().includes(q) && !betEventLabel(b).toLowerCase().includes(q)) return false
    return true
  })

  const exposureRows = detail?.exposurePerEvent ?? []
  const totalExposure = exposureRows.reduce((sum, r) => sum + (r.exposure || 0), 0)

  if (!user) {
    return (
      <div>
        <NoticeBanner />
        <h1 className="section-title" style={{ marginTop: 4 }}>Agent desk</h1>
        <div className="card">
          <p className="muted">Log in as an agent to open this desk.</p>
          <Button type="button" onClick={() => navigate('/login')}>Log in</Button>
        </div>
      </div>
    )
  }

  if (user.role === 'admin') return <Navigate to="/admin" replace />
  if (user.role !== 'agent') return <Navigate to="/" replace />

  const submitCreatePlayer = async (e: FormEvent) => {
    e.preventDefault()
    setActionMsg(null)
    setActionError(null)
    if (pPassword.length < 6) {
      setActionError('Password must be at least 6 characters.')
      return
    }
    const init = Number(pBalance)
    if (!Number.isFinite(init) || init < 0 || init > 100000) {
      setActionError('Initial credits must be between 0 and 100,000.')
      return
    }
    if (remainingCredit !== null && init > remainingCredit) {
      setActionError(`Initial credits exceed your remaining credit (${fmt(remainingCredit)}).`)
      return
    }
    setCreatingPlayer(true)
    try {
      const { user: created } = await createUser({
        email: pEmail.trim(),
        password: pPassword,
        name: pName.trim() || undefined,
        initialBalance: init,
        role: 'user',
        parentId: me?.id ?? user.id,
      })
      setActionMsg(`Player created under you: ${created.email} (${created.balance} credits).`)
      setPEmail('')
      setPPassword('')
      setPName('')
      setPBalance('0')
      await load()
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not create player.')
    } finally {
      setCreatingPlayer(false)
    }
  }

  const creditPlayer = (p: PlayerRow, amount: number) => {
    if (!Number.isFinite(amount) || amount < 1) return
    if (amount > 0 && remainingCredit !== null && amount > remainingCredit) {
      setActionError(`That exceeds your remaining credit (${fmt(remainingCredit)}).`)
      return
    }
    void runAction(
      () => adminUserCredit(p.id, amount).then(() => undefined),
      amount >= 0 ? `Added ${amount} credits to ${p.email}.` : `Withdrew ${-amount} credits from ${p.email}.`,
    )
  }

  const exportCsv = () => {
    if (!settlement) return
    void runAction(
      () => downloadSettlementCsv(user.id, settlement.period),
      `Settlement CSV downloaded (${settlement.period}).`,
    )
  }

  return (
    <div className="admin-shell">
      <NoticeBanner />
      <h1 className="section-title" style={{ marginTop: 4 }}>Agent desk</h1>
      <p className="muted" style={{ margin: '0 2px 12px' }}>
        Signed in as {user.email} · Agent
        {a ? ` · ${a.commissionPct}% commission` : ''}
        {remainingCredit !== null ? ` · ${fmt(remainingCredit)} remaining credit` : ''}. All amounts are virtual credits.
      </p>

      {error && <ErrorBox message={error} />}
      {actionError && <ErrorBox message={actionError} />}
      {actionMsg && <div className="card">{actionMsg}</div>}
      {!loaded && <Loading />}

      {loaded && (
        <div className="admin-layout">
          <nav className="admin-nav" aria-label="Agent sections">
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
            {section === 'overview' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Overview {a?.period ? `· ${a.period}` : ''}</h2>
                <div className="stat-grid">
                  <div className="stat-card"><div className="k">My players</div><div className="v">{fmt(a?.playersCount ?? players.length)}</div></div>
                  <div className="stat-card"><div className="k">My balance</div><div className="v">{fmt(a?.balance ?? user.balance)}</div></div>
                  <div className="stat-card"><div className="k">Turnover {a?.period ? `(${a.period})` : ''}</div><div className="v">{fmt(a?.turnover)}</div></div>
                  <div className="stat-card"><div className="k">Open exposure</div><div className="v">{fmt(a?.openExposure ?? riskExposure ?? totalExposure)}</div></div>
                  <div className="stat-card"><div className="k">Open bets</div><div className="v">{fmt(a?.openBets)}</div></div>
                  <div className="stat-card"><div className="k">GGR {a?.period ? `(${a.period})` : ''}</div><div className="v"><span className={plClass(a?.ggr)}>{a?.ggr !== undefined && a.ggr !== null ? `${a.ggr > 0 ? '+' : ''}${fmt(a.ggr)}` : '—'}</span></div></div>
                  <div className="stat-card"><div className="k">Commission earned {a?.period ? `(${a.period})` : ''}</div><div className="v">{fmt(a?.commissionEarned)}</div></div>
                  <div className="stat-card"><div className="k">Commission rate</div><div className="v">{a ? `${a.commissionPct}%` : '—'}</div></div>
                </div>

                <Card style={{ padding: 12 }}>
                  <div className="admin-kpi-label">Credit limit</div>
                  <div className="admin-kpi-value">{fmt(creditLimit)} credits</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }} className="muted small">
                    <span>Used: {fmt(creditUsed)}</span>
                    <span>Remaining: {fmt(remainingCredit)}</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuenow={Math.round(creditPct)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    style={{ height: 8, borderRadius: 4, background: 'var(--line, #e5e5e5)', marginTop: 6, overflow: 'hidden' }}
                  >
                    <div style={{ width: `${creditPct}%`, height: '100%', background: creditPct > 85 ? '#dc2626' : 'var(--yellow, #f5c518)' }} />
                  </div>
                  <p className="muted small" style={{ margin: '8px 0 0' }}>
                    Player credits come out of your remaining credit — adding funds or creating a player with
                    initial credits reduces it.
                  </p>
                </Card>

                {settlement && (
                  <Card style={{ padding: 12, marginTop: 12 }}>
                    <div className="admin-kpi-label">This period ({settlement.period})</div>
                    <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 6 }}>
                      <span>Turnover <strong>{fmt(settlement.turnover)}</strong></span>
                      <span>GGR <strong>{fmt(settlement.ggr)}</strong></span>
                      <span>Commission <strong>{fmt(settlement.commission)}</strong></span>
                      <span>Carried forward <strong>{fmt(settlement.balanceCarriedForward)}</strong></span>
                    </div>
                  </Card>
                )}
              </div>
            )}

            {section === 'players' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Create player</h2>
                <form className="card" onSubmit={submitCreatePlayer}>
                  <div className="field">
                    <Label htmlFor="ag-pl-email">Email</Label>
                    <Input id="ag-pl-email" type="email" value={pEmail} onChange={(e) => setPEmail(e.target.value)} required placeholder="player@example.com" />
                  </div>
                  <div className="field">
                    <Label htmlFor="ag-pl-password">Password (min 6 characters)</Label>
                    <Input id="ag-pl-password" type="password" value={pPassword} onChange={(e) => setPPassword(e.target.value)} required minLength={6} placeholder="At least 6 characters" />
                  </div>
                  <div className="field">
                    <Label htmlFor="ag-pl-name">Name (optional)</Label>
                    <Input id="ag-pl-name" type="text" value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Full name" />
                  </div>
                  <div className="field">
                    <Label htmlFor="ag-pl-balance">Initial credits (0 – 100,000)</Label>
                    <Input id="ag-pl-balance" type="number" min={0} max={100000} value={pBalance} onChange={(e) => setPBalance(e.target.value)} />
                  </div>
                  <p className="muted small">
                    The player is created under you ({user.email}). Initial credits come out of your remaining
                    credit ({remainingCredit !== null ? fmt(remainingCredit) : '—'}).
                  </p>
                  <Button type="submit" disabled={creatingPlayer}>
                    {creatingPlayer ? 'Creating…' : 'Create player'}
                  </Button>
                </form>

                <h2 className="section-title">My players ({players.length})</h2>
                {players.length === 0 ? (
                  <div className="card muted">No players in your downline yet.</div>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Player</th>
                          <th>Balance</th>
                          <th>Open exposure</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {players.map((p) => (
                          <tr key={p.id} className="admin-row-click" onClick={() => setDetailPlayer(p)}>
                            <td>
                              <strong>{p.name || p.email}</strong>
                              <br />
                              <span className="muted small">{p.email}</span>
                            </td>
                            <td>{fmt(p.balance)}</td>
                            <td>{fmt(p.openExposure)} ({p.openBets} bets)</td>
                            <td>{p.blocked ? <Badge variant="destructive">Blocked</Badge> : <Badge variant="outline">Active</Badge>}</td>
                            <td onClick={(e) => e.stopPropagation()}>
                              <PlayerFundsControl
                                player={p}
                                remainingCredit={remainingCredit}
                                onCredit={(amt) => creditPlayer(p, amt)}
                              />
                              <div className="admin-row-actions" style={{ marginTop: 6 }}>
                                <Button size="sm" variant="outline" type="button" onClick={() => setDetailPlayer(p)}>
                                  Details
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  type="button"
                                  onClick={() => void runAction(
                                    () => setUserBlocked(p.id, !p.blocked).then(() => undefined),
                                    `${p.email} ${p.blocked ? 'unblocked' : 'blocked'}.`,
                                  )}
                                >
                                  {p.blocked ? 'Unblock' : 'Block'}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="muted small">Tap a row for balance, exposure, bet history and P/L per match.</p>
              </div>
            )}

            {section === 'bets' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Downline bets ({filteredBets.length})</h2>
                <p className="muted small">Every bet from your players — legacy bets, exchange offers and matched pairs.</p>
                <div className="admin-row-actions" style={{ marginBottom: 10 }}>
                  {(['all', 'open', 'settled'] as const).map((t) => (
                    <Button key={t} size="sm" variant={betTab === t ? 'default' : 'outline'} type="button" onClick={() => setBetTab(t)}>
                      {t === 'all' ? 'All' : t === 'open' ? 'Open' : 'Settled'}
                    </Button>
                  ))}
                  <Input
                    style={{ maxWidth: 220 }}
                    type="search"
                    value={betSearch}
                    onChange={(e) => setBetSearch(e.target.value)}
                    placeholder="Search player or event…"
                    aria-label="Search bets"
                  />
                </div>
                {filteredBets.length === 0 ? (
                  <div className="card muted">No bets in your downline yet.</div>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Player</th>
                          <th>Event / Market</th>
                          <th>Selection</th>
                          <th>Rate</th>
                          <th>Stake</th>
                          <th>Status</th>
                          <th>Time &amp; date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredBets.slice(0, 100).map((r) => (
                          <tr key={`${r.kind}-${r.id}`}>
                            <td style={{ overflowWrap: 'anywhere' }}>{betActors(r) || '—'}</td>
                            <td>{betEventLabel(r) || '—'}<br /><span className="muted small">{r.market}{r.side ? ` · ${r.side}` : ''}</span></td>
                            <td>{r.selection}</td>
                            <td>{r.odds}</td>
                            <td>{fmt(r.stake)}</td>
                            <td><Badge variant={isOpenBet(r) ? 'default' : 'secondary'}>{r.status}</Badge></td>
                            <td>{fmtDate(betCreatedAt(r))}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {section === 'risk' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>Risk &amp; exposure</h2>
                <div className="stat-grid">
                  <div className="stat-card"><div className="k">Total open exposure</div><div className="v">{fmt(a?.openExposure ?? totalExposure)}</div></div>
                  <div className="stat-card"><div className="k">Open stake</div><div className="v">{fmt(a?.openStake)}</div></div>
                  <div className="stat-card"><div className="k">Open bets</div><div className="v">{fmt(a?.openBets)}</div></div>
                  <div className="stat-card"><div className="k">Events with exposure</div><div className="v">{fmt(exposureRows.length)}</div></div>
                </div>
                {exposureRows.length === 0 ? (
                  <div className="card muted">No open exposure in your downline.</div>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Event</th>
                          <th>Open bets</th>
                          <th>Staked</th>
                          <th>Exposure</th>
                        </tr>
                      </thead>
                      <tbody>
                        {exposureRows.map((r) => (
                          <tr key={r.eventId}>
                            <td>{r.label}</td>
                            <td>{r.openBets}</td>
                            <td>{fmt(r.staked)}</td>
                            <td>{fmt(r.exposure)}</td>
                          </tr>
                        ))}
                        <tr>
                          <td><strong>Total</strong></td>
                          <td><strong>{exposureRows.reduce((s, r) => s + r.openBets, 0)}</strong></td>
                          <td><strong>{fmt(exposureRows.reduce((s, r) => s + r.staked, 0))}</strong></td>
                          <td><strong>{fmt(totalExposure)}</strong></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
                <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Exposure per player</h3>
                {players.length === 0 ? (
                  <p className="muted small">No players yet.</p>
                ) : (
                  <div className="table-wrap card">
                    <table className="data-table">
                      <thead><tr><th>Player</th><th>Open bets</th><th>Open stake</th><th>Open exposure</th></tr></thead>
                      <tbody>
                        {[...players].sort((x, y) => (y.openExposure || 0) - (x.openExposure || 0)).map((p) => (
                          <tr key={p.id}>
                            <td>{p.email}</td>
                            <td>{p.openBets}</td>
                            <td>{fmt(p.openStake)}</td>
                            <td>{fmt(p.openExposure)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {section === 'settlement' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>My settlement</h2>
                <p className="muted small">
                  Your commission is {a?.commissionPct ?? me?.commissionPct ?? '—'}% of your downline&apos;s settled
                  GGR for the period. Computed from settled bets only, rounded once at the period total.
                </p>
                {!settlement ? (
                  <div className="card muted">No settlement to show yet.</div>
                ) : (
                  <>
                    <div className="stat-grid">
                      <div className="stat-card"><div className="k">Period (ISO week)</div><div className="v">{settlement.period}</div></div>
                      <div className="stat-card"><div className="k">Turnover</div><div className="v">{fmt(settlement.turnover)}</div></div>
                      <div className="stat-card"><div className="k">GGR</div><div className="v"><span className={plClass(settlement.ggr)}>{settlement.ggr > 0 ? '+' : ''}{fmt(settlement.ggr)}</span></div></div>
                      <div className="stat-card"><div className="k">Settled bets</div><div className="v">{fmt(settlement.settledBets)}</div></div>
                      <div className="stat-card"><div className="k">Rate</div><div className="v">{settlement.rate}%</div></div>
                      <div className="stat-card"><div className="k">Commission earned</div><div className="v">{fmt(settlement.commission)}</div></div>
                      <div className="stat-card"><div className="k">Balance carried forward</div><div className="v">{fmt(settlement.balanceCarriedForward)}</div></div>
                      <div className="stat-card"><div className="k">Generated</div><div className="v">{settlement.generated ? `Yes${settlement.generatedAt ? ` · ${fmtDate(settlement.generatedAt)}` : ''}` : 'Not yet'}</div></div>
                    </div>
                    <div className="admin-row-actions" style={{ marginBottom: 12 }}>
                      <Button size="sm" variant="outline" type="button" onClick={exportCsv}>Export CSV</Button>
                    </div>
                    {settlement.entries && settlement.entries.length > 0 && (
                      <>
                        <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Commission ledger entries</h3>
                        <div className="table-wrap card">
                          <table className="data-table">
                            <thead><tr><th>Kind</th><th>GGR</th><th>Rate</th><th>Amount</th><th>Note</th><th>Date</th></tr></thead>
                            <tbody>
                              {settlement.entries.map((en) => (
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
                  </>
                )}
                {pastSettlements.length > 1 && (
                  <>
                    <h3 style={{ margin: '16px 0 8px', fontSize: 15 }}>Past settlements</h3>
                    <div className="table-wrap card">
                      <table className="data-table">
                        <thead><tr><th>Period</th><th>Turnover</th><th>GGR</th><th>Rate</th><th>Commission</th><th>Carried forward</th><th>Generated</th></tr></thead>
                        <tbody>
                          {pastSettlements.map((s) => (
                            <tr key={`${s.agentId}-${s.period}`} className="admin-row-click" onClick={() => setSettlement(s)}>
                              <td>{s.period}</td>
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
                    <p className="muted small">Tap a row to view that period&apos;s statement above.</p>
                  </>
                )}
              </div>
            )}

            {section === 'tree' && (
              <div>
                <h2 className="section-title" style={{ marginTop: 0 }}>My downline</h2>
                <p className="muted small">
                  {user.email} (you, agent) → {players.length} player{players.length === 1 ? '' : 's'}.
                </p>
                <DownlineTree agentName={a?.name ?? user.name} agentEmail={user.email} players={players} />
              </div>
            )}
          </div>
        </div>
      )}

      <PlayerDetailDialog player={detailPlayer} onClose={() => setDetailPlayer(null)} />
    </div>
  )
}

/* ---------------- Per-player funds control (add / withdraw within remaining credit) ---------------- */

function PlayerFundsControl({
  player,
  remainingCredit,
  onCredit,
}: {
  player: PlayerRow
  remainingCredit: number | null
  onCredit: (amount: number) => void
}) {
  const [amount, setAmount] = useState('1000')
  const add = () => {
    const amt = Number(amount)
    if (!Number.isFinite(amt) || amt < 1) return
    onCredit(amt)
  }
  const withdraw = () => {
    const amt = Number(amount)
    if (!Number.isFinite(amt) || amt < 1) return
    onCredit(-amt)
  }
  return (
    <div>
      <div className="admin-row-actions">
        <Input
          className="amount-input"
          type="number"
          min={1}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-label={`Amount for ${player.email}`}
        />
        <Button size="sm" type="button" onClick={add}>Add funds</Button>
        <Button size="sm" variant="secondary" type="button" onClick={withdraw}>Withdraw funds</Button>
      </div>
      {remainingCredit !== null && (
        <div className="muted small" style={{ marginTop: 4 }}>
          Your remaining credit: {fmt(remainingCredit)}
        </div>
      )}
    </div>
  )
}
