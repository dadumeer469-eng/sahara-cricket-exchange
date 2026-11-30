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
