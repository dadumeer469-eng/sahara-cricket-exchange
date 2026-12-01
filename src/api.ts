// API client for the existing Railway backend.
// Base URL comes from REACT_APP_HOST_API (spec) or VITE_API_BASE.
// Amounts on this site are credits.
export const API_BASE: string =
  (typeof import.meta.env !== 'undefined' &&
    ((import.meta.env.REACT_APP_HOST_API as string | undefined) ||
      (import.meta.env.VITE_API_BASE as string | undefined))) ||
  'https://sahara-learning-demo-production.up.railway.app'

export class ApiError extends Error {
  status: number
  /** Machine-readable error code from the server body, e.g. 'RATE_MISMATCH' / 'RATE_UNAVAILABLE'. */
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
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
    const body = (data as { message?: string; error?: string; code?: string } | null) ?? null
    const msg = body?.message || body?.error || `Request failed (${res.status})`
    // Pass the server's machine-readable code through (e.g. RATE_MISMATCH /
    // RATE_UNAVAILABLE from POST /exchange/offer) so callers can react to it.
    throw new ApiError(res.status, msg, typeof body?.code === 'string' ? body.code : undefined)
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

/** One innings entry in the Crex object score shape. */
export interface CrexScoreInningsEntry {
  runs: number
  wickets: number
  overs: string | number
  inningsId?: number
  isDeclared?: boolean
}

/**
 * The Crex score as the backend actually serves it: team1 = home team's
 * innings, team2 = away team's innings, battingTeam = the side batting now.
 */
export interface CrexScoreObject {
  team1?: CrexScoreInningsEntry[]
  team2?: CrexScoreInningsEntry[]
  battingTeam?: string
}

/** One innings from the backend `innings[]` (slice 3, live Crex j/k/l/m). */
export interface CrexInnings {
  inningsId: number
  team: string
  teamShort: string
  runs: number
  wickets: number
  overs: number | string
  label: '1st Inn' | '2nd Inn' | string
  isDeclared: boolean
}

/** Live Crex detail (slice 3, SV3). Null unless the match is live and SV3
 * returned something usable. All player/ball data is verbatim from Crex. */
export interface CrexLiveDetail {
  batsmen: Array<{ key: string; name: string; runs: number | null; balls: number | null; onStrike: boolean }>
  bowler: { key: string; name: string; runs: number; balls: number; wickets: number; overs: string } | null
  balls: Array<{ over: number; inningsId: number; balls: string[]; runs: number; score: string }>
  session: number | null
  oversLeftToday: string | null
  dayNumber: number | null
}

/** F/B/P market flags for one event, from the reference site's
 * Highlights list: F = Fancy, B = Bookmaker, P = Premium. `observed`
 * is false when the match never appeared on that list. */
export interface MarketFlags {
  fancy: boolean
  bookmaker: boolean
  premium: boolean
  observed: boolean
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
  /** Backend no longer creates these (removed 1 Dec 2026, owner
   * 06:05/06:06 — scraped-only rows never earn a listing or a live
   * mark). The field stays so every live check can exclude a stray
   * synthetic event if one ever slips through again. */
  synthetic?: boolean
  score?: ScoreInnings[] | string | CrexScoreObject | null
  statusText?: string
  matchFormat?: string
  matchDesc?: string
  venue?: string
  // Crex score-card fields (backend B-9; all optional — the frontend derives
  // the same figures from `score` when the backend has not shipped them yet).
  // Flag keys (1 Dec 2026): the live Crex team f_keys (raw.b/raw.c from the
  // top-matches payload). No Crex endpoint serves a flag URL — the image
  // URL is built from Crex's own CDN pattern
  // cricketvectors.akamaized.net/Teams/<f_key>.png (verified live: "O" -> 200
  // real India flag, "R" -> 200 real NZ flag). A missing key means NO flag.
  homeFlagKey?: string | null
  awayFlagKey?: string | null
  homeShort?: string | null
  awayShort?: string | null
  crr?: number | null
  target?: number | null
  needsRuns?: number | null
  dayNumber?: number | null
  inningsLabel?: string | null
  overNumber?: number | null
  /** All innings, chronological (backend slice 3). `[]` before the start. */
  innings?: CrexInnings[]
  /** Live detail (backend slice 3): batsmen, bowler, ball-by-ball, session,
   * overs left today. Null unless the match is live and SV3 returned data. */
  liveDetail?: CrexLiveDetail | null
  // Listing-gate flags (backend B-6; optional — the frontend computes the
  // same gate from /sports/live-all + snapshot freshness when absent).
  hasFreshScraped?: boolean
  hasFancy?: boolean
  // F/B/P market flags (backend Slice 2, owner 1 Dec 08:07–08:10, FINAL):
  // the reference site's Highlights list carries F (Fancy), B (Bookmaker)
  // and P (Premium) icons per match. `marketFlags` is null when the match
  // was never observed on that list; `fbpQualified` is true only when
  // observed AND fancy AND bookmaker are all present (P optional).
  // Both optional — an older backend sends neither, and the listing gate
  // then treats the match as unqualified (fail-closed).
  marketFlags?: MarketFlags | null
  fbpQualified?: boolean
}

export interface User {
  id: string
  email: string
  name: string
  displayName?: string
  username?: string
  firstname?: string
  lastname?: string
  balance: number
  role: string
  blocked: boolean
  createdAt?: string
  parentId?: string | null
  parentEmail?: string | null
  creditLimit?: number
  commissionPct?: number
  maxWin?: number | null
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
  side: 'back' | 'lay' | 'no' | 'yes'
  odds: number
  stake: number
  matched?: number
  matchedStake?: number
  unmatchedStake?: number
  status?: string
  created_at?: string
  eventHome?: string
  eventAway?: string
  eventStatus?: string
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
  // NOTE: no modelOdds here on purpose (gap-analysis V-5 / F-2). Model odds
  // are Crex-derived rates and must never reach a user-facing surface as a
  // price. The server may still send the field; this client ignores it.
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
import type { LiveAllItem } from './multisport'
import { pktDateString, pktTimeString, todayPktString } from './pktDate.ts'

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

export async function fetchWallet(): Promise<{ balance: number; currency: string }> {
  return request<{ balance: number; currency: string }>('/wallet')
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

// ---------- Per-team P/L positions (GET /exchange/positions, backend B-8) ----------

// Returns the parsed JSON on success, or null when the endpoint is not
// deployed yet (404) or the request fails — positions are an enhancement,
// never a page-breaker. Callers fall back to the client stopgap in that
// case (see src/positions.ts) and reconcile once the endpoint lands.
export async function fetchPositions(eventId?: string): Promise<unknown | null> {
  const q = eventId ? `?eventId=${encodeURIComponent(eventId)}` : ''
  try {
    return await request<unknown>(`/exchange/positions${q}`)
  } catch {
    return null
  }
}

/**
 * Fancy offer (backend B-5 shape): market 'Fancy', selection = the fancy
 * row name, side 'no' | 'yes', odds = the scraped No/Yes price. Validated
 * server-side against the fresh scraped fancy row (fresh ≤ 60s, row
 * present, price within tolerance, row not settled) — 409 on refusal, and
 * the caller shows the server's message verbatim.
 */
export async function placeFancyOffer(
  eventId: string,
  selection: string,
  side: 'no' | 'yes',
  odds: number,
  stake: number,
): Promise<{ offer: Offer; balance: number }> {
  return request<{ offer: Offer; balance: number }>('/exchange/offer', {
    method: 'POST',
    body: JSON.stringify({ eventId, market: 'Fancy', selection, side, odds, stake }),
  })
}

export async function cancelOffer(offerId: string): Promise<unknown> {
  return request<unknown>(`/exchange/cancel/${encodeURIComponent(offerId)}`, { method: 'POST' })
}

// ---------- Scraped market snapshots (Puppeteer on the owner's PC) ----------

// The scraper pushes full-market snapshots to the backend; the frontend reads
// the latest per match. Contract: ~/workspace/sahara-learning/SCRAPED_MARKET_SHAPE.md
// The list is empty until the owner's PC scraper runs — that is normal, and
// the market page then shows NO rates at all (no-rate = no-show, F-2):
// empty cells + "Live rates unavailable — betting paused", never a model price.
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

// ---------- Multi-sport live feed (GET /sports/live-all) ----------

// All live matches from the reference site — cricket, football, tennis and
// anything else the scraper sees. 404 until the backend ships the route:
// that is normal during the rollout, and the UI falls back to Crex cricket.
export async function fetchLiveAll(): Promise<LiveAllItem[]> {
  try {
    const data = await request<unknown>('/sports/live-all')
    return Array.isArray(data) ? (data as LiveAllItem[]) : []
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return []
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

export async function fetchAdminBets(): Promise<UnifiedBetRow[]> {
  return request<UnifiedBetRow[]>('/admin/bets')
}

// ---------- Admin match reports (GET /admin/matches, /admin/matches/:eventId) ----------

/** One row of the unified admin bet list: a legacy bet, an exchange offer, or a matched pair. */
export type UnifiedBetKind = 'bet' | 'offer' | 'pair'

export interface UnifiedBetRow {
  kind: UnifiedBetKind
  id: string
  userId?: string
  userEmail?: string
  backerId?: string | null
  backerEmail?: string | null
  layerId?: string | null
  layerEmail?: string | null
  eventId?: string
  eventLabel?: string
  market: string
  /** Fancy rows: market 'Fancy', selection = the fancy row name. */
  selection: string
  side?: string
  odds: number
  stake: number
  liability?: number
  matchedStake?: number
  status: string
  winner?: string | null
  realised?: number | null
  createdAt: string
  settledAt?: string | null
  // Legacy aliases — tolerated so an older backend shape still renders.
  created_at?: string
  user_email?: string
  event_id?: string
  event_label?: string
  potential_return?: number
}

export interface MatchReportUserRow {
  userId: string
  email: string
  isBot: boolean
  staked: number
  wonAmount: number
  net: number
  openStake: number
  bets: number
}

export interface AdminMatchSummary {
  eventId: string
  label: string
  league: string
  status: string
  adminProfit: number
  adminLoss: number
  adminNet: number
  totalStaked: number
  totalMatched: number
  bettorCount: number
  winnersCount: number
  losersCount: number
  betsCount: number
  latestBetAt: string | null
}

export interface AdminMatchReport {
  eventId: string
  label: string
  league: string
  status: string
  adminProfit: number
  adminLoss: number
  adminNet: number
  totalStaked: number
  totalMatched: number
  bettorCount: number
  winners: MatchReportUserRow[]
  losers: MatchReportUserRow[]
  users: MatchReportUserRow[]
  bets: UnifiedBetRow[]
  currency: string
}

export async function fetchAdminMatches(): Promise<AdminMatchSummary[]> {
  return request<AdminMatchSummary[]>('/admin/matches')
}

export async function fetchAdminMatchReport(eventId: string): Promise<AdminMatchReport> {
  return request<AdminMatchReport>(`/admin/matches/${encodeURIComponent(eventId)}`)
}

/** Per-match P/L for one user (GET /admin/users/:id → matchPL). */
export interface UserMatchPLRow {
  eventId: string
  label: string
  league: string
  status: string
  staked: number
  wonAmount: number
  net: number
  openStake: number
  bets: number
}

export interface UserMatchPL {
  matches: UserMatchPLRow[]
  totals: { staked: number; wonAmount: number; net: number; openStake: number; bets: number }
}

export async function fetchAdminTransactions(): Promise<WalletTx[]> {
  return request<WalletTx[]>('/admin/transactions')
}

export async function createUser(payload: {
  email: string
  password: string
  name?: string
  initialBalance?: number
  role?: 'agent' | 'user'
  parentId?: string
  commissionPct?: number
  creditLimit?: number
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

// ---------- Admin payments + roles (1-hour order) ----------

/**
 * Add / withdraw funds for any user: POST /admin/users/:id/credit {amount}
 * (positive = add funds, negative = withdraw), master_admin only.
 * Transitional fallback: while the new endpoint is still deploying (404),
 * use the legacy top-up / deduct endpoints so the panel keeps working.
 */
export async function adminUserCredit(id: string, amount: number): Promise<unknown> {
  try {
    return await request<unknown>(`/admin/users/${encodeURIComponent(id)}/credit`, {
      method: 'POST',
      body: JSON.stringify({ amount }),
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      return amount >= 0 ? adminTopup(id, amount) : adminDeduct(id, -amount)
    }
    throw e
  }
}

export type AdminRole = 'user' | 'agent' | 'admin'

/**
 * Change a user's role: POST /admin/users/:id/role
 * {role, parentId?, commissionPct?, creditLimit?}. Promoting to agent needs
 * parentId (default: the master admin), commission % and credit limit.
 * Audit-logged on the backend. No legacy equivalent — a 404 surfaces as an
 * honest error in the panel until the backend ships it.
 */
export async function updateUserRole(
  id: string,
  payload: { role: AdminRole; parentId?: string; commissionPct?: number; creditLimit?: number },
): Promise<{ user: User }> {
  return request<{ user: User }>(`/admin/users/${encodeURIComponent(id)}/role`, {
    method: 'POST',
    body: JSON.stringify(payload),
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
  commissionCeiling: number
  liabilityCeiling: number
  siteMaxWin: number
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
    maxWin?: number | null
    vip: boolean
    tag: string | null
    parentId?: string | null
    parentEmail?: string | null
    creditLimit?: number
    commissionPct?: number
  }
  bets: Bet[]
  transactions: WalletTx[]
  exposure: { openStake: number; openBets: number; maxPayout: number; escrowHeld: number }
  /** Unified bet history (legacy bets + exchange offers + matched pairs), newest first. */
  betHistory?: UnifiedBetRow[]
  /** Per-match P/L for this user. */
  matchPL?: UserMatchPL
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
  agentEmail?: string | null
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
  payload: { maxStake?: number | null; maxWin?: number | null; vip?: boolean; tag?: string | null },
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
  // The backend stores snake_case keys; accept camelCase from the UI too.
  const snake: Record<string, string> = {
    commissionPct: 'commission_pct',
    minStake: 'min_stake',
    maxStake: 'max_stake',
    siteMaxStake: 'site_max_stake',
    maintenanceMode: 'maintenance_mode',
    commissionCeiling: 'commission_ceiling',
    liabilityCeiling: 'liability_ceiling',
    siteMaxWin: 'site_max_win',
  }
  return request<{ settings: SiteSettings }>('/admin/settings', {
    method: 'POST',
    body: JSON.stringify({ key: snake[key] ?? key, value }),
  })
}

export async function fetchAuditLog(limit = 100): Promise<AuditEntry[]> {
  return request<AuditEntry[]>(`/admin/audit-log?limit=${limit}`)
}

// ---------- Master-admin hierarchy (research §13) ----------

export interface StaffMe {
  id: string
  email: string
  username: string
  role: string
  parentId: string | null
  parentEmail: string | null
  balance: number
  creditLimit: number
  commissionPct: number
  remainingCredit: number | null
  blocked: boolean
}

export interface AgentStats {
  id: string
  email: string
  username: string
  name: string
  parentId: string | null
  blocked: boolean
  createdAt: string
  creditLimit: number
  creditUsed: number
  remainingCredit: number
  balance: number
  commissionPct: number
  playersCount: number
  turnover: number
  openExposure: number
  openBets: number
  openStake: number
  ggr: number
  settledTurnover: number
  settledBets: number
  commissionEarned: number
  period: string
  masterOverride?: number
  masterRate?: number
}

export interface AgentDetail {
  agent: AgentStats
  players: User[]
  bets: Bet[]
  exposurePerEvent: Array<{ eventId: string; label: string; openBets: number; staked: number; exposure: number }>
  settlement: Settlement
}

export interface PlayerRow extends User {
  agentEmail: string | null
  openBets: number
  openStake: number
  openExposure: number
}

export interface CommissionEntry {
  id: string
  period: string
  sourceBetId: string | null
  ggr: number
  rate: number
  amount: number
  kind: string
  note: string | null
  createdAt: string
}

export interface Settlement {
  agentId: string
  agentEmail: string
  period: string
  turnover: number
  ggr: number
  settledBets: number
  rate: number
  commission: number
  balanceCarriedForward: number
  masterOverride: number
  masterRate: number
  generated: boolean
  generatedAt: string | null
  entries?: CommissionEntry[]
}

export interface RiskData {
  totalExposure: number
  liabilityCeiling: number
  liabilityWarning: boolean
  liabilityBreached: boolean
  perEvent: ExposureRow[]
  perAgent: Array<{ agentId: string; agentEmail: string; openBets: number; openStake: number; exposure: number }>
  topSelections: Array<{
    eventId: string
    eventLabel: string
    market: string
    selection: string
    bets: number
    stake: number
    potentialPayout: number
    netExposure: number
  }>
  unsettledFinished: Array<{ eventId: string; label: string; openBets: number; openStake: number }>
}

export interface DashboardData {
  turnoverToday: number
  betsPlaced: number
  potentialPayout: number
  openLiability: number
  liabilityLive: number
  liabilityPreMatch: number
  ggrToday: number
  trend: Array<{ date: string; turnover: number; bets: number; ggr: number }>
  topMarkets: Array<{ market: string; bets: number; turnover: number }>
  topPlayers: Array<{ email: string; bets: number; turnover: number }>
  unsettledFinished: number
  leaderboard: Array<{
    agentId: string
    agentEmail: string
    playersCount: number
    turnover: number
    ggr: number
    openExposure: number
    commissionEarned: number
  }>
}

export interface AgentPnl {
  agentId: string
  agentEmail: string
  period: string
  playersCount: number
  turnover: number
  settledTurnover: number
  ggr: number
  commissionPct: number
  commissionEarned: number
  masterOverride: number
  openExposure: number
  balance: number
  creditLimit: number
  creditUsed: number
}

export async function fetchAdminMe(): Promise<StaffMe> {
  return request<StaffMe>('/admin/me')
}

export async function fetchAgents(period?: string): Promise<AgentStats[]> {
  const q = period ? `?period=${encodeURIComponent(period)}` : ''
  return request<AgentStats[]>(`/admin/agents${q}`)
}

export async function createAgent(payload: {
  email: string
  password: string
  name?: string
  commissionPct: number
  creditLimit: number
}): Promise<{ user: User }> {
  return request<{ user: User }>('/admin/agents', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function fetchAgentDetail(id: string, period?: string): Promise<AgentDetail> {
  const q = period ? `?period=${encodeURIComponent(period)}` : ''
  return request<AgentDetail>(`/admin/agents/${encodeURIComponent(id)}${q}`)
}

export async function agentCredit(
  id: string,
  payload: { direction: 'topup' | 'topdown'; amount: number; reason?: string },
): Promise<{ agentId: string; email: string; balance: number }> {
  return request<{ agentId: string; email: string; balance: number }>(
    `/admin/agents/${encodeURIComponent(id)}/credit`,
    { method: 'POST', body: JSON.stringify(payload) },
  )
}

export async function updateAgentLimits(
  id: string,
  payload: { creditLimit?: number; commissionPct?: number },
): Promise<{ agent: AgentStats }> {
  return request<{ agent: AgentStats }>(`/admin/agents/${encodeURIComponent(id)}/limits`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function fetchPlayers(): Promise<PlayerRow[]> {
  return request<PlayerRow[]>('/admin/players')
}

export async function fetchSettlements(period?: string): Promise<Settlement[]> {
  const q = period ? `?period=${encodeURIComponent(period)}` : ''
  return request<Settlement[]>(`/admin/settlements${q}`)
}

export async function fetchSettlement(agentId: string, period?: string): Promise<Settlement> {
  const q = period ? `?period=${encodeURIComponent(period)}` : ''
  return request<Settlement>(`/admin/settlements/${encodeURIComponent(agentId)}${q}`)
}

export async function generateSettlement(agentId: string, period?: string): Promise<Settlement> {
  return request<Settlement>(`/admin/settlements/${encodeURIComponent(agentId)}/generate`, {
    method: 'POST',
    body: JSON.stringify(period ? { period } : {}),
  })
}

export async function downloadSettlementCsv(agentId: string, period?: string): Promise<void> {
  const token = localStorage.getItem('sahara_token')
  const q = period ? `?period=${encodeURIComponent(period)}` : ''
  const res = await fetch(`${API_BASE}/admin/settlements/${encodeURIComponent(agentId)}/export${q}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!res.ok) throw new ApiError(res.status, 'Could not export the settlement CSV.')
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `sahara-settlement-${agentId}-${period ?? 'current'}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export async function fetchRisk(): Promise<RiskData> {
  return request<RiskData>('/admin/risk')
}

// ---------- Admin verification + Puppeteer monitoring (CBVS Slice 3) ----------
// Master-only endpoints (GET /admin/verify/*, POST /admin/verify/suspend|resume).
// Agents get 403, unauthenticated callers 401 — request() surfaces those as
// ApiError, and the Monitoring tab shows the error honestly, never fake data.

/** One entry of GET /admin/verify/health `totals.byReason` — reason code -> count. */
export interface VerifyHealth {
  ok: boolean
  paused: boolean
  service: string
  uptimeSec: number
  lastVerificationAt: string | null
  lastRejectionAt: string | null
  totals: {
    verified: number
    rejected: number
    byReason: Record<string, number>
  }
  latencyMs: {
    p50: number | null
    p95: number | null
    samples: number
  }
  recentRejections: Array<{
    at: string
    reason_code?: string
    event_id?: string
    user_id?: string
    [key: string]: unknown
  }>
}

export type VerifyLogResult = 'VERIFIED' | 'REJECTED' | 'PENDING'

/** One row of GET /admin/verify/logs. */
export interface VerifyLogEntry {
  id: string
  idempotency_key: string
  user_id: string
  event_id: string
  market: string
  selection: string
  side: string
  odds: number
  snapshot_match_key: string
  snapshot_received_at: string
  result: VerifyLogResult
  reason_code: string | null
  latency_ms: number | null
  created_at: string
}

export interface VerifyLogsResponse {
  ok: boolean
  total: number
  limit: number
  offset: number
  logs: VerifyLogEntry[]
}

export interface VerifyLogsParams {
  limit?: number
  offset?: number
  result?: VerifyLogResult
  reason?: string
  eventId?: string
  userId?: string
}

/** One scraper snapshot row from GET /admin/verify/scraper `matches`. */
export interface VerifyScraperMatch {
  matchKey: string
  home: string
  away: string
  receivedAt: string
  ageSec: number
  fresh: boolean
  parserVersion: string
  version: string
  seq: number
  lastSeq: number
  prevSeq: number
  seqGap: number
  seqGapNote: string | null
  marketFlags: MarketFlags | null
  fbpQualified: boolean
  source: string
  fancyRows: number
}

export interface VerifyScraperStatus {
  ok: boolean
  scraperKeyConfigured: boolean
  realMode: boolean
  matches: VerifyScraperMatch[]
  total: number
  freshCount: number
  phantomRowsDroppedTotal: number
}

export async function getVerifyHealth(): Promise<VerifyHealth> {
  return request<VerifyHealth>('/admin/verify/health')
}

export async function getVerifyLogs(params: VerifyLogsParams = {}): Promise<VerifyLogsResponse> {
  const q = new URLSearchParams()
  if (params.limit !== undefined) q.set('limit', String(params.limit))
  if (params.offset !== undefined) q.set('offset', String(params.offset))
  if (params.result) q.set('result', params.result)
  if (params.reason) q.set('reason', params.reason)
  if (params.eventId) q.set('eventId', params.eventId)
  if (params.userId) q.set('userId', params.userId)
  const qs = q.toString()
  return request<VerifyLogsResponse>(`/admin/verify/logs${qs ? `?${qs}` : ''}`)
}

export async function getVerifyScraper(): Promise<VerifyScraperStatus> {
  return request<VerifyScraperStatus>('/admin/verify/scraper')
}

export async function suspendVerification(): Promise<{ ok: boolean; verifyPaused: boolean }> {
  return request<{ ok: boolean; verifyPaused: boolean }>('/admin/verify/suspend', { method: 'POST' })
}

export async function resumeVerification(): Promise<{ ok: boolean; verifyPaused: boolean }> {
  return request<{ ok: boolean; verifyPaused: boolean }>('/admin/verify/resume', { method: 'POST' })
}

export async function fetchDashboard(): Promise<DashboardData> {
  return request<DashboardData>('/admin/dashboard')
}

export async function fetchAgentReports(period?: string): Promise<AgentPnl[]> {
  const q = period ? `?period=${encodeURIComponent(period)}` : ''
  return request<AgentPnl[]>(`/admin/reports/agents${q}`)
}

/** One node of the master-admin downline tree (GET /admin/tree). */
export interface TreeNode {
  id: string
  email: string
  username: string
  role: string
  balance: number
  creditLimit: number
  commissionPct: number
  blocked: boolean
  children: TreeNode[]
}

/**
 * Full downline tree (GET /admin/tree, master admin only). Returns an empty
 * tree — never throws — when the backend has not shipped the endpoint yet,
 * so the Hierarchy panel degrades to an empty state instead of breaking.
 */
export async function fetchAdminTree(): Promise<{ tree: TreeNode[] }> {
  try {
    return await request<{ tree: TreeNode[] }>('/admin/tree')
  } catch {
    return { tree: [] }
  }
}

export async function manualSettleBet(
  id: string,
  result: 'won' | 'lost' | 'void',
): Promise<{ bet: Bet; paid: number }> {
  return request<{ bet: Bet; paid: number }>(`/admin/bets/${encodeURIComponent(id)}/settle`, {
    method: 'POST',
    body: JSON.stringify({ result }),
  })
}

export async function correctBet(
  id: string,
  payload: { result: 'won' | 'lost' | 'void'; reason: string },
): Promise<{ bet: Bet; delta: number }> {
  return request<{ bet: Bet; delta: number }>(`/admin/bets/${encodeURIComponent(id)}/correct`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

// ---------- Formatting helpers ----------

// The feed sends some league names without punctuation, e.g. "Quaid e Azam Trophy
// Gold 2026" — display the correct "Quaid-e-Azam" spelling. Unknown names pass through.
export function formatLeagueName(name: string): string {
  return name.replace(/Quaid e Azam/g, 'Quaid-e-Azam')
}

/** Crex flag CDN — the same pattern Crex's own client uses for team
 * flags: cricketvectors.akamaized.net/Teams/<team-fkey>.png. The key is
 * the live Crex team f_key (backend homeFlagKey/awayFlagKey). Verified
 * live 1 Dec 2026: "O" -> HTTP 200, the real India flag; "R" -> 200,
 * the real New Zealand flag. Returns null when the team has no live
 * Crex key — the caller renders the team code only, never a placeholder. */
export const CREX_FLAG_CDN = 'https://cricketvectors.akamaized.net/Teams'
export function flagUrlFor(key: string | null | undefined): string | null {
  if (!key || typeof key !== 'string') return null
  return `${CREX_FLAG_CDN}/${encodeURIComponent(key)}.png`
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
  // All times are Asia/Karachi (the user's timezone): a match starting
  // 2026-12-01T04:30Z is TODAY 09:30 PKT, never "Tomorrow 04:30".
  const day = pktDateString(d)
  const today = todayPktString()
  const tomorrow = pktDateString(new Date(Date.now() + 86_400_000))
  const time = pktTimeString(iso) ?? ''
  if (day === today) return `Today ${time}`
  if (day === tomorrow) return `Tomorrow ${time}`
  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    day: '2-digit',
    month: 'short',
  }).format(d)
  return `${datePart} ${time}`
}
