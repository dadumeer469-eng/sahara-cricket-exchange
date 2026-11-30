import { useCallback, useState } from 'react'
import { ApiError, fetchEvents } from '../api'
import type { CricketEvent } from '../api'
import { DemoBanner, ErrorBox, useAutoRefresh } from '../components/Layout'
import { MatchListSkeleton } from '../components/loading-skeletons'
import { MatchRow } from '../components/MatchRow'

export function InPlay() {
  const [events, setEvents] = useState<CricketEvent[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [pins, setPins] = useState<Set<string>>(new Set())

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

  const togglePin = useCallback((id: string) => {
    setPins((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const live = events.filter((e) => e.live || e.status === 'live')
  const upcoming = events
    .filter((e) => e.status === 'upcoming')
    .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
  const ordered = [
    ...live,
    ...upcoming,
  ].sort((a, b) => {
    const aPinned = pins.has(a.id) ? 0 : 1
    const bPinned = pins.has(b.id) ? 0 : 1
    if (aPinned !== bPinned) return aPinned - bPinned
    return 0
  })

  const tickerText = !loaded
    ? 'Loading live matches…'
    : live.length > 0
      ? `Event: ${live[0].home} vs ${live[0].away} — live now`
      : 'No live match right now — upcoming fixtures below.'

  return (
    <div>
      <DemoBanner />
      <div className="ticker" role="status">
        <strong>NEWS</strong> &nbsp;{new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} · {tickerText}
      </div>

      <h1 className="section-title" style={{ marginTop: 4 }}>In-Play</h1>
      {error && <ErrorBox message={error} />}
      {!loaded && !error && <MatchListSkeleton rows={4} />}

      {loaded && ordered.length === 0 && !error && (
        <div className="card muted">No matches available right now.</div>
      )}
      <div className="match-list">
        {ordered.map((e) => (
          <MatchRow key={e.id} event={e} pinned={pins.has(e.id)} onTogglePin={togglePin} />
        ))}
      </div>
      <p className="muted small" style={{ marginTop: 12 }}>
        Tap a match to open its market. Tap the pin to keep a match at the top of your list.
      </p>
    </div>
  )
}
