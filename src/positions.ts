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
  /** Fancy only: the fancy row name this group belongs to (contract field
   * `selection`). One group per (event, market, row) — several fancy rows
   * must never collapse into one group. */
  selection?: string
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
  /** B-8 contract shape: one group row carries its selections nested. */
  selections?: Array<{ name?: string; selection?: string; ifWins?: number; if_wins?: number }>
  unmatchedEscrow?: number
  openPairs?: number
  openOffers?: number
}

function rowIfWins(r: RawPositionRow): number | null {
  if (typeof r.ifWins === 'number') return r.ifWins
  if (typeof r.if_wins === 'number') return r.if_wins
  if (typeof r.ifSelectionWins === 'number') return r.ifSelectionWins
  return null
}

/**
 * Normalise GET /exchange/positions into PositionGroup[]. Accepts the B-8
 * contract shape `{positions: [{eventId, market, selection?, selections:
 * [{name, ifWins}]}]}` (one group per event+market, + fancy row name) as
 * well as a bare array and the older flat row shape
 * `{eventId, market, selection, ifWins}`. Rows without a numeric ifWins
 * are dropped (never guessed). Returns null when the payload carries no
 * usable positions at all.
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
  const groupFor = (eventId: string, market: string, selection: string | undefined): PositionGroup => {
    const key = `${eventId}|${market}|${selection ?? ''}`
    let g = byKey.get(key)
    if (!g) {
      g = {
        eventId,
        eventLabel: labelFor(eventId),
        market,
        selection,
        selections: [],
        openBets: 0,
        totalStaked: 0,
        stopgap: false,
      }
      byKey.set(key, g)
    }
    return g
  }
  for (const r of rows) {
    const eventId = r.eventId ?? r.event_id
    const market = r.market
    if (!eventId || !market) continue
    // Nested contract shape: `selection` is the fancy ROW name and belongs
    // in the group key (one group per row). Flat shape: `selection` is the
    // per-selection name and belongs in the group's selections list.
    const groupSelection = Array.isArray(r.selections) ? r.selection : undefined
    const g = groupFor(eventId, market, groupSelection)
    if (g.eventLabel === eventId && (r.eventLabel ?? r.event_label)) {
      g.eventLabel = r.eventLabel ?? r.event_label ?? g.eventLabel
    }
    g.openBets += typeof r.openBets === 'number' ? r.openBets : 0
    g.totalStaked += typeof r.totalStaked === 'number' ? r.totalStaked : 0
    // Nested contract shape: selections[] carries the per-selection figures.
    if (Array.isArray(r.selections)) {
      for (const s of r.selections) {
        const name = s.name ?? s.selection
        const ifWins =
          typeof s.ifWins === 'number'
            ? s.ifWins
            : typeof s.if_wins === 'number'
              ? s.if_wins
              : null
        if (!name || ifWins === null) continue
        g.selections.push({ selection: name, ifWins })
      }
      continue
    }
    // Flat legacy shape: one row = one selection.
    const selection = r.selection
    const ifWins = rowIfWins(r)
    if (!selection || ifWins === null) continue
    g.selections.push({ selection, ifWins })
  }
  return [...byKey.values()].filter((g) => g.selections.length > 0)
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
    /** Fancy only: the row name — one group per row, never merged. */
    selection?: string
  }
  const groups = new Map<string, Legs>()
  const groupFor = (eventId: string, market: string, subKey = ''): Legs => {
    const key = `${eventId}|${market}|${subKey}`
    let g = groups.get(key)
    if (!g) {
      g = { winOn: new Map(), loseOn: new Map(), bets: 0, staked: 0, selection: subKey || undefined }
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
    subKey = '',
  ) => {
    const g = groupFor(eventId, market, subKey)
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
    const eventId = o.event_id ?? o.eventId ?? ''
    if (!eventId) continue
    if (o.side === 'yes' || o.side === 'no') {
      // Fancy offer (1:1 escrow): a "yes" is a bet ON "Yes" (+m if Yes
      // wins, −m if No wins); a "no" is a bet ON "No". Grouped per row
      // (o.selection is the row name) so rows never merge. Fancy prices
      // are run lines (1..1000) — a price of 1 is valid, so no
      // decimal-odds (> 1) gate applies here.
      const outcome = o.side === 'yes' ? 'Yes' : 'No'
      addBet(eventId, 'Fancy', outcome, matched, -matched, matched, o.selection)
    } else if (o.side === 'back') {
      if (!(odds > 1)) continue
      addBet(eventId, 'Match Winner', o.selection, matched * (odds - 1), -matched, matched)
    } else if (o.side === 'lay') {
      if (!(odds > 1)) continue
      addBet(eventId, 'Match Winner', o.selection, -matched * (odds - 1), matched, matched)
    }
  }

  const out: PositionGroup[] = []
  for (const [key, g] of groups) {
    const [eventId, market, ...rest] = key.split('|')
    const subKey = rest.join('|')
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
      selection: g.selection ?? (subKey || undefined),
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

/**
 * Fancy slip preview: the current position on one fancy ROW's outcome.
 * A fancy group is keyed by the row name (`group.selection`) and its
 * selections are the two outcomes, "Yes" / "No" — so the lookup is
 * (event, market 'Fancy', row name) then the outcome selection.
 */
export function findFancyIfWins(
  groups: PositionGroup[] | null,
  eventId: string,
  rowName: string,
  outcome: 'Yes' | 'No',
): number | null {
  if (!groups) return null
  const g = groups.find(
    (x) => x.eventId === eventId && x.market === 'Fancy' && x.selection === rowName,
  )
  if (!g) return null
  return g.selections.find((s) => s.selection === outcome)?.ifWins ?? null
}
