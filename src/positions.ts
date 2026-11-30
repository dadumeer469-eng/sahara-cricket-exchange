// Per-team / per-selection profit & loss (design-spec §7).
//
// SOURCE OF TRUTH: GET /exchange/positions (backend B-8) — computed
// server-side from open bookmaker bets (locked odds) + matched exchange
// pairs (at pair odds) + matched portions of offers. The UI consumes that
// endpoint whenever it responds; the client-side aggregation below is a
// STOPGAP ONLY (gap-analysis §13.2: a frontend computation from /bets +
// /exchange/my-offers is approximate — matched pairs can fill at the
// resting offer's odds, which the client cannot see — so stopgap figures
// must never be presented as exact server positions).
//
// Maths (§7.5), per open bet/pair, stake s at decimal odds o:
//   Back: wins +s*(o-1), loses -s
//   Lay:  wins -s*(o-1), loses +s
// Per-selection "if wins" = sum over all open bets on the market: bets ON
// that selection use their wins column; bets on OTHER selections use
// their loses column.

import type { Bet, CricketEvent, Offer } from './api'

export interface PositionSelection {
  selection: string
  /** Net result if this selection wins, whole rupees (may be negative). */
  ifWins: number
}

export interface PositionGroup {
  eventId: string
  eventLabel: string
  market: string
  selections: PositionSelection[]
  /** Count of open bets/offers feeding this group. */
  openBets: number
  /** Sum of stakes feeding this group. */
  totalStaked: number
  /** True when computed by the client stopgap (approximate), not the server. */
  stopgap: boolean
}

export function positionKey(eventId: string, market: string, selection: string): string {
  return `${eventId}|${market}|${selection}`
}

/** "Rs 1,250" / "+Rs 1,250" / "−Rs 340" / "Rs 0" — whole rupees, explicit sign. */
export function formatRs(n: number): string {
  const rounded = Math.sign(n) * Math.round(Math.abs(n))
  if (rounded === 0) return 'Rs 0'
  const sign = rounded > 0 ? '+' : '−'
  return `${sign}Rs ${Math.abs(rounded).toLocaleString('en-US')}`
}

/** Signed figure with colour class for rendering. */
export function plClass(n: number): 'profit' | 'loss' | 'zero' {
  const rounded = Math.sign(n) * Math.round(Math.abs(n))
  if (rounded > 0) return 'profit'
  if (rounded < 0) return 'loss'
  return 'zero'
}

/**
 * Slip preview figures (§7.2) for the bet being placed: what the user wins
 * if the chosen selection/outcome wins, and what they lose if it loses.
 * Fancy No/Yes are treated as backing that outcome at the scraped price
 * (the fancy price IS a decimal odd); a Lay inverts the two legs.
 */
export function slipFigures(
  side: 'back' | 'lay' | 'no' | 'yes',
  odds: number,
  stake: number,
): { winFig: number; loseFig: number } {
  if (side === 'lay') {
    return { winFig: -stake * (odds - 1), loseFig: stake }
  }
  return { winFig: stake * (odds - 1), loseFig: -stake }
}

// ---------- Server response parsing (tolerant — B-8 shape is still landing) ----------

interface RawPositionRow {
  eventId?: string
  event_id?: string
  eventLabel?: string
  event_label?: string
  market?: string
  selection?: string
  ifWins?: number
  if_wins?: number
  ifSelectionWins?: number
  openBets?: number
  totalStaked?: number
}

function rowIfWins(r: RawPositionRow): number | null {
  if (typeof r.ifWins === 'number') return r.ifWins
  if (typeof r.if_wins === 'number') return r.if_wins
  if (typeof r.ifSelectionWins === 'number') return r.ifSelectionWins
  return null
}

/**
 * Normalise GET /exchange/positions into PositionGroup[]. Accepts either
 * `{positions: [...]}` or a bare array; rows without a numeric ifWins are
 * dropped (never guessed). Returns null when the payload carries no usable
 * positions at all.
 */
export function parsePositionsResponse(
  data: unknown,
  events: CricketEvent[],
): PositionGroup[] | null {
  const rows: RawPositionRow[] = Array.isArray(data)
    ? (data as RawPositionRow[])
    : Array.isArray((data as { positions?: unknown } | null)?.positions)
      ? ((data as { positions: RawPositionRow[] }).positions)
      : []
  if (rows.length === 0) return []
  const byKey = new Map<string, PositionGroup>()
  const labelFor = (eventId: string): string => {
    const e = events.find((ev) => ev.id === eventId)
    return e ? `${e.home} vs ${e.away}` : eventId
  }
  for (const r of rows) {
    const eventId = r.eventId ?? r.event_id
    const market = r.market
    const selection = r.selection
    const ifWins = rowIfWins(r)
    if (!eventId || !market || !selection || ifWins === null) continue
    const key = `${eventId}|${market}`
    let g = byKey.get(key)
    if (!g) {
      g = {
        eventId,
        eventLabel: r.eventLabel ?? r.event_label ?? labelFor(eventId),
        market,
        selections: [],
        openBets: 0,
        totalStaked: 0,
        stopgap: false,
      }
      byKey.set(key, g)
    }
    g.selections.push({ selection, ifWins })
    g.openBets += typeof r.openBets === 'number' ? r.openBets : 0
    g.totalStaked += typeof r.totalStaked === 'number' ? r.totalStaked : 0
  }
  return [...byKey.values()]
}

