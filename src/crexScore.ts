// Crex-only score-card data, derived from the live Crex event payload.
//
// Source rule (design-spec §0.1/§6, gap-analysis §14): EVERY value here
// traces to a live Crex response for the match, or to pure arithmetic on
// live Crex fields (CRR, target/equation, day number, over number — see
// gap §Y.2: derived arithmetic on live data is permitted, invented inputs
// are not). The flag image URL is never built here from a guess: the
// batting side's Crex team f_key arrives via the backend
// (homeFlagKey/awayFlagKey, live top-matches data) and is passed through
// as battingFlagKey; the ScoreCard builds the image from Crex's own CDN
// pattern, or shows no flag when the key is absent. The gold "Ball" label
// is not provided by Crex and stays absent. Batsmen, bowler,
// ball-by-ball, session and overs-left-today arrive via `liveDetail`
// (backend slice 3, SV3) and are passed through verbatim, never derived.
//
// The backend exposes these as top-level event fields (B-9 + slice 3: crr,
// target/needsRuns, dayNumber, inningsLabel, overNumber, homeShort,
// awayShort, innings[], liveDetail). When present, the backend value wins;
// otherwise this module derives the same figures from the score payload,
// so the card works before a field lands. The two paths must agree — they
// are the same maths.

import type {
  CricketEvent,
  CrexLiveDetail,
  CrexScoreInningsEntry,
  CrexScoreObject,
  ScoreInnings,
} from './api.ts'
import { pktDayDiff } from './pktDate.ts'
import { ordinal } from './scraped.ts'

export type CrexMatchState =
  | 'not-started'
  | 'live'
  | 'innings-break'
  | 'finished'
  | 'abandoned'

export interface CrexScoreCardData {
  /** Full team name of the batting side, verbatim from Crex. */
  battingName: string | null
  /** Short code ONLY when the backend provides one — never guessed locally. */
  battingCode: string | null
  /** Crex team f_key of the batting side (backend homeFlagKey/awayFlagKey),
   * or null — the ScoreCard builds the flag image from it, or shows no
   * flag when absent. Passed through from the live event, never guessed. */
  battingFlagKey: string | null
  /** "1st Inn" / "2nd Inn" for the batting side, or null. */
  inningsLabel: string | null
  runs: number | null
  wickets: number | null
  /** Overs as Crex reports them, e.g. "62.2". */
  overs: string | null
  allOut: boolean
  /** Current run rate, runs / decimal overs, or null. */
  crr: number | null
  /** Test day number (Day 5), from start date + today. Null for non-Tests. */
  dayNumber: number | null
  /** Runs still needed to win, or null when Crex reports no target. */
  needsRuns: number | null
  /** "India needs 270 runs to win" — full team name verbatim + live figure. */
  needsText: string | null
  /** Current over number (balls bowled / 6 + 1), or null. */
  overNumber: number | null
  /** Every innings in the match, in order, e.g. "NZ 356/10 (116.3) 1st Inn"
   * — backend `innings[]` (slice 3) when present, else derived from the
   * score payload. Short code verbatim from the backend when it ships one,
   * else the full team name; "dec" when declared. The card must show ALL
   * innings, not only the batting side's. */
  allInningsText: string[] | null
  /** Crex status/result text verbatim ("Stumps", "IND won by 6 wkts"). */
  statusText: string | null
  /** Live detail passthrough (slice 3): batsmen, bowler, ball-by-ball,
   * session, overs left today. Null when the match is not live. */
  liveDetail: CrexLiveDetail | null
  state: CrexMatchState
}

/** Decimal overs: cricket "62.2" means 62 overs + 2 balls = 62.333 overs. */
export function decimalOvers(overs: string | number | null | undefined): number | null {
  if (overs === null || overs === undefined || overs === '') return null
  const n = typeof overs === 'number' ? overs : Number(overs)
  if (!Number.isFinite(n) || n < 0) return null
  const whole = Math.floor(n)
  const balls = Math.round((n - whole) * 10)
  if (balls < 0 || balls > 5) return null
  return whole + balls / 6
}

/** Balls bowled in the current innings, from a cricket overs figure. */
export function ballsFromOvers(overs: string | number | null | undefined): number | null {
  if (overs === null || overs === undefined || overs === '') return null
  const n = typeof overs === 'number' ? overs : Number(overs)
  if (!Number.isFinite(n) || n < 0) return null
  const whole = Math.floor(n)
  const balls = Math.round((n - whole) * 10)
  if (balls < 0 || balls > 5) return null
  return whole * 6 + balls
}

interface InningsEntry extends CrexScoreInningsEntry {}

