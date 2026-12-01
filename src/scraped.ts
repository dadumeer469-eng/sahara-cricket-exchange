// Scraped market snapshots from the Puppeteer scraper (owner's PC) via the
// Railway backend. Contract: ~/workspace/sahara-learning/SCRAPED_MARKET_SHAPE.md
// Pure helpers only — no React, no fetch — so they can be unit-tested with Node.
//
// Matching: the reference has no cbz-* ids, so a snapshot is matched to one
// of our events by team names (normalised). Freshness: the scraper pushes on
// change (<= every 2s), so a healthy snapshot is only seconds old. Older
// than SCRAPED_FRESH_MAX_AGE_SEC means the scraper is off — NO rates are
// shown at all (no-rate = no-show): empty cells + betting paused, never a
// model/fallback price (policy change, rebuild F-2).

export interface ScrapedOddsSide {
  price: number | null
  amount: string | null
}

export interface ScrapedSelection {
  team: string
  back: ScrapedOddsSide | null
  lay: ScrapedOddsSide | null
  suspended: boolean
  /**
   * True when the reference shows "Ball Running" for this selection (a ball
   * is in play — no bet while it runs). Backend B-4 / scraper emit this;
   * until they do, the field is absent and the UI treats a live selection
   * with both prices null (and not suspended) as non-tappable "—" — never
   * as "Ball Running".
   */
  ballRunning?: boolean
}

export interface ScrapedFancyRow {
  name: string
  no: ScrapedOddsSide | null
  yes: ScrapedOddsSide | null
  result: string | null
  suspended?: boolean
  ballRunning?: boolean
  /** Per-row stake-limit detail VERBATIM from the reference site
   * (scraper v1.2.6, owner 1 Dec 06:04), e.g. "Min/Max 1.00 / 1563.00".
   * Null when the page shows none — never invented. */
  minMax?: string | null
}

export interface ScrapedScoreSide {
  team: string
  short: string | null
  runs: number | null
  wickets: number | null
  overs: string | number | null
  oversTotal: number | null
}

export interface ScrapedWinProb {
  team: string
  pct: number
}

export interface ScrapedBallOver {
  over: number
  balls: string[]
}

export interface ScrapedData {
  source?: string
  matchKey?: string
  home?: string
  away?: string
  /** Sport tag from the scraper (e.g. "cricket") — may be absent. */
  sport?: string
  title?: string | null
  league?: string | null
  venue?: string | null
  score?: {
    home: ScrapedScoreSide | null
    away: ScrapedScoreSide | null
    statusText?: string | null
  } | null
  winProbability?: ScrapedWinProb[]
  ballByBall?: ScrapedBallOver[]
  matchOdds?: {
    matched?: string | null
    matchedValue?: number | null
    selections?: ScrapedSelection[]
  } | null
  bookmaker?: {
    title?: string | null
    selections?: ScrapedSelection[]
  } | null
  fancy?: ScrapedFancyRow[]
  sectionsFound?: Record<string, boolean>
  notes?: string[]
}

export interface ScrapedSnapshot {
  matchKey: string
  home: string
  away: string
  receivedAt: string
  ageSec: number
  data: ScrapedData
}

/** A snapshot older than this is stale — the scraper is off, show no rates. */
export const SCRAPED_FRESH_MAX_AGE_SEC = 60

/** Lowercase, strip punctuation, collapse spaces: "MI Emirates" -> "mi emirates".
 * Plus cross-source spellings of the SAME team (1 Dec 2026): the reference
 * site writes "W" where Crex writes "Women", and "Warriors" where Crex
 * writes "Warriorz". Without this, a fresh snapshot never matches its
 * event and the market page shows "no rates" for a match that HAS rates
 * (Melbourne Renegades W, Sharjah Warriorz — verified live 1 Dec).
 * Only whole tokens are mapped, so distinct teams never merge. */
export function normaliseTeamName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\bwomen\b/g, 'w')
    .replace(/\bwoman\b/g, 'w')
    .replace(/\bwarriorz\b/g, 'warriors')
}

function slugTeam(name: string): string {
  return normaliseTeamName(name).replace(/ /g, '-')
}