// ---------- Client stopgap aggregation (approximate — see header) ----------

/**
 * STOPGAP ONLY: aggregate per-selection if-wins figures from the user's own
 * open bookmaker bets + matched exchange-offer portions. Matched portions
 * are valued at the offer's own odds (the true pair odds are server-only),
 * so these figures are approximate. Used ONLY while GET /exchange/positions
 * is unavailable (404); replaced by the server response the moment it lands.
 */
export function computeStopgapPositions(
  bets: Bet[],
  offers: Offer[],
  events: CricketEvent[],
): PositionGroup[] {
  // selection lists per (event, market): Match Winner from the event's
  // market; Fancy rows have Yes/No as their two outcomes.
  const selectionsFor = (eventId: string, market: string): string[] => {
    if (market === 'Fancy') return ['Yes', 'No']
    const e = events.find((ev) => ev.id === eventId)
    const mw = e?.markets?.find((m) => m.kind === 'matchWinner' || m.name === 'Match Winner')
    const names = (mw?.selections ?? []).map((s) => s.name).filter(Boolean)
    return names.length > 0 ? names : []
  }
  const labelFor = (eventId: string): string => {
    const e = events.find((ev) => ev.id === eventId)
    return e ? `${e.home} vs ${e.away}` : eventId
  }

  // For each (event, market): per-selection win-leg and lose-leg totals.
  interface Legs {
    winOn: Map<string, number>
    loseOn: Map<string, number>
    bets: number
    staked: number
  }
  const groups = new Map<string, Legs>()
  const groupFor = (eventId: string, market: string): Legs => {
    const key = `${eventId}|${market}`
    let g = groups.get(key)
    if (!g) {
      g = { winOn: new Map(), loseOn: new Map(), bets: 0, staked: 0 }
      groups.set(key, g)
    }
    return g
  }
  const addBet = (
    eventId: string,
    market: string,
    selection: string,
    winIfWins: number,
    loseIfWins: number,
    stake: number,
  ) => {
    const g = groupFor(eventId, market)
    g.winOn.set(selection, (g.winOn.get(selection) ?? 0) + winIfWins)
    g.loseOn.set(selection, (g.loseOn.get(selection) ?? 0) + loseIfWins)
    g.bets += 1
    g.staked += stake
  }

  for (const b of bets) {
    if (!b || b.status === 'settled' || b.status === 'cancelled' || b.status === 'void') continue
    const s = b.stake ?? 0
    const o = b.odds ?? 0
    if (!(s > 0) || !(o > 1)) continue
    // Bookmaker bets are back-only.
    addBet(b.event_id, b.market || 'Match Winner', b.selection, s * (o - 1), -s, s)
  }
  for (const o of offers) {
    if (!o || o.status === 'cancelled' || o.status === 'settled') continue
    const matched = typeof o.matched === 'number' ? o.matched : 0
    if (!(matched > 0)) continue // unmatched escrow is not a position
    const odds = o.odds ?? 0
    if (!(odds > 1)) continue
    const eventId = o.event_id ?? o.eventId ?? ''
    if (!eventId) continue
    if (o.side === 'back') {
      addBet(eventId, 'Match Winner', o.selection, matched * (odds - 1), -matched, matched)
    } else if (o.side === 'lay') {
      addBet(eventId, 'Match Winner', o.selection, -matched * (odds - 1), matched, matched)
    }
  }

  const out: PositionGroup[] = []
  for (const [key, g] of groups) {
    const [eventId, market] = key.split('|')
    const sels = selectionsFor(eventId, market)
    const allSels = new Set([...sels, ...g.winOn.keys(), ...g.loseOn.keys()])
    const selections: PositionSelection[] = []
    for (const sel of allSels) {
      let ifWins = 0
      for (const other of allSels) {
        if (other === sel) ifWins += g.winOn.get(other) ?? 0
        else ifWins += g.loseOn.get(other) ?? 0
      }
      selections.push({ selection: sel, ifWins })
    }
    out.push({
      eventId,
      eventLabel: labelFor(eventId),
      market,
      selections,
      openBets: g.bets,
      totalStaked: g.staked,
      stopgap: true,
    })
  }
  return out
}

/** Look up one selection's if-wins figure from a group list. */
export function findIfWins(
  groups: PositionGroup[] | null,
  eventId: string,
  market: string,
  selection: string,
): number | null {
  if (!groups) return null
  const g = groups.find((x) => x.eventId === eventId && x.market === market)
  if (!g) return null
  return g.selections.find((s) => s.selection === selection)?.ifWins ?? null
}
