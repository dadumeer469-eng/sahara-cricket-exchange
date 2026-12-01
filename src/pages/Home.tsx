// Home — cricket ONLY, today ONLY for upcoming (design-spec §4, F-1/F-3/F-4/F-7).
//
// Listing gate (corrected 2026-12-01, owner: "jo chal rahi hai wo chalti
// rahe"): live rows must be Crex-live — any start date, until the match
// finishes; upcoming/finished rows must start on today's PKT date. Live
// matches always count as "today" (they are playing today even when a
// multi-day Test started on an earlier date). No other sport is ever
// listed, and no row gets a LIVE dot except from Crex.
import { useCallback, useState } from 'react'
import { ApiError, fetchEvents, fetchLiveAll } from '../api'
import type { CricketEvent } from '../api'
import type { LiveAllItem } from '../multisport'
import { groupMergedRows, mergeLiveRows, passesLiveGate } from '../multisport'
import { isTodayPkt } from '../pktDate'
import { useLiveList } from '../hooks/useLiveList'
import { NoticeBanner, ErrorBox, useAutoRefresh } from '../components/Layout'
import { MatchListSkeleton } from '../components/loading-skeletons'
import { LiveMatchRow } from '../components/LiveMatchRow'
import { MatchRow } from '../components/MatchRow'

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
  useLiveList(liveAll, setLiveAll)

  const merged = mergeLiveRows(events, liveAll)
  const liveRows = merged.filter(passesLiveGate)
  const sections = groupMergedRows(liveRows)
  const upcoming = events
    .filter((e) => e.status === 'upcoming' && isTodayPkt(e.startTime))
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
  const finished = events.filter((e) => e.status === 'finished' && isTodayPkt(e.startTime))
  const nothingToday = liveRows.length === 0 && upcoming.length === 0 && finished.length === 0

  return (
    <div>
      <NoticeBanner />
      <h1 className="section-title" style={{ marginTop: 4 }}>Sahara Cricket Exchange</h1>
      <p className="muted" style={{ margin: '0 2px 12px' }}>
        Live cricket — scores, match odds and fancy markets, all with virtual credits.
      </p>

      {error && <ErrorBox message={error} />}
      {!loaded && !error && (
        <>
          <h2 className="section-title">Live now</h2>
          <MatchListSkeleton rows={3} />
        </>
      )}

      {loaded && liveRows.length === 0 && !error && (
        <div className="card muted">
          {nothingToday ? 'No matches today.' : 'No live matches right now.'}
        </div>
      )}

      {loaded && sections.length > 0 && (
        <>
          <h2 className="section-title">Live now</h2>
          {sections.map((section) => (
            <div key={section.sport}>
              <div className="sport-section-head">
                Cricket
                <span className="count">{section.rows.length}</span>
              </div>
              <div className="match-list">
                {section.rows.map((row) => (
                  <LiveMatchRow key={row.key} row={row} />
                ))}
              </div>
            </div>
          ))}
        </>
      )}

      <h2 className="section-title">Upcoming matches</h2>
      {loaded && upcoming.length === 0 && !error && (
        <div className="card muted">No matches today.</div>
      )}
      {!loaded && !error ? (
        <MatchListSkeleton rows={3} />
      ) : (
        <div className="match-list">
          {upcoming.map((e) => (
            <MatchRow key={e.id} event={e} />
          ))}
        </div>
      )}

      {finished.length > 0 && (
        <>
          <h2 className="section-title">Results</h2>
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
