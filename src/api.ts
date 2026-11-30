// API client for the existing Railway backend.
// Base URL comes from REACT_APP_HOST_API (spec) or VITE_API_BASE.
// All money on this site is VIRTUAL demo credits — never real money, never PKR.
export const API_BASE: string =
  (import.meta.env.REACT_APP_HOST_API as string | undefined) ||
  (import.meta.env.VITE_API_BASE as string | undefined) ||
  'https://sahara-learning-demo-production.up.railway.app'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function getToken(): string | null {
  try {
    return localStorage.getItem('sahara_token')
  } catch {
    return null
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken()
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  })
  const text = await res.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!res.ok) {
    const msg =
      (data as { message?: string; error?: string } | null)?.message ||
      (data as { message?: string; error?: string } | null)?.error ||
      `Request failed (${res.status})`
    throw new ApiError(res.status, msg)
  }
  return data as T
}

// ---------- Types (match backend shapes in the build spec §2) ----------

export interface Selection {
  name: string
  odds: number
}

export interface Market {
  name: string
  kind: string
  status: 'open' | 'settled'
  line?: number
  // Settled markets arrive from the feed WITHOUT selections — never assume it exists.
  selections?: Selection[]
  result?: { actual?: number; winningSelection?: string }
  settledAt?: string
}

export interface ScoreInnings {
  team?: string
  runs?: number
  wickets?: number
  overs?: string | number
  declared?: boolean
}

export interface CricketEvent {
  id: string
  sport: string
  league: string
  home: string
  away: string
  startTime: string
  status: 'upcoming' | 'live' | 'finished'
  result?: string | null
  markets: Market[]
  real: boolean
  live: boolean
  score?: ScoreInnings[] | string | null
  statusText?: string
  matchFormat?: string
  matchDesc?: string
  venue?: string
}

export interface User {
  id: string
  email: string
  name: string
  balance: number
  role: string
  blocked: boolean
  createdAt?: string
}

export interface Bet {
  id: string
  event_id: string
  market: string
  selection: string
  odds: number
  stake: number
  potential_return: number
  status: string
  created_at: string
  // Admin shape may carry these; optional so the user shape still fits.
  user_email?: string
  userEmail?: string
  email?: string
  event_label?: string
  eventLabel?: string
}

export interface Offer {
  id: string
  event_id?: string
  eventId?: string
  selection: string
  side: 'back' | 'lay'
  odds: number
  stake: number
  matched?: number
  status?: string
  created_at?: string
}

export interface BookLevel {
  odds: number
  amount: number
}

export interface ExchangeBook {
  eventId: string
  home: string
  away: string
  status: string
  market: string
  modelOdds: Record<string, number>
  book: Record<string, { availableToBack: BookLevel[]; availableToLay: BookLevel[]; totalMatched?: number }>
  totalMatched: number
  currency: string
}

export interface WalletTx {
  id: string
  user_id: string
  type: string
  amount: number
  balance_after: number
  note?: string
  created_at: string
}

export interface AdminStats {
  users?: number
  totalUsers?: number
  openBets?: number
  settledBets?: number
  volume?: number
  creditsInCirculation?: number
  topups?: number
  poller?: { status?: string; lastPoll?: string; lastError?: string | null; source?: string }
  [key: string]: unknown
}

import type { ScrapedSnapshot } from './scraped'

// ---------- Auth ----------

export async function login(email: string, password: string): Promise<{ accessToken: string; user: User }> {
  return request<{ accessToken: string; user: User }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
}

export async function fetchMe(): Promise<{ user: User }> {
  return request<{ user: User }>('/auth/me')
}

// ---------- Wallet ----------

export async function fetchWallet(): Promise<{ balance: number; currency: string; virtual: boolean }> {
  return request<{ balance: number; currency: string; virtual: boolean }>('/wallet')
}

export async function topup(amount: number): Promise<{ balance: number }> {
  return request<{ balance: number }>('/wallet/topup', {
    method: 'POST',
    body: JSON.stringify({ amount }),
  })
}

export async function fetchTransactions(): Promise<WalletTx[]> {
  return request<WalletTx[]>('/wallet/transactions')
}

// ---------- Sports / exchange ----------

