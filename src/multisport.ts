// Multi-sport live feed (GET /sports/live-all) + merged live rows + score display.
//
// Pure helpers only — no React, no fetch — so they can be unit-tested with
// Node (scripts/test-multisport.mjs). The feed is the source of truth for
// which matches are live across sports; Crex (/sports/events) stays the
// source for cricket events. A match present in both shows ONCE.
//
// Score rule (never invent): a score line is shown only when a real source
// has one — (a) a FRESH scraped snapshot (ageSec <= 60), else (b) the Crex
// score for cricket. Wickets remaining = 10 - wickets fallen, cricket only,
// and only while wickets < 10 (an all-out innings has no wickets left to
// show). No-score rows render with NO score line at all.

import { normaliseTeamName, scrapedScoreLines } from './scraped.ts'
import { crexScoreLines } from './crexScore.ts'
import { isTodayPkt } from './pktDate.ts'
import type { ScrapedData, ScrapedScoreSide, ScrapedSelection } from './scraped.ts'
import type { CricketEvent } from './api.ts'

export type LiveSport = 'cricket' | 'football' | 'tennis' | 'other'

export const SPORT_ORDER: LiveSport[] = ['cricket', 'football', 'tennis', 'other']

export function normaliseSport(sport: string | null | undefined): LiveSport {
  const s = (sport || '').toLowerCase().trim()
  if (s === 'cricket' || s === 'football' || s === 'soccer' || s === 'tennis') {
    return s === 'soccer' ? 'football' : (s as LiveSport)
  }
  return 'other'
}

export function sportLabel(sport: LiveSport): string {
  switch (sport) {
    case 'cricket':
      return 'Cricket'
    case 'football':
      return 'Football'
    case 'tennis':
      return 'Tennis'
    default:
      return 'Other'
  }
}

export interface LiveAllMatchOdds {
  matched?: string | null
  matchedValue?: number | null
  selections?: ScrapedSelection[]
}

export interface LiveAllItem {
  matchKey: string
  home: string
  away: string
  title: string | null
  sport: string
  league: string | null
  venue: string | null
  receivedAt: string
  ageSec: number
  matchOdds: LiveAllMatchOdds | null
  data: ScrapedData | null
  // Listing-gate flags (backend B-6; optional — the frontend computes the
  // same gate from freshness + fancy rows when absent).
  hasFreshScraped?: boolean
  hasFancy?: boolean
}

/** Fresh = the scraper is currently pushing this match (same 60s rule as scraped.ts). */
export function isFreshLiveItem(item: LiveAllItem | null | undefined): boolean {
  if (!item) return false
  const age = item.ageSec
  return typeof age === 'number' && Number.isFinite(age) && age >= 0 && age <= 60
}

/** Group the feed by sport, in display order. Every returned row is kept —
// even mis-parsed ones land under 'Other'; nothing is hidden. */
export function groupLiveAll(items: LiveAllItem[] | null | undefined): Record<LiveSport, LiveAllItem[]> {
  const out: Record<LiveSport, LiveAllItem[]> = { cricket: [], football: [], tennis: [], other: [] }
  if (!Array.isArray(items)) return out
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    out[normaliseSport(item.sport)].push(item)
  }
  return out
}

// ---------- Merged live rows ----------

export interface MergedRow {
  /** Stable key for React + pins: Crex id when present, else 'scraped:<matchKey>'. */
  key: string
  sport: LiveSport
  home: string
  away: string
  title: string | null
  league: string | null
  venue: string | null
  matchKey: string | null
  crexEvent: CricketEvent | null
  liveItem: LiveAllItem | null
  /** True when the row's Crex event is live — the ONLY source of "live". */
  crexLive: boolean
}

/** True when a scraped feed item carries fancy rows (listing-gate input). */
export function hasFancyRows(item: LiveAllItem | null | undefined): boolean {
  if (!item) return false
  if (typeof item.hasFancy === 'boolean') return item.hasFancy
  const rows = item.data?.fancy
  return Array.isArray(rows) && rows.length > 0
}

// ---------- F/B/P listing gate (owner 1 Dec 08:07–08:10, FINAL) ----------

