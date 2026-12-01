// Home page cards — owner design 1 Dec 2026 (ChatGPT design photo).
//
// LIVE CARD: green glowing gradient card. Flags top corners, team badges
// (short code / initials + full name) at the sides, innings lines in the
// centre — ALL innings from LIVE Crex data, never hardcoded (owner rule
// 2, 06:48: the home live card KEEPS the innings lines; only the MARKET
// page ScoreCard "All innings" section stays removed — untouched here).
//   innings[] (backend slice 3, chronological) wins; crexScoreLines()
//   is the fallback. "N wkts left" = 10 - wickets of the CURRENT (last)
//   innings, only while live, not declared, wickets < 10.
// UPCOMING CARD: gradient card (blue / purple alternating), team badge
// left, title + series + format/venue, "Today 09:30" pill (real PKT
// start time via formatStartTime) and a Notify bell that toggles locally
// (localStorage only — no fake backend, no invented service).
// NO Sports nav item anywhere here (owner rule 1, 06:48): bottom nav is
// Home / In-Play / Multi / Account (Layout.tsx). /sports routes stay for
// the market links below. No invented matches, scores, venues or counts.

import { useState } from 'react'
import type { MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { flagUrlFor, formatLeagueName, formatStartTime } from '../api'
import type { CricketEvent } from '../api'
import { crexScoreLines } from '../crexScore'
import { isFreshSnapshot, scrapedMatchOdds } from '../scraped'
import type { ScrapedSnapshot } from '../scraped'
import { OddsStrip } from './OddsStrip'
import type { MergedRow } from '../multisport'
import { marketLinkForRow } from '../multisport'

// ---------- shared bits ----------

/** Team flag from the live Crex f_key (Crex CDN pattern). Hides itself on
 * load failure; a transparent spacer keeps the card symmetric when a
 * team has no flag key — never a placeholder image. */
function FlagImgRect({ flagKey, alt }: { flagKey: string | null | undefined; alt: string }) {
  const [failed, setFailed] = useState(false)
  const url = flagUrlFor(flagKey)
  if (failed || !url) return <span className="home-flag home-flag-missing" aria-hidden="true" />
  return <img className="home-flag" src={url} alt={`${alt} flag`} onError={() => setFailed(true)} loading="lazy" />
}

/** First letters of the first two words, e.g. "New Zealand" -> "NZ". */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[1][0]).toUpperCase()
}

/** Circular team badge: real short code when the backend ships one, else
 * initials derived from the team name; full team name underneath unless
 * showName is false (upcoming cards: badge only, the title names the
 * teams already). */
function TeamBadge({ name, shortCode, showName = true }: { name: string; shortCode: string | null | undefined; showName?: boolean }) {
  const code = (shortCode || '').trim() || initialsOf(name)
  return (
    <span className="home-team-badge">
      <span className="home-team-badge-circle" aria-hidden="true">{code}</span>
      {showName ? <span className="home-team-badge-name">{name}</span> : null}
    </span>
  )
}

function TrophyIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </svg>
  )
}

function PinIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  )
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 2v4" />
      <path d="M16 2v4" />
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M3 10h18" />
    </svg>
  )
}

// ---------- innings lines (home live card only) ----------

interface InningsLine {
  text: string
  wktsLeft: number | null
}

