// Asia/Karachi calendar-date helpers for the one-day listing gate
// (design-spec §0.3 / §4, gap-analysis F-3).
//
// "Today" is ALWAYS the Asia/Karachi calendar date, never the browser or
// server local date. A match counts as "today" when:
//   - it is LIVE (a live match is, by definition, playing today — this keeps
//     multi-day Tests, which started on an earlier PKT date, listed while
//     they are in progress), or
//   - its startTime falls on today's PKT date (upcoming / finished today).
// A match that starts tomorrow, or finished on an earlier date, is not listed.

const PKT = 'Asia/Karachi'

const dateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: PKT,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const timeFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: PKT,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/** "2026-12-01" — the calendar date of `d` in Asia/Karachi. */
export function pktDateString(d: Date): string {
  return dateFmt.format(d)
}

/** Today's PKT date, "YYYY-MM-DD". */
export function todayPktString(now: Date = new Date()): string {
  return pktDateString(now)
}

/** True when the ISO timestamp falls on today's PKT date. */
export function isTodayPkt(iso: string | null | undefined, now: Date = new Date()): boolean {
  if (!iso) return false
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return false
  return pktDateString(d) === todayPktString(now)
}

/** "19:00" — the time of an ISO timestamp in Asia/Karachi. */
export function pktTimeString(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return timeFmt.format(d)
}

/** Whole PKT calendar days from `from` to `to` (to - from). */
export function pktDayDiff(fromIso: string, to: Date = new Date()): number {
  const from = new Date(`${pktDateString(new Date(fromIso))}T00:00:00+05:00`)
  const toDay = new Date(`${pktDateString(to)}T00:00:00+05:00`)
  if (Number.isNaN(from.getTime()) || Number.isNaN(toDay.getTime())) return 0
  return Math.round((toDay.getTime() - from.getTime()) / 86_400_000)
}