/** "abu-dhabi-knight-riders-vs-mi-emirates" — the same slug on both sides. */
export function matchKeyFor(home: string, away: string): string {
  return `${slugTeam(home)}-vs-${slugTeam(away)}`
}

export function isFreshSnapshot(snap: ScrapedSnapshot | null | undefined): boolean {
  if (!snap) return false
  const age = snap.ageSec
  return typeof age === 'number' && Number.isFinite(age) && age >= 0 && age <= SCRAPED_FRESH_MAX_AGE_SEC
}

/** Find a snapshot for this event by team names (either order) or by matchKey. */
export function findSnapshotForEvent(
  snapshots: ScrapedSnapshot[] | null | undefined,
  home: string,
  away: string,
): ScrapedSnapshot | null {
  if (!Array.isArray(snapshots) || snapshots.length === 0) return null
  const h = normaliseTeamName(home)
  const a = normaliseTeamName(away)
  const key = matchKeyFor(home, away)
  for (const snap of snapshots) {
    if (!snap || typeof snap !== 'object') continue
    if (typeof snap.matchKey === 'string' && snap.matchKey === key) return snap
    const sh = typeof snap.home === 'string' ? normaliseTeamName(snap.home) : ''
    const sa = typeof snap.away === 'string' ? normaliseTeamName(snap.away) : ''
    if (!sh || !sa) continue
    if ((sh === h && sa === a) || (sh === a && sa === h)) return snap
  }
  return null
}

/** The snapshot to display for this event, or null when none / stale / unusable. */
export function pickScrapedSnapshot(
  snapshots: ScrapedSnapshot[] | null | undefined,
  home: string,
  away: string,
): ScrapedSnapshot | null {
  const snap = findSnapshotForEvent(snapshots, home, away)
  if (!snap || !isFreshSnapshot(snap)) return null
  if (!snap.data || typeof snap.data !== 'object') return null
  return snap
}

// ---------- Display mapping (never throws on a missing section) ----------

export interface ScrapedScoreLines {
  innings: string[]
  statusText: string | null
}

/** One score side formatted exactly as the reference header shows it:
 * "ADKR 112/5 (16.0/20 ov)". Null when the side carries no score. */
export function scrapedSideLine(side: ScrapedScoreSide | null | undefined): string | null {
  if (!side || typeof side !== 'object' || typeof side.runs !== 'number') return null
  const label = side.short || side.team || ''
  const wkts = typeof side.wickets === 'number' ? `/${side.wickets}` : ''
  const overs =
    side.overs !== undefined && side.overs !== null && side.overs !== ''
      ? ` (${side.overs}${typeof side.oversTotal === 'number' ? `/${side.oversTotal}` : ''} ov)`
      : ''
  return `${label} ${side.runs}${wkts}${overs}`.trim()
}

/** "ADKR 112/5 (16.0/20 ov)" lines + the status sentence, or null when unparsable. */
export function scrapedScoreLines(data: ScrapedData | null | undefined): ScrapedScoreLines | null {
  const score = data?.score
  if (!score || typeof score !== 'object') return null
  const innings: string[] = []
  for (const side of [score.home, score.away]) {
    const line = scrapedSideLine(side)
    if (line) innings.push(line)
  }
  if (innings.length === 0) return null
  return { innings, statusText: score.statusText ?? null }
}

export interface ScrapedBattingSide {
  batting: ScrapedScoreSide
  other: ScrapedScoreSide | null
}

/**
 * The batting side from a scraped snapshot, or null when it cannot be
 * identified — never guessed.
 *
 * DATA SOURCE RULE (owner 1 Dec 11:25): scores come from the reference
 * site, never Crex. The reference page names the batting team in its
 * status sentence ("Abu Dhabi Knight Riders are 112 for 5, from 16.0
 * overs") — the scraper parses that sentence with the same pattern and
 * ships it as score.statusText, so the batting side is identified by
 * matching the sentence's team name (normalised) against the two score
 * sides. No sentence, or no name match, means null: the card then shows
 * both innings lines with no batting emphasis and no CRR.
 */
