// Sports — cricket ONLY, today ONLY (design-spec §4, F-1/F-3).
// Live matches are playing today by definition; upcoming/finished rows
// must fall on today's PKT date.
import { useCallback, useState } from 'react'
import { ApiError, fetchEvents } from '../api'
import type { CricketEvent } from '../api'
import { filterFinishedToday, filterLive, filterUpcoming } from '../multisport'
import { useScrapedSnapshots } from '../hooks/useScrapedSnapshots'
import { pickScrapedSnapshot } from '../scraped'
import { NoticeBanner, ErrorBox, useAutoRefresh } from '../components/Layout'
import { MatchListSkeleton } from '../components/loading-skeletons'
import { MatchRow } from '../components/MatchRow'

export function Sports() {
  const [events, setEvents] = useState<CricketEvent[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await fetchEvents()
      setEvents(data)
      setError(null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load matches. Check your connection and try again.')
    } finally {
      setLoaded(true)
    }
  }, [])

  useAutoRefresh(load)

  // Fresh scraped snapshots (REST + WS) — upcoming rows show their
  // Match Odds strip when fresh, start time only otherwise (owner
  // 1 Dec ~10:18). No LIVE badge ever comes from this feed.
  const snaps = useScrapedSnapshots()

  const live = filterLive(events)
  const upcoming = filterUpcoming(events)
  const finished = filterFinishedToday(events)

  return (
    <div>
      <NoticeBanner />
      <div className="page-head">
        <h1>Sports — Cricket</h1>
        <p>Cricket only. All fixtures, live scores and results come from the match feed.</p>
      </div>

      {error && <ErrorBox message={error} />}
      {!loaded && !error && <MatchListSkeleton rows={4} />}

      {live.length > 0 && (
        <>
          <div className="list-section-head live">
            <span className="live-dot" />Live
            <span className="count-pill">{live.length}</span>
          </div>
          <div className="match-list">
            {live.map((e) => (
              <MatchRow key={e.id} event={e} snapshot={pickScrapedSnapshot(snaps, e.home, e.away)} />
            ))}
          </div>
        </>
      )}

      <div className="list-section-head">
        Upcoming
        {loaded && upcoming.length > 0 && <span className="count-pill">{upcoming.length}</span>}
      </div>
      {loaded && upcoming.length === 0 && !error && (
        <div className="empty-state">No matches today.</div>
      )}
      <div className="match-list">
        {upcoming.map((e) => (
          <MatchRow key={e.id} event={e} snapshot={pickScrapedSnapshot(snaps, e.home, e.away)} />
        ))}
      </div>

      {finished.length > 0 && (
        <>
          <div className="list-section-head">
            Finished
            <span className="count-pill">{finished.length}</span>
          </div>
          <div className="match-list">
            {finished.map((e) => (
              <MatchRow key={e.id} event={e} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
