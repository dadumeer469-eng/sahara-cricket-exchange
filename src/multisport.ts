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
}

/**
 * Merge Crex live events with the scraped feed. A cricket match present in
 * both shows ONCE (Crex event as the base, scraped item overlaid). Crex-only
 * and scraped-only rows keep their own sport section.
 */
export function mergeLiveRows(
  crexEvents: CricketEvent[] | null | undefined,
  liveItems: LiveAllItem[] | null | undefined,
): MergedRow[] {
  const rows: MergedRow[] = []
  const usedCrex = new Set<string>()
  const crexLive = (Array.isArray(crexEvents) ? crexEvents : []).filter(
    (e) => e && (e.live || e.status === 'live'),
  )
  const items = Array.isArray(liveItems) ? liveItems : []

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
      sport: normaliseSport(item.sport),
      home: match?.home ?? item.home,
      away: match?.away ?? item.away,
      title: item.title ?? null,
      league: item.league ?? match?.league ?? null,
      venue: item.venue ?? match?.venue ?? null,
      matchKey: item.matchKey,
      crexEvent: match ?? null,
      liveItem: item,
    })
  }
  for (const e of crexLive) {
    if (usedCrex.has(e.id)) continue
    rows.push({
      key: e.id,
      sport: normaliseSport(e.sport) === 'other' && e.sport ? normaliseSport(e.sport) : 'cricket',
      home: e.home,
      away: e.away,
      title: null,
      league: e.league ?? null,
      venue: e.venue ?? null,
      matchKey: null,
      crexEvent: e,
      liveItem: null,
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

/** Score from a Crex cricket event (innings array or plain string). */
export function scoreFromCrex(event: CricketEvent | null | undefined): ScoreDisplay | null {
  if (!event) return null
  const score = event.score
  if (!score) return null
  if (typeof score === 'string') {
    const trimmed = score.trim()
    if (!trimmed) return null
    return { lines: [trimmed], statusText: event.statusText ?? null }
  }
  if (!Array.isArray(score)) return null
  const lines: string[] = []
  for (const inn of score) {
    if (!inn || typeof inn !== 'object' || typeof inn.runs !== 'number') continue
    const label = (inn.team || '').trim()
    const wkts = typeof inn.wickets === 'number' ? `/${inn.wickets}` : ''
    const overs = inn.overs !== undefined && inn.overs !== '' ? ` (${inn.overs} ov)` : ''
    let line = `${label} ${inn.runs}${wkts}${overs}`.trim()
    if (typeof inn.wickets === 'number' && inn.wickets < 10) {
      line += ` · ${10 - inn.wickets} wkts left`
    }
    if (line) lines.push(line)
  }
  if (lines.length === 0) return null
  return { lines, statusText: event.statusText ?? null }
}

/**
 * The score for a merged row. Priority: (a) fresh scraped snapshot score,
 * (b) Crex score for cricket. Null when NEITHER source has a score — the
 * row then renders with NO score line (never an invented score).
 */
export function scoreForRow(row: MergedRow): ScoreDisplay | null {
  if (row.liveItem && isFreshLiveItem(row.liveItem) && row.liveItem.data) {
    const fromScraped = scoreFromScraped(row.liveItem.data, row.sport)
    if (fromScraped) return fromScraped
  }
  const fromCrex = scoreFromCrex(row.crexEvent)
  if (fromCrex) return fromCrex
  return null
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

/** Market route for a row: Crex rows keep their market route, scraped-only rows get the scraped route. */
export function marketLinkForRow(row: MergedRow): string {
  if (row.crexEvent) return `/sports/market/${encodeURIComponent(row.crexEvent.id)}`
  return `/market/scraped/${encodeURIComponent(row.matchKey ?? `${row.home}-vs-${row.away}`)}`
}