export function scrapedBattingSide(data: ScrapedData | null | undefined): ScrapedBattingSide | null {
  const score = data?.score
  if (!score || typeof score !== 'object') return null
  const sentence = typeof score.statusText === 'string' ? score.statusText : ''
  const m = /^(.+?)\s+are\s+(\d+)\s+for\s+(\d+),?\s+from\s+([\d.]+)\s+overs/i.exec(sentence.trim())
  if (!m) return null
  const battingName = normaliseTeamName(m[1])
  if (!battingName) return null
  const sides = [score.home, score.away].filter(
    (s): s is ScrapedScoreSide => !!s && typeof s === 'object' && typeof s.runs === 'number',
  )
  const batting = sides.find((s) => normaliseTeamName(s.team) === battingName) ?? null
  if (!batting) return null
  const other = sides.find((s) => s !== batting) ?? null
  return { batting, other }
}

/** Decimal overs: cricket "16.3" means 16 overs + 3 balls = 16.5 overs. */
function decimalOvers(overs: string | number | null | undefined): number | null {
  if (overs === null || overs === undefined || overs === '') return null
  const n = typeof overs === 'number' ? overs : Number(overs)
  if (!Number.isFinite(n) || n < 0) return null
  const whole = Math.floor(n)
  const balls = Math.round((n - whole) * 10)
  if (balls < 0 || balls > 5) return null
  return whole + balls / 6
}

/**
 * Current run rate from the scraped batting side's runs/overs — pure
 * arithmetic on reference-site data (same rule as above). Null when the
 * batting side is unknown or no balls have been bowled yet.
 */
export function scrapedCurrentRunRate(data: ScrapedData | null | undefined): number | null {
  const found = scrapedBattingSide(data)
  if (!found) return null
  // runs is typed number | null; the batting-side finder only returns
  // sides with numeric runs, but narrow here so tsc sees it too.
  const runs = found.batting.runs
  if (typeof runs !== 'number') return null
  const decOvers = decimalOvers(found.batting.overs)
  if (decOvers === null || decOvers <= 0) return null
  const crr = runs / decOvers
  return Number.isFinite(crr) ? Math.round(crr * 100) / 100 : null
}

export interface ScrapedOdds {
  matched: string | null
  selections: ScrapedSelection[]
}

/** Match Odds section, or null when the scraper found no selections. */
export function scrapedMatchOdds(data: ScrapedData | null | undefined): ScrapedOdds | null {
  const sels = data?.matchOdds?.selections
  if (!Array.isArray(sels)) return null
  const selections = sels.filter(
    (s): s is ScrapedSelection => !!s && typeof s === 'object' && typeof s.team === 'string',
  )
  if (selections.length === 0) return null
  return { matched: data?.matchOdds?.matched ?? null, selections }
}

/** Bookmaker section, or null when the scraper found no selections. */
export function scrapedBookmaker(data: ScrapedData | null | undefined): ScrapedOdds | null {
  const sels = data?.bookmaker?.selections
  if (!Array.isArray(sels)) return null
  const selections = sels.filter(
    (s): s is ScrapedSelection => !!s && typeof s === 'object' && typeof s.team === 'string',
  )
  if (selections.length === 0) return null
  return { matched: null, selections }
}

/**
 * Fresh Match Odds for an event, or null when there is no fresh snapshot
 * (ageSec <= 60) or it carries no Match Odds selections.
 *
 * Status-agnostic ON PURPOSE (owner 1 Dec ~10:18): upcoming matches show
 * their scraped rates exactly like live ones — the same freshness rule,
 * the same no-rate = no-show rule. The LIVE badge is a separate concern
 * (Crex-live only) and is never implied by a non-null return here.
 */
export function freshMatchOddsForEvent(
  snapshots: ScrapedSnapshot[] | null | undefined,
  home: string,
  away: string,
): ScrapedOdds | null {
  const snap = pickScrapedSnapshot(snapshots, home, away)
  if (!snap) return null
  return scrapedMatchOdds(snap.data)
}

// ---------- Fancy Bet (one display shape for model + scraped rows) ----------

export type FancyCat = 'Popular' | 'Match' | 'Innings' | 'Over' | 'Batsman'

