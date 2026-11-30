import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError, fetchEvents, formatScore } from '../api'
import type { CricketEvent } from '../api'
import { DemoBanner, ErrorBox, useAutoRefresh } from '../components/Layout'
import { LiveStripSkeleton, MatchListSkeleton } from '../components/loading-skeletons'
import { MatchRow } from '../components/MatchRow'

export function Home() {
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

  const live = events.filter((e) => e.live || e.status === 'live')
  const upcoming = events
    .filter((e) => e.status === 'upcoming')
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
  const finished = events.filter((e) => e.status === 'finished')

  return (
    <div>
      <DemoBanner />
      <h1 className="section-title" style={{ marginTop: 4 }}>Sahara Cricket Exchange</h1>
      <p className="muted" style={{ margin: '0 2px 12px' }}>
        Cricket only. Live scores, match odds and fancy markets — all with virtual demo credits.
      </p>

      {error && <ErrorBox message={error} />}
      {!loaded && !error && (
        <>
          <h2 className="section-title">Live now</h2>
          <LiveStripSkeleton />
        </>
      )}

      {loaded && live.length > 0 && (
        <>
          <h2 className="section-title">Live now</h2>
          <div className="live-strip">
            {live.map((e) => (
              <Link key={e.id} className="live-chip" to={`/sports/market/${encodeURIComponent(e.id)}`}>
                <span className="live-tag">● LIVE</span>
                <div style={{ fontWeight: 800, marginTop: 4 }}>
                  {e.home} vs {e.away}
                </div>
                <div className="small" style={{ marginTop: 2 }}>
                  {formatScore(e.score) || e.statusText || e.league}
                </div>
              </Link>
            ))}
          </div>
        </>
      )}

      <h2 className="section-title">Upcoming matches</h2>
      {loaded && upcoming.length === 0 && !error && (
        <div className="card muted">No upcoming matches right now. Check back soon.</div>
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