export async function fetchEvents(): Promise<CricketEvent[]> {
  return request<CricketEvent[]>('/sports/events')
}

export async function fetchEvent(eventId: string): Promise<CricketEvent> {
  return request<CricketEvent>(`/sports/events/${encodeURIComponent(eventId)}`)
}

export async function fetchLive(): Promise<CricketEvent | { live: null; note?: string }> {
  return request<CricketEvent | { live: null; note?: string }>('/sports/live')
}

export async function fetchBook(eventId: string): Promise<ExchangeBook> {
  return request<ExchangeBook>(`/exchange/book/${encodeURIComponent(eventId)}`)
}

export async function placeBet(eventId: string, market: string, selection: string, stake: number): Promise<{ bet: Bet; balance: number }> {
  return request<{ bet: Bet; balance: number }>('/bets', {
    method: 'POST',
    body: JSON.stringify({ eventId, market, selection, stake }),
  })
}

export async function fetchMyBets(): Promise<Bet[]> {
  return request<Bet[]>('/bets')
}

export async function placeOffer(
  eventId: string,
  selection: string,
  side: 'back' | 'lay',
  odds: number,
  stake: number,
): Promise<{ offer: Offer; matchedPairs?: unknown; pairs?: unknown; balance: number }> {
  return request<{ offer: Offer; matchedPairs?: unknown; pairs?: unknown; balance: number }>('/exchange/offer', {
    method: 'POST',
    body: JSON.stringify({ eventId, selection, side, odds, stake }),
  })
}

export async function fetchMyOffers(): Promise<Offer[]> {
  return request<Offer[]>('/exchange/my-offers')
}

export async function cancelOffer(offerId: string): Promise<unknown> {
  return request<unknown>(`/exchange/cancel/${encodeURIComponent(offerId)}`, { method: 'POST' })
}

// ---------- Scraped market snapshots (Puppeteer on the owner's PC) ----------

// The scraper pushes full-market snapshots to the backend; the frontend reads
// the latest per match. Contract: ~/workspace/sahara-learning/SCRAPED_MARKET_SHAPE.md
// The list is empty until the owner's PC scraper runs — that is normal, and
// the market page falls back to our own model data in that case.
export async function fetchScrapedRates(): Promise<ScrapedSnapshot[]> {
  const data = await request<unknown>('/api/scraped-rates')
  return Array.isArray(data) ? (data as ScrapedSnapshot[]) : []
}

export async function fetchScrapedRate(key: string): Promise<ScrapedSnapshot | null> {
  try {
    return await request<ScrapedSnapshot>(`/api/scraped-rates/${encodeURIComponent(key)}`)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null
    throw e
  }
}

// ---------- Admin ----------

export async function fetchAdminStats(): Promise<AdminStats> {
  return request<AdminStats>('/admin/stats')
}

export async function fetchAdminUsers(): Promise<User[]> {
  return request<User[]>('/admin/users')
}

export async function fetchAdminBets(): Promise<Bet[]> {
  return request<Bet[]>('/admin/bets')
}

export async function fetchAdminTransactions(): Promise<WalletTx[]> {
  return request<WalletTx[]>('/admin/transactions')
}