export interface FancyDisplayRow {
  /** Position of this row in the RETURNED (filtered) array — the slip
   * identity is (rowIndex, side), and Market.tsx resolves it as
   * `scrapedFancyRows(data)[rowIndex]`, so the index MUST be the
   * filtered position, not the raw snapshot position: rows dropped by
   * the time/date guard (or as malformed) shift every later row.
   * NEVER the row name alone: the live scraper names every NZ vs India
   * fancy row literally "Ball Running", so a name lookup resolves to
   * the wrong row. */
  index: number
  name: string
  line?: number
  no: { price: number; amount: string | null } | null
  yes: { price: number; amount: string | null } | null
  /** Full result text without the "Result: " prefix, e.g. "Over 1.5 (actual 3)". */
  result: string | null
  settled: boolean
  category: FancyCat
  suspended: boolean
  ballRunning: boolean
  /** Verbatim Min/Max detail from the snapshot (null when absent). */
  minMax: string | null
}

/** Same categories the model markets use, by name — "20 Over ADKR" -> Over. */
export function fancyCategoryForName(name: string): FancyCat {
  const n = (name || '').toLowerCase()
  // "Current Over Runs (Over 15)" (model) and "20 Over ADKR" / "16.3 Over ADKR"
  // / "18th Over Runs Only ADKR" (scraped) are all over-run markets.
  if (
    n.includes('over runs') ||
    /^\d+(\.\d+)?\s+over\b/.test(n) ||
    /\b\d+(st|nd|rd|th)\s+over\b/.test(n)
  )
    return 'Over'
  if (n.includes('innings total')) return 'Innings'
  if (n.includes('fall of') || n.includes('wicket')) return 'Match'
  if (n.includes('batsman')) return 'Batsman'
  return 'Popular'
}

function scrapedSideToDisplay(side: ScrapedOddsSide | null | undefined): FancyDisplayRow['no'] {
  if (!side || typeof side !== 'object' || typeof side.price !== 'number') return null
  return { price: side.price, amount: side.amount ?? null }
}

/**
 * True when a scraped fancy "name" is only a time or a date — e.g. "13:30",
 * "13:30:00", "1:30 PM", "Tomorrow 13:45", "Today 09:30", "01 Dec",
 * "Dec 1", "01/12/2026". The reference site's lottery / fixtures area
 * carries time-labelled entries; the scraper (pre-v1.2.8) read them as
 * fancy rows on stopped/empty market pages — live NZ vs India carried
 * five rows named only with times ("13:30", "13:40", "18:00", "20:00",
 * "Tomorrow 13:45"), the IDENTICAL five on four other stopped pages,
 * while the reference site has no such fancy at all (owner 1 Dec 07:18:
 * wrong fancy = wrong bets = big loss — this must never happen again).
 * Such a name is never a market: the row is dropped here, so it is never
 * rendered, never appears under any tab (All included), and can never be
 * tapped into a bet slip. Real market names always carry market words
 * ("20 Over ADKR", "1st Wkt SA Adv", "16.3 Over ADKR") and never start
 * with a time or a day word — none of them matches this test.
 */
export function isTimeOrDateName(name: string): boolean {
  const n = (name || '').trim().toLowerCase()
  if (!n) return false
  // Pure time, with optional seconds / am-pm: "13:30", "13:30:00", "1:30 pm".
  if (/^\d{1,2}:\d{2}(:\d{2})?(\s*[ap]\.?m\.?)?$/.test(n)) return true
  // Day word first: "tomorrow 13:45", "today 09:30", "yesterday".
  if (/^(today|tomorrow|yesterday)\b/.test(n)) return true
  // Time first: "13:30 Karachi Region Blues" is a fixture label, not a market.
  if (/^\d{1,2}:\d{2}\b/.test(n)) return true
  // Dates: "01 dec", "dec 1", "01/12/2026", "2026-12-01".
  if (/^\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/.test(n)) return true
  if (/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2}\b/.test(n)) return true
  if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(n)) return true
  if (/^\d{4}-\d{2}-\d{2}$/.test(n)) return true
  return false
}

/** Every scraped fancy row, in page order. Settled rows keep their result.
 * Time/date-named rows are DROPPED (isTimeOrDateName) — they are lottery /
 * fixture labels, never markets. `index` is the position in THIS returned
 * array (what the slip resolves), not the raw snapshot position. */