function isCrexScoreObject(score: unknown): score is CrexScoreObject {
  return (
    !!score &&
    typeof score === 'object' &&
    !Array.isArray(score) &&
    (Array.isArray((score as CrexScoreObject).team1) || Array.isArray((score as CrexScoreObject).team2))
  )
}

function fmtInningsLine(teamName: string, e: InningsEntry): string {
  const wkts = typeof e.wickets === 'number' ? `/${e.wickets}` : ''
  const overs = e.overs !== undefined && e.overs !== '' ? ` (${e.overs} ov)` : ''
  return `${teamName} ${e.runs}${wkts}${overs}`.trim()
}

function shortCodeFor(event: CricketEvent, teamName: string): string | null {
  // Slice 3: `innings[]` carries the real teamShort per innings.
  const inn = (event.innings ?? []).find((i) => i.team === teamName)
  if (inn && inn.teamShort) return inn.teamShort
  if (event.homeShort && teamName === event.home) return event.homeShort
  if (event.awayShort && teamName === event.away) return event.awayShort
  return null
}

/**
 * Build the score-card data for an event. Returns null only when the event
 * carries no usable Crex score at all (match not started, no innings yet) —
 * the card then renders teams + start time + venue only (§6.6).
 */
export function crexScoreCard(event: CricketEvent): CrexScoreCardData | null {
  const isLive = event.live || event.status === 'live'
  const isFinished = event.status === 'finished'
  const state: CrexMatchState = isFinished
    ? 'finished'
    : isLive
      ? 'live'
      : event.status === 'upcoming'
        ? 'not-started'
        : 'not-started'
  const statusText = event.statusText ?? event.result?.toString() ?? null

  // Backend-provided fields (B-9) win over derivation when present.
  const backend = {
    crr: typeof event.crr === 'number' ? event.crr : null,
    needsRuns: typeof event.needsRuns === 'number' ? event.needsRuns : null,
    dayNumber: typeof event.dayNumber === 'number' ? event.dayNumber : null,
    inningsLabel: typeof event.inningsLabel === 'string' ? event.inningsLabel : null,
    overNumber: typeof event.overNumber === 'number' ? event.overNumber : null,
  }

  const score = event.score
  if (!isCrexScoreObject(score)) {
    // No structured Crex innings data (not started, or legacy shape):
    // no score figures at all — never fall back to any other source.
    return {
      battingName: null,
      battingCode: null,
      battingFlagKey: null,
      inningsLabel: null,
      runs: null,
      wickets: null,
      overs: null,
      allOut: false,
      crr: null,
      dayNumber: null,
      needsRuns: null,
      needsText: null,
      overNumber: null,
      allInningsText: null,
      statusText,
      liveDetail: event.liveDetail ?? null,
      state,
    }
  }

  const homeInns = score.team1 ?? []
  const awayInns = score.team2 ?? []
  const battingTeam = score.battingTeam ?? null
  const battingIsHome = battingTeam !== null && battingTeam === event.home
  const battingIsAway = battingTeam !== null && battingTeam === event.away
  const battingInns = battingIsHome ? homeInns : battingIsAway ? awayInns : null
  const fieldingInns = battingIsHome ? awayInns : battingIsAway ? homeInns : null
  if (!battingInns || battingInns.length === 0) return null

  const current = battingInns[battingInns.length - 1]
  const inningsCount = battingInns.length
  const inningsLabel =
    backend.inningsLabel ?? (inningsCount === 1 ? '1st Inn' : inningsCount === 2 ? '2nd Inn' : null)
  const oversStr = current.overs !== undefined && current.overs !== '' ? String(current.overs) : null
  const decOvers = decimalOvers(current.overs)
  const crr =
    backend.crr ?? (decOvers !== null && decOvers > 0 ? current.runs / decOvers : null)
  const balls = ballsFromOvers(current.overs)
  const overNumber = backend.overNumber ?? (balls !== null ? Math.floor(balls / 6) + 1 : null)
  const allOut = typeof current.wickets === 'number' && current.wickets >= 10

  // Day number for Tests: match start PKT date -> today PKT date, + 1.
  const isTest = (event.matchFormat ?? '').toUpperCase().includes('TEST')
  const dayNumber =
    backend.dayNumber ?? (isTest && event.startTime ? pktDayDiff(event.startTime) + 1 : null)

  // Target / needs-to-win: only when the batting side is in its 2nd
  // innings and both first innings exist.
  //   Test: target = (opponent's total across both innings) - (own 1st inns) + 1
  //   Limited overs: target = opponent's 1st inns total + 1
  let needsRuns: number | null = backend.needsRuns
  if (needsRuns === null && inningsCount === 2 && fieldingInns && fieldingInns.length >= 1) {
    const ownFirst = battingInns[0].runs
    const oppFirst = fieldingInns[0].runs
    if (typeof ownFirst === 'number' && typeof oppFirst === 'number') {
      if (isTest && fieldingInns.length >= 2) {
        const target = oppFirst + fieldingInns[1].runs - ownFirst + 1
        needsRuns = target - current.runs
      } else if (!isTest) {
        needsRuns = oppFirst + 1 - current.runs
      }
    }
  }
  const needsText =
    needsRuns !== null && battingTeam
      ? `${battingTeam} needs ${needsRuns} runs to win`
      : null

  // ALL innings, in innings order — both teams, every innings. Slice 3:
  // the backend `innings[]` array is authoritative when present (it carries
  // the real teamShort and the backend's own "1st Inn"/"2nd Inn" label per
  // team); otherwise derive the same lines from the score payload.
  // Declared innings are marked "dec".
  let allInningsText: string[] | null = null
  if (event.innings && event.innings.length > 0) {
    allInningsText = event.innings.map((inn) => {
      const label = inn.teamShort || inn.team
      const wkts = typeof inn.wickets === 'number' ? `/${inn.wickets}` : ''
      const overs = inn.overs !== undefined && inn.overs !== '' ? ` (${inn.overs})` : ''
      const innLabel = inn.label ? ` ${inn.label}` : ''
      const dec = inn.isDeclared ? ' dec' : ''
      return `${label} ${inn.runs}${wkts}${overs}${innLabel}${dec}`.trim()
    })
  } else {
    const inningsEntries: Array<{ team: string; e: InningsEntry }> = []
    for (const [name, inns] of [
      [event.home, homeInns],
      [event.away, awayInns],
    ] as Array<[string, InningsEntry[]]>) {
      for (const e of inns) inningsEntries.push({ team: name, e })
    }
    inningsEntries.sort(
      (a, b) => (a.e.inningsId ?? 0) - (b.e.inningsId ?? 0),
    )
    allInningsText =
      inningsEntries.length > 0
        ? inningsEntries.map(({ team, e }) => {
            const ord =
              typeof e.inningsId === 'number' && e.inningsId >= 1
                ? ordinal(e.inningsId)
                : null
            const label = shortCodeFor(event, team) ?? team
            const dec = e.isDeclared ? ' dec' : ''
            return `${ord ? `${ord} Inn: ` : ''}${fmtInningsLine(label, e)}${dec}`
          })
        : null
  }

  return {
    battingName: battingTeam,
    battingCode: battingTeam ? shortCodeFor(event, battingTeam) : null,
    battingFlagKey: battingIsHome
      ? (event.homeFlagKey ?? null)
      : battingIsAway
        ? (event.awayFlagKey ?? null)
        : null,
    inningsLabel,
    runs: current.runs,
    wickets: typeof current.wickets === 'number' ? current.wickets : null,
    overs: oversStr,
    allOut,
    crr: crr !== null && Number.isFinite(crr) ? Math.round(crr * 100) / 100 : null,
    dayNumber: dayNumber !== null && dayNumber >= 1 ? dayNumber : null,
    needsRuns,
    needsText,
    overNumber,
    allInningsText,
    statusText,
    liveDetail: event.liveDetail ?? null,
    state,
  }
}