function inningsLines(event: CricketEvent): InningsLine[] {
  const isLive = event.live || event.status === 'live'
  // Path 1: backend innings[] (slice 3, chronological). Rendered GROUPED
  // by team — home team's innings first, then away's — exactly as the
  // design photo shows (NZ 356/10, NZ 307/5, IND 246/10, IND 150/1),
  // and exactly as crexScoreLines() already orders them. "N wkts left"
  // attaches to the chronologically LAST innings (the current one),
  // wherever it lands in the grouped order.
  if (event.innings && event.innings.length > 0) {
    const shortToFull = new Map<string, string>()
    if (event.homeShort) shortToFull.set(event.homeShort, event.home)
    if (event.awayShort) shortToFull.set(event.awayShort, event.away)
    const current = event.innings[event.innings.length - 1]
    const isHomeInn = (inn: (typeof event.innings)[number]) =>
      (event.homeShort !== undefined && inn.teamShort === event.homeShort) || inn.team === event.home
    const isAwayInn = (inn: (typeof event.innings)[number]) =>
      (event.awayShort !== undefined && inn.teamShort === event.awayShort) || inn.team === event.away
    const homeInns = event.innings.filter(isHomeInn)
    const awayInns = event.innings.filter(isAwayInn)
    const other = event.innings.filter((inn) => !isHomeInn(inn) && !isAwayInn(inn))
    return [...homeInns, ...awayInns, ...other].map((inn) => {
      const full = shortToFull.get(inn.teamShort) ?? inn.team
      const wkts = typeof inn.wickets === 'number' ? `/${inn.wickets}` : ''
      const overs =
        inn.overs !== undefined && inn.overs !== null && inn.overs !== ''
          ? ` (${inn.overs} ov)`
          : ''
      // Photo shows no "dec" marker — plain score lines only.
      const wktsLeft =
        inn === current && isLive && !inn.isDeclared && typeof inn.wickets === 'number' && inn.wickets < 10
          ? 10 - inn.wickets
          : null
      return { text: `${full} ${inn.runs}${wkts}${overs}`.trim(), wktsLeft }
    })
  }
  // Path 2: derive the same lines from the Crex score object. The
  // " · N wkts left" suffix crexScoreLines appends to the current
  // innings is split out so it can render in yellow.
  return crexScoreLines(event).map((line) => {
    const m = line.match(/^(.*) · (\d+) wkts left$/)
    return m ? { text: m[1], wktsLeft: Number(m[2]) } : { text: line, wktsLeft: null }
  })
}

// ---------- live card ----------

/** Real short code for a side: backend homeShort/awayShort first, else
 * the teamShort the live innings[] carries for that team, else null
 * (the badge then falls back to initials derived from the team name). */
function codeFor(event: CricketEvent, teamName: string): string | null {
  if (teamName === event.home && event.homeShort) return event.homeShort
  if (teamName === event.away && event.awayShort) return event.awayShort
  const inn = (event.innings ?? []).find((i) => i.team === teamName)
  return inn?.teamShort ?? null
}

export function HomeLiveCard({ row, index = 0 }: { row: MergedRow; index?: number }) {
  const event = row.crexEvent
  if (!event) return null
  const lines = inningsLines(event)
  const series = (row.league ?? event.league ?? '').trim()
  const format = (event.matchFormat ?? '').trim()
  const venue = (row.venue ?? event.venue ?? '').trim()
  const to = marketLinkForRow(row)

  return (
    <Link
      to={to}
      className="home-live-card home-anim-in"
      style={{ animationDelay: `${Math.min(index, 5) * 60}ms` }}
      aria-label={`${row.home} vs ${row.away}, live — open market`}
    >
      <span className="home-live-top">
        <FlagImgRect flagKey={event.homeFlagKey} alt={row.home} />
        <span className="home-live-title">{row.home} vs {row.away}</span>
        <FlagImgRect flagKey={event.awayFlagKey} alt={row.away} />
      </span>
      <span className="home-live-mid">
        <TeamBadge name={row.home} shortCode={codeFor(event, row.home)} />
        <span className="home-live-innings">
          {lines.length > 0 ? (
            lines.map((line, i) => (
              <span className="home-live-inn" key={i}>
              <span className="home-inn-dot" aria-hidden="true" />
                <span className="home-live-inn-text">{line.text}</span>
                {line.wktsLeft !== null && (
                  <span className="home-live-wkts"> • {line.wktsLeft} wkts left</span>
                )}
              </span>
            ))
          ) : (
            <span className="home-live-inn home-live-inn-empty">Live — open market for the score</span>
          )}
        </span>
        <TeamBadge name={row.away} shortCode={codeFor(event, row.away)} />
      </span>
      {series ? (
        <>
          <span className="home-live-divider" aria-hidden="true" />
          <span className="home-live-series">{formatLeagueName(series)}</span>
        </>
      ) : null}
      <span className="home-live-bottom">
        <span className="home-live-meta">
          {format ? (
            <span className="home-live-meta-item">
              <TrophyIcon />
              {format}
            </span>
          ) : null}
          {venue ? (
            <span className="home-live-meta-item">
              <PinIcon />
              {venue}
            </span>
          ) : null}
        </span>
        <span className="home-live-btn">
          <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
            <polygon points="6 3 20 12 6 21 6 3" />
          </svg>
          LIVE
        </span>
      </span>
    </Link>
  )
}