/**
 * The F/B/P gate: ONLY matches carrying F+B, or F+B+P, on the reference
 * site's Highlights list qualify. F-only, B-only, P-only and F+P (no B)
 * do NOT qualify — both F AND B must be present; P is optional.
 *
 * Contract (backend Slice 2, in parallel): GET /sports/events exposes
 * `marketFlags` ({fancy, bookmaker, premium, observed} or null when the
 * match was never observed) and `fbpQualified` (observed && fancy &&
 * bookmaker). The explicit boolean wins when present; otherwise the gate
 * is derived from marketFlags. Missing flags / null flags / unobserved →
 * unqualified (fail-closed): until the backend ships real flags, NO
 * match lists — that is the safe default, not a bug.
 */
export function isFbpQualified(
  event: Pick<CricketEvent, 'marketFlags' | 'fbpQualified'> | null | undefined,
): boolean {
  if (!event) return false
  if (typeof event.fbpQualified === 'boolean') return event.fbpQualified
  const f = event.marketFlags
  if (!f || typeof f !== 'object') return false
  return f.observed === true && f.fancy === true && f.bookmaker === true
}

/** A Crex event is listable as LIVE only when it is live AND F/B/P-qualified. */
export function isListableLive(event: CricketEvent | null | undefined): boolean {
  if (!event || event.synthetic) return false
  if (!(event.live || event.status === 'live')) return false
  return isFbpQualified(event)
}

/** Live events, F/B/P-qualified only, in feed order. */
export function filterLive(events: CricketEvent[] | null | undefined): CricketEvent[] {
  return (Array.isArray(events) ? events : []).filter(isListableLive)
}

/**
 * Whether a scraped snapshot may be APPLIED to this event's market page
 * and list rows (owner 1 Dec ~10:18: upcoming matches show scraped rates
 * too, not only live ones).
 *
 * Live OR upcoming, never finished, never synthetic. The freshness rule
 * (ageSec <= 60, pickScrapedSnapshot) still applies on top — this gate
 * only decides eligibility, never freshness. The LIVE badge is untouched
 * by this: it stays Crex-live-only (owner 1 Dec 06:05).
 *
 * The backend agrees: CBVS verifyOffer accepts status 'upcoming' OR
 * 'live' and requires the same fresh snapshot + exact price match, so an
 * upcoming offer placed at a fresh scraped price verifies exactly like a
 * live one. No offer/verification rule changes here or anywhere else.
 */
export function appliesScrapedRates(
  event: Pick<CricketEvent, 'synthetic' | 'live' | 'status'> | null | undefined,
): boolean {
  if (!event || event.synthetic) return false
  if (event.status === 'finished') return false
  return event.live === true || event.status === 'live' || event.status === 'upcoming'
}

/** Finished events starting today-PKT, F/B/P-qualified only (Results sections). */
export function filterFinishedToday(
  events: CricketEvent[] | null | undefined,
  now: Date = new Date(),
): CricketEvent[] {
  return (Array.isArray(events) ? events : []).filter(
    (e) => e && e.status === 'finished' && isTodayPkt(e.startTime, now) && isFbpQualified(e),
  )
}

/**
 * The listing gate for a merged live row (corrected 2026-12-01, owner:
 * "jo chal rahi hai wo chalti rahe"): a row passes when its Crex event
 * is live — regardless of start date, and regardless of whether a fresh
 * scraped snapshot exists — AND the event is F/B/P-qualified (owner
 * 1 Dec 08:07–08:10: only F+B / F+B+P matches list). Listing is NOT the
 * rates gate: scores come from Crex only (scoreForRow), odds only from a
 * fresh snapshot (oddsForRow), the market page shows the no-rates banner
 * when the scraper is down, and bet placement stays fail-closed on the
 * backend. Scraped-only rows (no Crex event) never pass.
 */
export function passesLiveGate(row: MergedRow): boolean {
  return Boolean(row.crexEvent && row.crexLive && isFbpQualified(row.crexEvent))
}

// ---------- Upcoming listing gate (owner 1 Dec 05:16, reaffirmed 06:06) ----------

