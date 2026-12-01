// Live-list subscription (F-7): list pages (Home / In-Play) subscribe to
// the same WebSocket live push as the Market page, so suspend/stale flips
// land in ~1s instead of on the next 30s poll.
//
// 1 Dec 2026 redesign: the same feed now carries WS 'score' messages
// (server/livePush.js broadcastScore — Crex score/wickets/balls). The
// lists merge those into their Crex events too, so a wicket or a run
// shows on Home / In-Play the moment it shows on the Market page — the
// 30s poll stays only as fallback/catch-up, never the primary path.
//
// Staleness is judged on EFFECTIVE age: the server-stamped ageSec at
// receipt time + client elapsed time since receipt. (The server clock runs
// behind the client clock, so ageSec must never be recomputed from
// receivedAt.) Items whose effective age passes 60s are dropped from the
// list until the next poll re-validates them.
import { useEffect, useRef } from 'react'
import { useLiveRates } from './useLiveRates'
import type { LiveScoreUpdate } from './useLiveRates'
import type { ScrapedSnapshot } from '../scraped'
import type { CricketEvent } from '../api'
import type { LiveAllItem } from '../multisport'

type SetLiveAll = React.Dispatch<React.SetStateAction<LiveAllItem[]>>
type SetEvents = React.Dispatch<React.SetStateAction<CricketEvent[]>>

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

export function useLiveList(
  liveAll: LiveAllItem[],
  setLiveAll: SetLiveAll,
  setEvents?: SetEvents,
): void {
  const { snapshots, scores } = useLiveRates()
  const receiptRef = useRef(new Map<string, { at: number; ageSec: number; receivedAt: string }>())
  // Last WS score update applied per event — an older (replayed) score
  // message must never overwrite a newer one (same guard as Market.tsx).
  const lastScoreRef = useRef(new Map<string, string>())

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

  // Merge pushed WS score updates into the Crex events (score, wickets,
  // balls, batsmen, CRR, target) — score fields only, never odds.
  useEffect(() => {
    if (!setEvents || Object.keys(scores).length === 0) return
    setEvents((prev) => {
      let next = prev
      for (const [eventId, upd] of Object.entries(scores) as [string, LiveScoreUpdate][]) {
        const last = lastScoreRef.current.get(eventId)
        if (last && upd.updatedAt <= last) continue
        const idx = next.findIndex((e) => e.id === eventId)
        if (idx < 0) continue
        lastScoreRef.current.set(eventId, upd.updatedAt)
        const cur = next[idx]
        const merged: CricketEvent = {
          ...cur,
          status: upd.status,
          ...(upd.score !== undefined ? { score: upd.score } : {}),
          ...(upd.statusText !== undefined ? { statusText: upd.statusText ?? undefined } : {}),
          ...(upd.innings !== undefined ? { innings: upd.innings } : {}),
          ...(upd.liveDetail !== undefined ? { liveDetail: upd.liveDetail } : {}),
          ...(upd.crr !== undefined ? { crr: upd.crr } : {}),
          ...(upd.target !== undefined ? { target: upd.target } : {}),
          ...(upd.needsRuns !== undefined ? { needsRuns: upd.needsRuns } : {}),
          ...(upd.dayNumber !== undefined ? { dayNumber: upd.dayNumber } : {}),
          ...(upd.inningsLabel !== undefined ? { inningsLabel: upd.inningsLabel } : {}),
          ...(upd.overNumber !== undefined ? { overNumber: upd.overNumber } : {}),
        }
        next = next.map((e, j) => (j === idx ? merged : e))
      }
      return next
    })
  }, [scores, setEvents])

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