// ---------- upcoming card ----------

function notifyKey(eventId: string): string {
  return `sahara:notify:${eventId}`
}

export function HomeUpcomingCard({
  event,
  index = 0,
  snapshot,
}: {
  event: CricketEvent
  index?: number
  /**
   * Fresh scraped snapshot for this event (pickScrapedSnapshot result),
   * or null/undefined. When fresh, its Match Odds strip (Back/Lay +
   * Matched) renders under the meta; a stale/missing snapshot renders
   * NOTHING — start time + Notify only, never model rates (owner
   * 1 Dec ~10:18). No LIVE dot/tick ever renders here (Crex-live only).
   */
  snapshot?: ScrapedSnapshot | null
}) {
  const [notified, setNotified] = useState<boolean>(() => {
    try {
      return localStorage.getItem(notifyKey(event.id)) === '1'
    } catch {
      return false
    }
  })

  const toggleNotify = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const next = !notified
    setNotified(next)
    try {
      if (next) localStorage.setItem(notifyKey(event.id), '1')
      else localStorage.removeItem(notifyKey(event.id))
    } catch {
      /* Storage unavailable — the toggle still works for this session. */
    }
  }

  const series = (event.league ?? '').trim()
  const format = (event.matchFormat ?? '').trim()
  const venue = (event.venue ?? '').trim()
  const gradient = index % 2 === 0 ? 'home-upc-grad-blue' : 'home-upc-grad-purple'
  // Fresh scraped Match Odds — same rule as the list rows: fresh
  // snapshot only, otherwise nothing (start time + Notify stay).
  const odds = snapshot && isFreshSnapshot(snapshot) ? scrapedMatchOdds(snapshot.data) : null

  return (
    <Link
      to={`/sports/market/${encodeURIComponent(event.id)}`}
      className={`home-upc-card ${gradient} home-anim-in`}
      style={{ animationDelay: `${Math.min(index, 5) * 60}ms` }}
      aria-label={`${event.home} vs ${event.away} — open market`}
    >
      <span className="home-upc-left">
        <TeamBadge name={event.home} shortCode={event.homeShort} showName={false} />
      </span>
      <span className="home-upc-mid">
        <span className="home-upc-title">{event.home} vs {event.away}</span>
        {series ? (
          <span className="home-upc-meta">
            <TrophyIcon />
            {formatLeagueName(series)}
          </span>
        ) : null}
        <span className="home-upc-meta">
          <CalendarIcon />
          {format ? `${format}  ` : ''}
          {venue ? (
            <span className="home-upc-venue">
              <PinIcon />
              {venue}
            </span>
          ) : null}
        </span>
        <OddsStrip odds={odds} />
      </span>
      <span className="home-upc-right">
        <span className="home-upc-time">{formatStartTime(event.startTime)}</span>
        <button
          type="button"
          className={`home-upc-notify${notified ? ' on' : ''}`}
          onClick={toggleNotify}
          aria-pressed={notified}
          aria-label={notified ? 'Notifications on for this match' : 'Notify me when this match starts'}
        >
          <svg
            viewBox="0 0 24 24"
            width="15"
            height="15"
            fill={notified ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
            <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
          </svg>
          Notify
        </button>
      </span>
    </Link>
  )
}