/**
 * The listing gate for the Upcoming section, defined ONCE here so all
 * three list pages (Home / In-Play / Sports) can never drift apart:
 * an upcoming row is listed ONLY when its startTime falls on today's
 * Asia/Karachi calendar date AND it is F/B/P-qualified (owner 1 Dec
 * 08:07–08:10: only F+B / F+B+P matches list — an unflagged fixture such
 * as a Quaid-e-Azam Trophy match with no Highlights icons never lists,
 * even when it starts today). A live match is always listed (it is
 * playing today even when a multi-day Test started on an earlier date)
 * — but live rows are NOT upcoming, so they are excluded here and pass
 * through passesLiveGate instead.
 *
 * The backend applies the same gate in GET /sports/events, so in normal
 * operation the frontend receives only today-PKT upcoming rows. This
 * client-side enforcement is the second line of defence: a future
 * fixture (Tomorrow, Thu 04 Dec, Fri 05 Dec, …) can never slip into
 * Upcoming even if the backend ever returns one, or a stale cached page
 * serves old data. The 1 Dec 06:24 sighting of Dec-2/4/5 matches in
 * Upcoming came from a stale cached first-build bundle (10e5208, whose
 * Home filtered by status only, no date) — this helper + its regression
 * test lock the gate in one place so it can never regress per-page.
 */
export function isListableUpcoming(
  event: Pick<CricketEvent, 'status' | 'startTime' | 'marketFlags' | 'fbpQualified'> | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!event || event.status !== 'upcoming') return false
  if (!isFbpQualified(event)) return false
  return isTodayPkt(event.startTime, now)
}

/** Upcoming rows, today-PKT only AND F/B/P-qualified, earliest start first. */
export function filterUpcoming(
  events: CricketEvent[] | null | undefined,
  now: Date = new Date(),
): CricketEvent[] {
  return (Array.isArray(events) ? events : [])
    .filter((e) => isListableUpcoming(e, now))
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
}

/**
 * Merge Crex live events with the scraped feed. Cricket ONLY (F-1):
 * non-cricket feed items are dropped here — they never reach a list.
 * A cricket match present in both shows ONCE (Crex event as the base,
 * scraped item overlaid). Crex-only and scraped-only rows keep their own
 * identity; scraped-only rows are still merged (they are dropped later by
 * passesLiveGate — a row with no Crex event is never listed as live).
 */
export function mergeLiveRows(
  crexEvents: CricketEvent[] | null | undefined,
  liveItems: LiveAllItem[] | null | undefined,
): MergedRow[] {
  const rows: MergedRow[] = []
  const usedCrex = new Set<string>()
  const crexLive = (Array.isArray(crexEvents) ? crexEvents : []).filter(
    (e) => e && !e.synthetic && (e.live || e.status === 'live'),
  )
  const items = (Array.isArray(liveItems) ? liveItems : []).filter(
    (i) => i && typeof i === 'object' && normaliseSport(i.sport) === 'cricket',
  )

  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const h = normaliseTeamName(item.home || '')
    const a = normaliseTeamName(item.away || '')
    const match = h && a
      ? crexLive.find(
          (e) =>
            !usedCrex.has(e.id) &&
            ((normaliseTeamName(e.home) === h && normaliseTeamName(e.away) === a) ||
              (normaliseTeamName(e.home) === a && normaliseTeamName(e.away) === h)),
        )
      : undefined
    if (match) usedCrex.add(match.id)
    rows.push({
      key: match ? match.id : `scraped:${item.matchKey}`,
      sport: 'cricket',
      home: match?.home ?? item.home,
      away: match?.away ?? item.away,
      title: item.title ?? null,
      league: item.league ?? match?.league ?? null,
      venue: item.venue ?? match?.venue ?? null,
      matchKey: item.matchKey,
      crexEvent: match ?? null,
      liveItem: item,
      crexLive: match ? match.live || match.status === 'live' : false,
    })
  }
  for (const e of crexLive) {
    if (usedCrex.has(e.id)) continue
    rows.push({
      key: e.id,
      sport: 'cricket',
      home: e.home,
      away: e.away,
      title: null,
      league: e.league ?? null,
      venue: e.venue ?? null,
      matchKey: null,
      crexEvent: e,
      liveItem: null,
      crexLive: true,
    })
  }
  return rows
}

