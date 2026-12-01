// Home — cricket ONLY, today ONLY for upcoming (design-spec §4, F-1/F-3/F-4/F-7).
//
// Design 1 Dec 2026: owner's ChatGPT photo, element by element —
// hero banner (Sports — Cricket + batsman), LIVE green cards, UPCOMING
// gradient cards. Listing gate UNCHANGED: live rows must be Crex-live —
// any start date, until the match finishes; upcoming rows must start on
// today's PKT date. No other sport is ever listed, and no row gets a
// LIVE dot except from Crex.
import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, fetchEvents, fetchLiveAll } from '../api'
import type { CricketEvent } from '../api'
import type { LiveAllItem } from '../multisport'
import { filterFinishedToday, filterUpcoming, mergeLiveRows, passesLiveGate } from '../multisport'
import { useLiveList } from '../hooks/useLiveList'
import { useScrapedSnapshots } from '../hooks/useScrapedSnapshots'
import { pickScrapedSnapshot } from '../scraped'
import { NoticeBanner, ErrorBox, useAutoRefresh } from '../components/Layout'
import { MatchListSkeleton } from '../components/loading-skeletons'
import { MatchRow } from '../components/MatchRow'
import { HomeLiveCard, HomeUpcomingCard } from '../components/HomeCards'

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 2v4" />
      <path d="M16 2v4" />
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M3 10h18" />
    </svg>
  )
}

export function Home() {
  const [events, setEvents] = useState<CricketEvent[]>([])
  const [liveAll, setLiveAll] = useState<LiveAllItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    try {
      const [data, live] = await Promise.all([
        fetchEvents(),
        fetchLiveAll().catch(() => [] as LiveAllItem[]),
      ])
      setEvents(data)
      setLiveAll(live)
      setError(null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load matches. Check your connection and try again.')
    } finally {
      setLoaded(true)
    }
  }, [])

  useAutoRefresh(load)
  useLiveList(liveAll, setLiveAll, setEvents)
  // Fresh scraped snapshots (REST + WS) — upcoming cards show their
  // Match Odds strip when fresh, start time only otherwise (owner
  // 1 Dec ~10:18). No LIVE badge ever comes from this feed.
  const snaps = useScrapedSnapshots()

  const merged = mergeLiveRows(events, liveAll)
  const liveRows = merged.filter(passesLiveGate)
  const upcoming = filterUpcoming(events)
  const finished = filterFinishedToday(events)
  const nothingToday = liveRows.length === 0 && upcoming.length === 0 && finished.length === 0

  return (
    <div className="home-page">
      <NoticeBanner />

      <section className="hero-banner" aria-label="Cricket exchange">
        <img
          className="hero-img"
          src="/images/hero-batsman.webp"
          alt=""
          aria-hidden="true"
          width={900}
          height={600}
          fetchPriority="high"
        />
        <div className="hero-shade" aria-hidden="true" />
        <div className="hero-text">
          <div className="hero-title">
            <span className="hero-sports">Sports —</span>
            <span className="hero-cricket">Cricket</span>
          </div>
          <p className="hero-tag">Cricket only. All fixtures, live scores and results come from the match feed.</p>
        </div>
      </section>

      {error && <ErrorBox message={error} />}

      {!loaded && !error && (
        <>
          <div className="home-section-head">
            <span className="home-live-dot" aria-hidden="true" />
            <span className="home-section-title">LIVE</span>
            <span className="home-section-rule" aria-hidden="true" />
          </div>
          <MatchListSkeleton rows={3} />
        </>
      )}

      {loaded && liveRows.length === 0 && !error && (
        <>
          <div className="home-section-head">
            <span className="home-live-dot" aria-hidden="true" />
            <span className="home-section-title">LIVE</span>
            <span className="home-count-pill">0</span>
            <span className="home-section-rule" aria-hidden="true" />
          </div>
          <div className="empty-state">
            {nothingToday ? 'No matches today.' : 'No live matches right now.'}
          </div>
        </>
      )}

      {loaded && liveRows.length > 0 && (
        <>
          <div className="home-section-head">
            <span className="home-live-dot" aria-hidden="true" />
            <span className="home-section-title">LIVE</span>
            <span className="home-count-pill">{liveRows.length}</span>
            <span className="home-section-rule" aria-hidden="true" />
          </div>
          <div className="home-live-list">
            {liveRows.map((row, i) => (
              <HomeLiveCard key={row.key} row={row} index={i} />
            ))}
          </div>
        </>
      )}

      <div className="home-section-head">
        <span className="home-section-cal" aria-hidden="true">
          <CalendarIcon />
        </span>
        <span className="home-section-title">UPCOMING</span>
        {loaded && upcoming.length > 0 && <span className="home-count-pill">{upcoming.length}</span>}
        <Link to="/sports" className="home-view-all">
          View All
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12h14" />
            <path d="m12 5 7 7-7 7" />
          </svg>
        </Link>
      </div>
      {loaded && upcoming.length === 0 && !error && (
        <div className="empty-state">No matches today.</div>
      )}
      {!loaded && !error ? (
        <MatchListSkeleton rows={3} />
      ) : (
        <div className="home-upc-list">
          {upcoming.map((e, i) => (
            <HomeUpcomingCard key={e.id} event={e} index={i} snapshot={pickScrapedSnapshot(snaps, e.home, e.away)} />
          ))}
        </div>
      )}

      {finished.length > 0 && (
        <>
          <div className="list-section-head">
            Results
            <span className="count-pill">{finished.length}</span>
          </div>
          <div className="match-list">
            {finished.slice(0, 5).map((e) => (
              <MatchRow key={e.id} event={e} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
