// Live-list subscription (F-7): list pages (Home / In-Play) subscribe to
// the same WebSocket live push as the Market page, so suspend/stale flips
// land in ~1s instead of on the next 30s poll.
//
// Staleness is judged on EFFECTIVE age: the server-stamped ageSec at
// receipt time + client elapsed time since receipt. (The server clock runs
// behind the client clock, so ageSec must never be recomputed from
// receivedAt.) Items whose effective age passes 60s are dropped from the
// list until the next poll re-validates them.
import { useEffect, useRef } from 'react'
import { useLiveRates } from './useLiveRates'
import type { ScrapedSnapshot } from '../scraped'
import type { LiveAllItem } from '../multisport'

type SetLiveAll = React.Dispatch<React.SetStateAction<LiveAllItem[]>>

function snapshotToItem(snap: ScrapedSnapshot, prevSport?: string): LiveAllItem {
  return {
    matchKey: snap.matchKey,
    home: snap.home,
    away: snap.away,
    title: snap.data?.title ?? null,
    sport: snap.data?.sport ?? prevSport ?? '',
    league: snap.data?.league ?? null,
    venue: snap.data?.venue ?? null,
    receivedAt: snap.receivedAt,
    ageSec: snap.ageSec,
    matchOdds: snap.data?.matchOdds ?? null,
    data: snap.data,
  }
}

export function useLiveList(liveAll: LiveAllItem[], setLiveAll: SetLiveAll): void {
  const { snapshots } = useLiveRates()
  const receiptRef = useRef(new Map<string, { at: number; ageSec: number; receivedAt: string }>())

  // Track receipt times for REST-loaded items (refresh when a newer
  // receivedAt arrives for the same match).
  useEffect(() => {
    const now = Date.now()
    for (const item of liveAll) {
      const prev = receiptRef.current.get(item.matchKey)
      if (!prev || prev.receivedAt !== item.receivedAt) {
        receiptRef.current.set(item.matchKey, { at: now, ageSec: item.ageSec, receivedAt: item.receivedAt })
      }
    }
  }, [liveAll])

  // Merge pushed snapshots into the list (upsert by matchKey).
  useEffect(() => {
    if (snapshots.length === 0) return
    const now = Date.now()
    setLiveAll((prev) => {
      let next = prev
      for (const snap of snapshots) {
        const prevItem = next.find((i) => i.matchKey === snap.matchKey)
        if (prevItem && prevItem.receivedAt === snap.receivedAt) continue
        receiptRef.current.set(snap.matchKey, { at: now, ageSec: snap.ageSec, receivedAt: snap.receivedAt })
        const item = snapshotToItem(snap, prevItem?.sport)
        const idx = next.findIndex((i) => i.matchKey === item.matchKey)
        next = idx >= 0 ? next.map((i, j) => (j === idx ? item : i)) : [...next, item]
      }
      return next
    })
  }, [snapshots, setLiveAll])

  // Staleness timer: drop items whose effective age passes 60s.
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now()
      setLiveAll((prev) =>
        prev.filter((item) => {
          const rec = receiptRef.current.get(item.matchKey)
          const age = rec ? rec.ageSec + (now - rec.at) / 1000 : item.ageSec
          return age <= 60
        }),
      )
    }, 5000)
    return () => window.clearInterval(id)
  }, [setLiveAll])
}