/** Live rows grouped by sport section, in display order, with counts. */
export function groupMergedRows(rows: MergedRow[]): Array<{ sport: LiveSport; rows: MergedRow[] }> {
  return SPORT_ORDER.map((sport) => ({
    sport,
    rows: rows.filter((r) => r.sport === sport),
  })).filter((g) => g.rows.length > 0)
}

// ---------- Score display ----------

export interface ScoreDisplay {
  /** Innings/score lines, e.g. ["ADKR 112/5 (16.0/20 ov) · 5 wkts left", ...]. */
  lines: string[]
  /** Status sentence from the source, e.g. "Abu Dhabi Knight Riders are 112 for 5…". */
  statusText: string | null
}

/** Wickets remaining in a cricket innings: 10 - fallen. Null when unknown. */
export function wicketsRemaining(wickets: number | null | undefined): number | null {
  if (typeof wickets !== 'number' || !Number.isFinite(wickets)) return null
  return Math.max(0, 10 - wickets)
}

function scrapedSideLine(side: ScrapedScoreSide | null | undefined, sport: LiveSport): string | null {
  if (!side || typeof side !== 'object' || typeof side.runs !== 'number') return null
  const label = (side.short || side.team || '').trim()
  const wkts = typeof side.wickets === 'number' ? `/${side.wickets}` : ''
  const overs =
    side.overs !== undefined && side.overs !== null && side.overs !== ''
      ? ` (${side.overs}${typeof side.oversTotal === 'number' ? `/${side.oversTotal}` : ''} ov)`
      : ''
  let line = `${label} ${side.runs}${wkts}${overs}`.trim()
  // Cricket only: wickets fallen AND wickets remaining, while any are left.
  if (sport === 'cricket' && typeof side.wickets === 'number' && side.wickets < 10) {
    line += ` · ${10 - side.wickets} wkts left`
  }
  return line
}

/** Score from a scraped snapshot's data.score. Null when it carries no score. */
export function scoreFromScraped(data: ScrapedData | null | undefined, sport: LiveSport): ScoreDisplay | null {
  if (!data) return null
  const parsed = scrapedScoreLines(data)
  if (!parsed) return null
  const score = data.score
  const lines: string[] = []
  if (score && typeof score === 'object') {
    for (const side of [score.home, score.away]) {
      const line = scrapedSideLine(side, sport)
      if (line) lines.push(line)
    }
  }
  if (lines.length === 0) return null
  return { lines, statusText: parsed.statusText }
}

/** Score from a Crex cricket event (object / innings array / plain string). */
export function scoreFromCrex(event: CricketEvent | null | undefined): ScoreDisplay | null {
  if (!event) return null
  const lines = crexScoreLines(event)
  if (lines.length === 0) return null
  return { lines, statusText: event.statusText ?? null }
}

/**
 * The score for a merged row. CREX ONLY (F-9 / split rule): the scraped
 * snapshot's score never drives score UI. Null when Crex has no score —
 * the row then renders with NO score line (never an invented score).
 */
export function scoreForRow(row: MergedRow): ScoreDisplay | null {
  return scoreFromCrex(row.crexEvent)
}

// ---------- Odds on a row ----------

/** Fresh Match Odds selections for a row (top-level matchOdds first, then data.matchOdds). */
export function oddsForRow(row: MergedRow): ScrapedSelection[] | null {
  if (!row.liveItem || !isFreshLiveItem(row.liveItem)) return null
  const top = row.liveItem.matchOdds?.selections
  if (Array.isArray(top) && top.length > 0) return top
  const nested = row.liveItem.data?.matchOdds?.selections
  if (Array.isArray(nested) && nested.length > 0) return nested
  return null
}

/** Market route for a row: Crex rows keep their market route. Scraped-only
 * rows have no market page anymore (the /market/scraped route was removed
 * with cricket-only, F-1) — they link back to In-Play. */
export function marketLinkForRow(row: MergedRow): string {
  if (row.crexEvent) return `/sports/market/${encodeURIComponent(row.crexEvent.id)}`
  return '/in-play'
}