/**
 * Crex score lines for list rows (§6.7): "India 149-1 (64 ov) • New
 * Zealand 356-10 (116.3 ov)" — Crex only, team names verbatim.
 */
export function crexScoreLines(event: CricketEvent): string[] {
  const score = event.score
  if (!score) return []
  if (typeof score === 'string') return score.trim() ? [score.trim()] : []
  if (Array.isArray(score)) {
    const lines: string[] = []
    for (const inn of score as ScoreInnings[]) {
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
    return lines
  }
  if (isCrexScoreObject(score)) {
    const lines: string[] = []
    const homeInns = score.team1 ?? []
    const awayInns = score.team2 ?? []
    const battingTeam = score.battingTeam ?? null
    for (const [name, inns] of [
      [event.home, homeInns],
      [event.away, awayInns],
    ] as Array<[string, InningsEntry[]]>) {
      inns.forEach((e, idx) => {
        let line = fmtInningsLine(name, e)
        // Wickets remaining — derived arithmetic on live data, shown only
        // for the batting side's CURRENT innings while wickets remain.
        const isCurrent = battingTeam === name && idx === inns.length - 1
        if (isCurrent && typeof e.wickets === 'number' && e.wickets < 10 && !e.isDeclared) {
          line += ` · ${10 - e.wickets} wkts left`
        }
        lines.push(line)
      })
    }
    return lines
  }
  return []
}
