// useLiveRates — WebSocket subscription to the backend's live push
// (server/livePush.js). The backend broadcasts every scraped snapshot the
// moment it lands, and sends the latest snapshots on connect.
//
// The 30s poll in the pages (useAutoRefresh) stays as the FALLBACK:
// if this socket never connects, the pages keep working exactly as
// before. This hook only makes live data arrive in ~1s instead of
// waiting for the next poll tick.
//
// Statuses:
//   'connecting'    — first connection attempt
//   'live'          — socket open (and at least the welcome message seen)
//   'reconnecting'  — socket dropped; retrying with exponential backoff
//                     (1s, 2s, 4s … capped at 30s)
import { useEffect, useRef, useState } from 'react'
import { API_BASE } from '../api'
import type { CricketEvent } from '../api'
import type { ScrapedSnapshot } from '../scraped'

export interface LiveScoreUpdate {
  // Wire shape of the backend's WS 'score' message (server/livePush.js).
  // DATA SOURCE RULE (owner 1 Dec 11:25): the score fields below (score,
  // innings, crr, target, needsRuns, dayNumber, inningsLabel, overNumber,
  // statusText) are RECEIVED but deliberately NEVER APPLIED by the market
  // or list pages — scores come from the reference-site snapshot, never
  // Crex. Only status/live (the live-status check) and liveDetail (whose
  // batsmen/bowler names are the one Crex-sourced block left) are merged.
  eventId: string
  status: 'live' | 'finished'
  score?: CricketEvent['score']
  statusText?: string | null
  innings?: CricketEvent['innings']
  liveDetail?: CricketEvent['liveDetail']
  crr?: number | null
  target?: number | null
  needsRuns?: number | null
  dayNumber?: number | null
  inningsLabel?: string | null
  overNumber?: number | null
  updatedAt: string
}

export type LiveSyncStatus = 'connecting' | 'live' | 'reconnecting'

const RECONNECT_BASE_MS = 1000
const RECONNECT_MAX_MS = 30000

function wsUrl(): string {
  // The WebSocket server shares the backend's host and port, so the WS
  // URL is the API base with the scheme swapped: https -> wss, http -> ws.
  return API_BASE.replace(/^http/, 'ws')
}

export function useLiveRates() {
  const [status, setStatus] = useState<LiveSyncStatus>('connecting')
  const [snapshots, setSnapshots] = useState<ScrapedSnapshot[]>([])
  // Latest WS score update per event id (see LiveScoreUpdate above).
  const [scores, setScores] = useState<Record<string, LiveScoreUpdate>>({})
  const [reconnectAttempts, setReconnectAttempts] = useState(0)
  const attemptsRef = useRef(0)
  const timerRef = useRef<number | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true

    const scheduleReconnect = () => {
      if (!mountedRef.current) return
      // Exponential backoff: 1s, 2s, 4s, 8s … max 30s, so a dead
      // server is not hammered while a brief drop recovers in ~1s.
      const delay = Math.min(RECONNECT_BASE_MS * 2 ** attemptsRef.current, RECONNECT_MAX_MS)
      attemptsRef.current += 1
      setReconnectAttempts(attemptsRef.current)
      setStatus('reconnecting')
      timerRef.current = window.setTimeout(connect, delay)
    }

    const connect = () => {
      if (!mountedRef.current) return
      setStatus(attemptsRef.current === 0 ? 'connecting' : 'reconnecting')
      let ws: WebSocket
      try {
        ws = new WebSocket(wsUrl())
      } catch {
        scheduleReconnect()
        return
      }
      wsRef.current = ws

      ws.onopen = () => {
        if (!mountedRef.current) return
        attemptsRef.current = 0
        setReconnectAttempts(0)
        setStatus('live')
      }

      ws.onmessage = (event) => {
        if (!mountedRef.current) return
        let data: unknown
        try {
          data = JSON.parse(event.data as string)
        } catch {
          return // ignore non-JSON frames
        }
        if (!data || typeof data !== 'object') return
        const msg = data as { type?: unknown; rates?: unknown; matchKey?: unknown }
        if (msg.type === 'rates' && Array.isArray(msg.rates)) {
          // Welcome message: the latest snapshot per match.
          setSnapshots(msg.rates as ScrapedSnapshot[])
          setStatus('live')
        } else if (msg.type === 'rate' && typeof msg.matchKey === 'string') {
          // One fresh snapshot — newest first, replacing the old one
          // for the same match. The envelope `type` field is dropped
          // so the stored shape matches the REST response exactly.
          const snap = { ...(data as Record<string, unknown>) }
          delete snap.type
          const fresh = snap as unknown as ScrapedSnapshot
          setSnapshots((prev) => [fresh, ...prev.filter((s) => s.matchKey !== msg.matchKey)])
          setStatus('live')
        } else if (msg.type === 'score' && typeof (data as { eventId?: unknown }).eventId === 'string') {
          // One live-score update — a new ball/run/wicket the Crex poll
          // just saw. Kept per event id; the market page merges it onto
          // its event state (newest-wins vs its 30s poll, see Market.tsx).
          const update = data as unknown as LiveScoreUpdate
          setScores((prev) => ({ ...prev, [update.eventId]: update }))
          setStatus('live')
        }
      }

      // onerror is informational — onclose follows and drives the retry.
      ws.onerror = () => {}
      ws.onclose = () => {
        if (!mountedRef.current) return
        wsRef.current = null
        scheduleReconnect()
      }
    }

    connect()

    return () => {
      mountedRef.current = false
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      if (wsRef.current) wsRef.current.close()
    }
    // The URL is fixed for the app's lifetime; connect once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return { status, snapshots, scores, reconnectAttempts }
}