export async function createUser(payload: {
  email: string
  password: string
  name?: string
  initialBalance?: number
}): Promise<{ user: User }> {
  return request<{ user: User }>('/admin/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function setUserBlocked(id: string, blocked: boolean): Promise<{ user: User }> {
  return request<{ user: User }>(`/admin/users/${encodeURIComponent(id)}/block`, {
    method: 'PATCH',
    body: JSON.stringify({ blocked }),
  })
}

export async function adminTopup(userId: string, amount: number): Promise<unknown> {
  return request<unknown>('/admin/topup', {
    method: 'POST',
    body: JSON.stringify({ userId, amount }),
  })
}

export async function adminDeduct(userId: string, amount: number): Promise<unknown> {
  return request<unknown>('/admin/deduct', {
    method: 'POST',
    body: JSON.stringify({ userId, amount }),
  })
}

export async function deleteUser(id: string): Promise<unknown> {
  return request<unknown>(`/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ---------- Admin panel v2 (contract: new endpoints, may 404 until backend deploys) ----------

export interface SiteSettings {
  commissionPct: number
  minStake: number
  maxStake: number
  siteMaxStake: number
  maintenanceMode: boolean
  announcement: string
}

export interface AdminOverview {
  totalUsers: number
  activeToday: number
  turnover: number
  turnoverToday: number
  openBets: number
  openExposure: number
  ggr: number
  ggrToday: number
  liveEvents: number
  upcomingEvents: number
  finishedEvents: number
  recentActivity: Array<{ id: string; kind: 'txn' | 'audit'; text: string; createdAt: string }>
}

export interface AdminUserDetail {
  user: {
    id: string
    email: string
    username: string
    balance: number
    role: string
    blocked: boolean
    createdAt: string
    maxStake: number | null
    vip: boolean
    tag: string | null
  }
  bets: Bet[]
  transactions: WalletTx[]
  exposure: { openStake: number; openBets: number; maxPayout: number; escrowHeld: number }
}

export interface AdminEventMarket {
  name: string
  kind: string
  status: string
  selections: number
}

export interface AdminEvent {
  id: string
  home: string
  away: string
  league: string
  status: string
  startTime: string
  markets: AdminEventMarket[]
}

export interface ExposureRow {
  eventId: string
  label: string
  league: string
  status: string
  openBets: number
  staked: number
  maxPayout: number
  pairLiability: number
  exposure: number
}

export interface AdminExposure {
  totalExposure: number
  perEvent: ExposureRow[]
  topBackers: Array<{ email: string; openStake: number; exposure: number }>
}

export interface TopupRequest {
  id: string
  userId: string
  userEmail: string
  amount: number
  status: string
  note: string | null
  createdAt: string
  decidedAt: string | null
  decidedBy: string | null
}

export interface Promotion {
  id: string
  title: string
  description: string
  bonusAmount: number
  active: boolean
  createdAt: string
  createdBy: string
}

export interface AdminReports {
  daily: Array<{ date: string; turnover: number; ggr: number; bets: number }>
  topWinners: Array<{ email: string; net: number }>
  topLosers: Array<{ email: string; net: number }>
}

export interface AuditEntry {
  id: string
  adminEmail: string
  action: string
  detail: string
  createdAt: string
}

export async function fetchPublicSettings(): Promise<SiteSettings> {
  return request<SiteSettings>('/api/settings')
}

export async function fetchAdminOverview(): Promise<AdminOverview> {
  return request<AdminOverview>('/admin/overview')
}

export async function fetchAdminUserDetail(id: string): Promise<AdminUserDetail> {
  return request<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}`)
}

export async function updateUserLimits(
  id: string,
  payload: { maxStake: number | null; vip: boolean; tag: string | null },
): Promise<{ user: AdminUserDetail['user'] }> {
  return request<{ user: AdminUserDetail['user'] }>(`/admin/users/${encodeURIComponent(id)}/limits`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function voidBet(id: string, reason: string): Promise<{ bet: Bet; refunded: number }> {
  return request<{ bet: Bet; refunded: number }>(`/admin/bets/${encodeURIComponent(id)}/void`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
}

export async function fetchAdminEvents(status?: string): Promise<AdminEvent[]> {
  const q = status ? `?status=${encodeURIComponent(status)}` : ''
  return request<AdminEvent[]>(`/admin/events${q}`)
}

export async function suspendMarket(eventId: string, marketName: string): Promise<unknown> {
  return request<unknown>(
    `/admin/events/${encodeURIComponent(eventId)}/markets/${encodeURIComponent(marketName)}/suspend`,
    { method: 'POST' },
  )
}

export async function resumeMarket(eventId: string, marketName: string): Promise<unknown> {
  return request<unknown>(
    `/admin/events/${encodeURIComponent(eventId)}/markets/${encodeURIComponent(marketName)}/resume`,
    { method: 'POST' },
  )
}

export async function settleEvent(
  eventId: string,
  payload: { winner: string } | { void: true; reason?: string },
): Promise<{ eventId: string; winner?: string; settledBets: number }> {
  return request<{ eventId: string; winner?: string; settledBets: number }>(
    `/admin/events/${encodeURIComponent(eventId)}/settle`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export async function fetchAdminExposure(): Promise<AdminExposure> {
  return request<AdminExposure>('/admin/exposure')
}

export async function fetchTopupRequests(status?: string): Promise<TopupRequest[]> {
  const q = status ? `?status=${encodeURIComponent(status)}` : ''
  return request<TopupRequest[]>(`/admin/topup-requests${q}`)
}

export async function approveTopupRequest(id: string): Promise<{ request: TopupRequest; balance: number }> {
  return request<{ request: TopupRequest; balance: number }>(
    `/admin/topup-requests/${encodeURIComponent(id)}/approve`,
    { method: 'POST' },
  )
}

export async function rejectTopupRequest(id: string, note?: string): Promise<{ request: TopupRequest }> {
  return request<{ request: TopupRequest }>(
    `/admin/topup-requests/${encodeURIComponent(id)}/reject`,
    { method: 'POST', body: JSON.stringify({ note: note ?? '' }) },
  )
}

export async function requestTopup(amount: number): Promise<{ request: TopupRequest }> {
  return request<{ request: TopupRequest }>('/wallet/topup-request', {
    method: 'POST',
    body: JSON.stringify({ amount }),
  })
}

export async function fetchPromotions(): Promise<Promotion[]> {
  return request<Promotion[]>('/admin/promotions')
}

export async function createPromotion(payload: {
  title: string
  description?: string
  bonusAmount: number
}): Promise<{ promotion: Promotion }> {
  return request<{ promotion: Promotion }>('/admin/promotions', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updatePromotion(
  id: string,
  payload: { active: boolean },
): Promise<{ promotion: Promotion }> {
  return request<{ promotion: Promotion }>(`/admin/promotions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function grantPromotion(
  id: string,
  userId: string,
): Promise<{ userId: string; email: string; balance: number }> {
  return request<{ userId: string; email: string; balance: number }>(
    `/admin/promotions/${encodeURIComponent(id)}/grant`,
    { method: 'POST', body: JSON.stringify({ userId }) },
  )
}

export async function fetchReports(days: number): Promise<AdminReports> {
  return request<AdminReports>(`/admin/reports?days=${days}`)
}

export async function fetchAdminSettings(): Promise<SiteSettings> {
  return request<SiteSettings>('/admin/settings')
}

export async function updateAdminSetting(
  key: string,
  value: string | number | boolean,
): Promise<{ settings: SiteSettings }> {
  return request<{ settings: SiteSettings }>('/admin/settings', {
    method: 'POST',
    body: JSON.stringify({ key, value }),
  })
}

export async function fetchAuditLog(limit = 100): Promise<AuditEntry[]> {
  return request<AuditEntry[]>(`/admin/audit-log?limit=${limit}`)
}

// ---------- Formatting helpers ----------

// The feed sends some league names without punctuation, e.g. "Quaid e Azam Trophy
// Gold 2026" — display the correct "Quaid-e-Azam" spelling. Unknown names pass through.
export function formatLeagueName(name: string): string {
  return name.replace(/Quaid e Azam/g, 'Quaid-e-Azam')
}

export function formatScore(score: CricketEvent['score']): string {
  if (!score) return ''
  if (typeof score === 'string') return score
  if (Array.isArray(score)) {
    return score
      .map((inn) => {
        if (typeof inn === 'string') return inn
        const team = inn.team ? `${inn.team} ` : ''
        const runs = typeof inn.runs === 'number' ? `${inn.runs}` : ''
        const wkts = typeof inn.wickets === 'number' ? `/${inn.wickets}` : ''
        const overs = inn.overs !== undefined && inn.overs !== '' ? ` (${inn.overs} ov)` : ''
        return `${team}${runs}${wkts}${overs}`.trim()
      })
      .filter(Boolean)
      .join('  •  ')
  }
  return ''
}

export function formatStartTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  const tomorrow = new Date(now)
  tomorrow.setDate(now.getDate() + 1)
  const isTomorrow = d.toDateString() === tomorrow.toDateString()
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  if (sameDay) return `Today ${time}`
  if (isTomorrow) return `Tomorrow ${time}`
  return `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} ${time}`
}
