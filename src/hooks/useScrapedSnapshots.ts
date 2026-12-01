// useScrapedSnapshots — the fresh scraped-snapshot feed for LIST pages
// (Home / In-Play / Sports upcoming rows) and any other consumer that
// needs rates for an event that is not (yet) live.
//
// Owner 1 Dec ~10:18: upcoming matches show scraped rates too, not only
// live ones — same freshness rule (ageSec <= 60), same no-rate = no-show.
//
// Sources, newest-wins per matchKey:
//   1. REST GET /api/scraped-rates on mount + every 30s (fallback when
//      the socket is down — the pages' own 30s poll cadence).
//   2. The backend's WebSocket live push (useLiveRates): the welcome
//      'rates' message carries the latest snapshot per match (ANY status —
//      the backend broadcasts every snapshot on ingest), and each 'rate'
//      message carries one fresh snapshot the moment it lands. Upcoming
//      rates therefore update with no page refresh, exactly like live.
// Staleness is judged on EFFECTIVE age (server-stamped ageSec at receipt
// + client elapsed time, same pattern as useLiveList): rows whose
// effective age passes 60s are dropped until the next push/poll.
//
// NOTE: pages that also call useLiveList (Home / In-Play) hold a second
// WebSocket connection through this hook — one socket per useLiveRates()
// call. The backend tolerates it (a handful of clients), and it keeps
// this hook usable from Sports too, which subscribes to nothing else.
// A shared-socket refactor is possible later; it is not worth the churn
// while the deploy is held.
import { useEffect, useRef, useState } from 'react'
import { fetchScrapedRates } from '../api'
import { useLiveRates } from './useLiveRates'
import { SCRAPED_FRESH_MAX_AGE_SEC } from '../scraped'
import type { ScrapedSnapshot } from '../scraped'

const POLL_MS = 30000
const STALE_SWEEP_MS = 5000

export function useScrapedSnapshots(): ScrapedSnapshot[] {
  const [snaps, setSnaps] = useState<ScrapedSnapshot[]>([])
  const { snapshots: wsSnaps } = useLiveRates()
  const receiptRef = useRef(new Map<string, { at: number; ageSec: number; receivedAt: string }>())

  // REST fallback: initial load + every 30s. Merged newest-wins — a REST
  // response that started before a newer WS push must never overwrite it.
  useEffect(() => {
    let alive = true
    const load = () => {
      fetchScrapedRates()
        .then((rows) => {
          if (!alive) return
          const now = Date.now()
          setSnaps((prev) => {
            let next = prev
            for (const row of rows) {
              const old = next.find((s) => s.matchKey === row.matchKey)
              if (old && old.receivedAt >= row.receivedAt) continue
              receiptRef.current.set(row.matchKey, { at: now, ageSec: row.ageSec, receivedAt: row.receivedAt })
              next = old
                ? next.map((s) => (s.matchKey === row.matchKey ? row : s))
                : [...next, row]
            }
            return next
          })
        })
        .catch(() => {
          // A failed poll is not fatal — the WS push keeps the page live.
        })
    }
    load()
    const id = window.setInterval(load, POLL_MS)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [])

  // Merge pushed snapshots (newest receivedAt wins per matchKey).
  useEffect(() => {
    if (wsSnaps.length === 0) return
    const now = Date.now()
    setSnaps((prev) => {
      let next = prev
      for (const snap of wsSnaps) {
        const old = next.find((s) => s.matchKey === snap.matchKey)
        if (old && old.receivedAt === snap.receivedAt) continue
        receiptRef.current.set(snap.matchKey, { at: now, ageSec: snap.ageSec, receivedAt: snap.receivedAt })
        next = old
          ? next.map((s) => (s.matchKey === snap.matchKey ? snap : s))
          : [...next, snap]
      }
      return next
    })
  }, [wsSnaps])

  // Track receipt times for REST-loaded rows (refresh on a new receivedAt).
  useEffect(() => {
    const now = Date.now()
    for (const s of snaps) {
      const prev = receiptRef.current.get(s.matchKey)
      if (!prev || prev.receivedAt !== s.receivedAt) {
        receiptRef.current.set(s.matchKey, { at: now, ageSec: s.ageSec, receivedAt: s.receivedAt })
      }
    }
  }, [snaps])

  // Staleness sweep: drop rows whose effective age passes 60s.
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now()
      setSnaps((prev) =>
        prev.filter((s) => {
          const rec = receiptRef.current.get(s.matchKey)
          const age = rec ? rec.ageSec + (now - rec.at) / 1000 : s.ageSec
          return age <= SCRAPED_FRESH_MAX_AGE_SEC
        }),
      )
    }, STALE_SWEEP_MS)
    return () => window.clearInterval(id)
  }, [])

  return snaps
}