export function scrapedFancyRows(data: ScrapedData | null | undefined): FancyDisplayRow[] {
  const rows = data?.fancy
  if (!Array.isArray(rows)) return []
  const out: FancyDisplayRow[] = []
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!row || typeof row !== 'object' || typeof row.name !== 'string') continue
    if (isTimeOrDateName(row.name)) continue
    out.push({
      index: out.length,
      name: row.name,
      no: scrapedSideToDisplay(row.no),
      yes: scrapedSideToDisplay(row.yes),
      result: typeof row.result === 'string' ? row.result : null,
      settled: typeof row.result === 'string' && row.result.length > 0,
      category: fancyCategoryForName(row.name),
      suspended: row.suspended === true,
      ballRunning: row.ballRunning === true,
      minMax: typeof row.minMax === 'string' ? row.minMax : null,
    })
  }
  return out
}

/**
 * True when a fancy row's scraped "name" is not a market name at all but
 * the reference site's overlay/state text, mis-parsed as the row name by
 * the scraper (live NZ vs India snapshot: all 9 rows are named exactly
 * "Ball Running", while carrying distinct live No/Yes prices). Such a name
 * must never be presented as the market's name — and must never be replaced
 * by an invented one either (the owner rejected positional "Fancy 1..9"
 * labels). Real names appear verbatim the moment the parser is fixed.
 */
export function isOverlayRowName(name: string): boolean {
  const n = (name || '').trim().toLowerCase()
  return n === 'ball running' || n === 'suspend' || n === 'suspended'
}

/**
 * Honest display label for a fancy row: the scraped name VERBATIM when it
 * is a real market name; EMPTY when the name is overlay text (no fake name
 * line — the row shows its real No/Yes prices with a blank name cell).
 * The raw name is still what the offer payload sends (the backend
 * validates by name), so display label and payload selection are
 * deliberately different for these rows.
 */
export function fancyDisplayName(row: FancyDisplayRow): string {
  return isOverlayRowName(row.name) ? '' : row.name
}

export type FancyFilterTab = 'All' | 'Fancy' | 'Ball by Ball' | 'Khadda' | 'Lottery' | 'Odd-Even'

/**
 * Which fancy filter tab(s) a scraped row belongs to, matched on the row
 * name, case-insensitive (design-spec §3.7). A row matches at most one
 * named tab; rows matching none appear under `All` only.
 *   Ball by Ball — name contains "ball by ball"
 *   Khadda       — name contains "khadda"
 *   Lottery      — name contains "lottery"
 *   Odd-Even     — name contains "odd even" / "odd-even"
 *   Fancy        — session / over-run rows (over-run, innings-total, session)
 */
export function fancyFilterForName(name: string): FancyFilterTab | null {
  const n = (name || '').toLowerCase()
  if (n.includes('ball by ball') || n.includes('ball-by-ball')) return 'Ball by Ball'
  if (n.includes('khadda')) return 'Khadda'
  if (n.includes('lottery')) return 'Lottery'
  if (/odd[\s-]*even/.test(n)) return 'Odd-Even'
  if (
    n.includes('session') ||
    n.includes('over runs') ||
    /^\d+(\.\d+)?\s+over\b/.test(n) ||
    /\b\d+(st|nd|rd|th)\s+over\b/.test(n) ||
    n.includes('innings total')
  )
    return 'Fancy'
  return null
}

/** Rows visible under a filter tab (design-spec §3.7). */
export function fancyRowsForTab(rows: FancyDisplayRow[], tab: FancyFilterTab): FancyDisplayRow[] {
  if (tab === 'All') return rows
  return rows.filter((r) => fancyFilterForName(r.name) === tab)
}

// ---------- Small display helpers ----------

/** 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 4 -> "4th", 11 -> "11th", 16 -> "16th". */
export function ordinal(n: number): string {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`
  const mod10 = n % 10
  if (mod10 === 1) return `${n}st`
  if (mod10 === 2) return `${n}nd`
  if (mod10 === 3) return `${n}rd`
  return `${n}th`
}

/** Ball chip class: "4" -> four (green), "6" -> six (orange), "W" -> wicket (red). */
export function ballClass(ball: string): string {
  const b = (ball || '').trim().toLowerCase()
  if (b === '4') return 'four'
  if (b === '6') return 'six'
  if (b === 'w') return 'wicket'
  if (b === 'wd' || b === 'nb') return 'extra'
  return ''
}
