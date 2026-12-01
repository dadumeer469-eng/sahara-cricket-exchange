// In-Play — cricket ONLY, today ONLY for upcoming (design-spec §4, F-1/F-3/F-4/F-7).
// Same listing gate as Home: live rows must be Crex-live (any start date);
// upcoming rows must start today (PKT).
import { useCallback, useState } from 'react'
import { ApiError, fetchEvents, fetchLiveAll } from '../api'
import type { CricketEvent } from '../api'
import type { LiveAllItem } from '../multisport'
import { groupMergedRows, filterUpcoming, mergeLiveRows, passesLiveGate } from '../multisport'
import { useLiveList } from '../hooks/useLiveList'
import { useScrapedSnapshots } from '../hooks/useScrapedSnapshots'
import { pickScrapedSnapshot } from '../scraped'
import { NoticeBanner, ErrorBox, useAutoRefresh } from '../components/Layout'
import { MatchListSkeleton } from '../components/loading-skeletons'
import { LiveMatchRow } from '../components/LiveMatchRow'
import { MatchRow } from '../components/MatchRow'

export function InPlay() {
  const [events, setEvents] = useState<CricketEvent[]>([])
  const [liveAll, setLiveAll] = useState<LiveAllItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [pins, setPins] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    try {
      const [data, live] = await Promise.all([
        fetchEvents(),
        // 404s (route not shipped yet) as [] — the page still works on Crex.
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
  // Fresh scraped snapshots (REST + WS) — upcoming rows show their
  // Match Odds strip when fresh, start time only otherwise (owner
  // 1 Dec ~10:18). No LIVE badge ever comes from this feed.
  const snaps = useScrapedSnapshots()

  const togglePin = useCallback((key: string) => {
    setPins((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  // MERGE, don't duplicate: a cricket match in both feeds is one row.
  // Then the listing gate: Crex-live (any start date) — listing is not
  // the rates gate, so no fresh snapshot is required to show the match.
  const merged = mergeLiveRows(events, liveAll)
  const liveRows = merged.filter(passesLiveGate)
  const sections = groupMergedRows(liveRows)
  const liveCount = liveRows.length
  const upcoming = filterUpcoming(events)
  const orderedUpcoming = [...upcoming].sort((a, b) => {
    const aPinned = pins.has(a.id) ? 0 : 1
    const bPinned = pins.has(b.id) ? 0 : 1
    return aPinned - bPinned
  })

  const tickerText = !loaded
    ? 'Loading live matches…'
    : liveCount > 0
      ? `Live now: ${liveRows[0].home} vs ${liveRows[0].away} — ${liveCount} live match${liveCount === 1 ? '' : 'es'}`
      : 'No live match right now — upcoming fixtures below.'

  return (
    <div>
      <NoticeBanner />
      <div className="ticker" role="status">
        <strong>NEWS</strong> &nbsp;{new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} · {tickerText}
      </div>

      <div className="page-head">
        <h1>In-Play</h1>
        <p>Live cricket matches, right now.</p>
      </div>
      {error && <ErrorBox message={error} />}
      {!loaded && !error && <MatchListSkeleton rows={4} />}

      {loaded && liveCount === 0 && !error && (
        <div className="empty-state">No live matches right now. Upcoming fixtures are below.</div>
      )}

      {sections.map((section) => {
        const rows = [...section.rows].sort((a, b) => {
          const aPinned = pins.has(a.key) ? 0 : 1
          const bPinned = pins.has(b.key) ? 0 : 1
          return aPinned - bPinned
        })
        return (
          <section key={section.sport} aria-label="Cricket live matches">
            <div className="sport-section-head">
              Cricket
              <span className="count">{rows.length}</span>
            </div>
            <div className="match-list">
              {rows.map((row) => (
                <LiveMatchRow key={row.key} row={row} pinned={pins.has(row.key)} onTogglePin={togglePin} />
              ))}
            </div>
          </section>
        )
      })}

      {loaded && upcoming.length > 0 && (
        <>
          <div className="sport-section-head">
            Upcoming
            <span className="count">{upcoming.length}</span>
          </div>
          <div className="match-list">
            {orderedUpcoming.map((e) => (
              <MatchRow key={e.id} event={e} pinned={pins.has(e.id)} onTogglePin={togglePin} snapshot={pickScrapedSnapshot(snaps, e.home, e.away)} />
            ))}
          </div>
        </>
      )}
      <p className="page-footnote">
        Tap a match to open its market. Tap the pin to keep a match at the top of your list.
        Scores come from the live match feed; odds come from the reference exchange while
        the scraper is running.
      </p>
    </div>
  )
}
