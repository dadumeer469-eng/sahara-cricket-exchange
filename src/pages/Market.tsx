// Market page (design-spec §3, §5, §6, §7).
//
// Data split (§0.1), enforced here:
//   - Score / status / fixtures: CREX ONLY, via <ScoreCard/> above.
//   - ALL rates: SCRAPER ONLY, via <ScrapedMarketView/>. No-rate = no-show:
//     when no fresh snapshot exists the market tables are NOT rendered at
//     all (never an all-dash table — bug 1); only the stale banner shows.
//     No model price is ever rendered or bet upon.
//   - P/L: the user's OWN backend positions (GET /exchange/positions,
//     stopgap aggregation while the endpoint is undeployed).
// Live push (WebSocket) still applies snapshots in ~1s; a 1s staleness
// timer drops a snapshot once its effective age passes 60s (mirror rule).
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ApiError,
  fetchEvent,
  fetchMyBets,
  fetchMyOffers,
  fetchPositions,
  fetchScrapedRates,
  placeFancyOffer,
  placeOffer,
} from '../api'
import type { CricketEvent } from '../api'
import { useAuth } from '../auth'
import { useLiveRates } from '../hooks/useLiveRates'
import { LiveSyncBadge } from '../components/LiveSyncBadge'
import { NoticeBanner, ErrorBox, triggerRefresh, useAutoRefresh, useSiteSettings } from '../components/Layout'
import { MarketSkeleton } from '../components/loading-skeletons'
import { isFreshSnapshot, pickScrapedSnapshot, scrapedBookmaker, scrapedFancyRows, scrapedMatchOdds } from '../scraped'
import type { ScrapedSnapshot } from '../scraped'
import { computeStopgapPositions, findFancyIfWins, findIfWins, parsePositionsResponse } from '../positions'
import type { PositionGroup } from '../positions'
import { BetSlipSheet } from '../components/BetSlipSheet'
import type { SlipState } from '../components/BetSlipSheet'
import { ScrapedMarketView } from '../components/ScrapedMarketView'
import type { SlipRequest } from '../components/ScrapedMarketView'
import { ScoreCard } from '../components/ScoreCard'

export function Market() {
  const { eventId } = useParams<{ eventId: string }>()
  const { user, refreshUser } = useAuth()
  const navigate = useNavigate()
  const [event, setEvent] = useState<CricketEvent | null>(null)
  const [scraped, setScraped] = useState<ScrapedSnapshot | null>(null)
  const [lastSnap, setLastSnap] = useState<ScrapedSnapshot | null>(null)
  const [positions, setPositions] = useState<PositionGroup[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [slip, setSlip] = useState<SlipState | null>(null)
  const [stake, setStake] = useState<string>('100')
  const [placing, setPlacing] = useState(false)
  const [slipError, setSlipError] = useState<string | null>(null)
  const [slipDone, setSlipDone] = useState<string | null>(null)
  const [now, setNow] = useState<number>(() => Date.now())
  const siteSettings = useSiteSettings()
  const maintenanceMode = siteSettings?.maintenanceMode === true

  // Live push (WebSocket): snapshots arrive in ~1s instead of waiting
  // for the 30s poll. The poll below stays as the fallback.
  const { status: liveStatus, snapshots: liveSnapshots } = useLiveRates()
  // Newest receivedAt applied from either source, so a re-delivered
  // snapshot never overwrites a newer one.
  const lastWsReceivedAt = useRef<string>('')
  // Staleness clock: server ageSec at apply time + client elapsed time.
  // (The server clock runs behind the client clock, so ageSec must NOT be
  // recomputed from receivedAt — the server-stamped ageSec is the truth.)
  const appliedAtRef = useRef<number>(0)
  const appliedAgeRef = useRef<number>(0)

  const applySnapshot = useCallback((snap: ScrapedSnapshot | null) => {
    if (snap) {
      appliedAtRef.current = Date.now()
      appliedAgeRef.current = snap.ageSec
      setLastSnap(snap)
    }
    setScraped(snap)
  }, [])

  const loadPositions = useCallback(async () => {
    if (!user || !eventId || !event) {
      setPositions(null)
      return
    }
    const raw = await fetchPositions(eventId)
    if (raw !== null) {
      // Endpoint is live: server figures are the source of truth.
      setPositions(parsePositionsResponse(raw, [event]) ?? [])
      return
    }
    // Endpoint not deployed yet (404): client stopgap (approximate — the
    // matched-pair odds are server-only). Replaced the moment B-8 lands.
    try {
      const [bets, offers] = await Promise.all([fetchMyBets(), fetchMyOffers()])
      setPositions(computeStopgapPositions(bets, offers, [event]))
    } catch {
      setPositions([])
    }
  }, [user, eventId, event])

  const load = useCallback(async () => {
    if (!eventId) return
    try {
      const [ev, snaps] = await Promise.all([
        fetchEvent(eventId),
        // A scraped-endpoint failure must never break the market page.
        fetchScrapedRates().catch(() => []),
      ])
      setEvent(ev)
      // Scraped data only ever describes a live match — never apply it to an
      // upcoming/finished event that happens to share the same team names,
      // and never to a synthetic/scraped-only event (owner 1 Dec 06:05).
      const live = !ev.synthetic && (ev.live || ev.status === 'live')
      const picked = live ? pickScrapedSnapshot(snaps, ev.home, ev.away) : null
      applySnapshot(picked)
      if (picked) lastWsReceivedAt.current = picked.receivedAt
      setError(null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load this market.')
    } finally {
      setLoaded(true)
    }
  }, [eventId, applySnapshot])

  useAutoRefresh(load)

  // Bug 2 hardening (owner's screenshot showed another match's score on a
  // market page): when the route's eventId changes, NOTHING from the
  // previous match may survive — no stale event (hence no stale ScoreCard),
  // no stale snapshot/lastSnap (hence no stale prices or fancy names), no
  // stale slip or positions. The old `useAutoRefresh` interval also kept
  // calling the mount-time `load` closure; see Layout.tsx (latest-fn ref).
  useEffect(() => {
    setEvent(null)
    setScraped(null)
    setLastSnap(null)
    setError(null)
    setLoaded(false)
    setSlip(null)
    setStake('100')
    setSlipError(null)
    setSlipDone(null)
    setPositions(null)
    lastWsReceivedAt.current = ''
    load()
    // `load` is intentionally not a dep: this runs on eventId change only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId])

  // Positions refresh when the user/event becomes known and after placing.
  useEffect(() => {
    loadPositions()
  }, [loadPositions])

  // Apply pushed snapshots for this event as soon as they arrive. Only
  // newer ones are applied, and only while the event is live (same rule
  // as the poll path). The server-stamped ageSec is used as-is.
  useEffect(() => {
    if (!event || event.synthetic || !(event.live || event.status === 'live')) return
    const snap = pickScrapedSnapshot(liveSnapshots, event.home, event.away)
    if (snap && snap.receivedAt > lastWsReceivedAt.current) {
      lastWsReceivedAt.current = snap.receivedAt
      applySnapshot(snap)
    }
  }, [liveSnapshots, event, applySnapshot])

  // Mirror-rule staleness timer: drop the snapshot once its effective age
  // passes 60s, so a dead feed hides prices within ~1s of going stale
  // instead of waiting for the next 30s poll. The last snapshot is kept
  // for fancy NAMES only (prices stay "—").
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(Date.now())
      if (!scraped) return
      const effectiveAge = appliedAgeRef.current + (Date.now() - appliedAtRef.current) / 1000
      if (effectiveAge > 60) setScraped(null)
    }, 1000)
    return () => window.clearInterval(id)
  }, [scraped])

  const openSlip = (s: SlipRequest) => {
    setSlip(s)
    setStake('100')
    setSlipError(null)
    setSlipDone(null)
  }

  const closeSlip = () => {
    setSlip(null)
    setSlipError(null)
    setSlipDone(null)
  }

  const placeSlip = async () => {
    if (!slip || !eventId) return
    if (maintenanceMode) {
      setSlipError('Maintenance mode is on — placing bets is disabled.')
      return
    }
    // Fail-closed bet validation (UX mirror of the backend rule): no fresh
    // scraped snapshot for this event means no placing at all. The backend
    // remains the authority — this only stops a doomed request early.
    if (!isFreshSnapshot(scraped)) {
      setSlipError('Live rates unavailable — betting paused for this match')
      return
    }
    // Ball Running / Suspend: the slipped selection must be live right now.
    if (!scraped) {
      setSlipError('Live rates unavailable — betting paused for this match')
      return
    }
    const sData = scraped.data
    if (slip.marketName === 'Bookmaker') {
      // Bookmaker betting is NOT wired: the backend validates offers against
      // Match Odds only, so a bookmaker offer at a bookmaker price would be
      // rejected as a mismatch. The slip never sends it — Place is disabled
      // for bookmaker slips; this guard is the fail-closed backstop.
      setSlipError('Bookmaker betting is not available yet — these prices are display-only')
      return
    }
    if (slip.marketName === 'Fancy') {
      // Resolve the fancy row by ROW INDEX, never by name: the live feed
      // names every row "Ball Running", so a name lookup hits the wrong
      // row (slice-1 bug: tapped 177, slip found 152). The index is the
      // row's position in the FILTERED scrapedFancyRows array (time/date
      // and malformed rows dropped) — never the raw snapshot position.
      const rows = scrapedFancyRows(sData)
      const row =
        slip.rowIndex !== undefined ? rows[slip.rowIndex] : undefined
      if (!row) {
        setSlipError('This fancy market is no longer live — betting paused')
        return
      }
      if (row.settled) {
        setSlipError('This fancy market is settled — betting closed')
        return
      }
      if (row.ballRunning) {
        setSlipError('Ball Running — betting paused for this market')
        return
      }
      if (row.suspended) {
        setSlipError('Suspended — betting paused for this market')
        return
      }
      // The live price for THIS row must still match the slipped odds;
      // the backend is the authority and rejects a mismatch, but catching
      // it here keeps the slip honest when the row moved.
      const livePrice = slip.side === 'yes' ? row.yes?.price : row.no?.price
      if (livePrice !== undefined && livePrice !== null && livePrice !== slip.odds) {
        setSlipError(`Price changed to ${livePrice} — confirm the new price first`)
        return
      }
    } else {
      const sel = scrapedMatchOdds(sData)?.selections.find((s) => s.team === slip.selection)
      if (sel) {
        if (sel.ballRunning) {
          setSlipError('Ball Running — betting paused for this selection')
          return
        }
        if (sel.suspended) {
          setSlipError('Suspended — betting paused for this selection')
          return
        }
      }
    }
    if (!user) {
      navigate('/login')
      return
    }
    const stakeNum = Number(stake)
    if (!Number.isFinite(stakeNum) || stakeNum < 10) {
      setSlipError('Enter a stake of at least Rs 10.')
      return
    }
    setPlacing(true)
    setSlipError(null)
    try {
      if (slip.marketName === 'Fancy') {
        if (slip.side !== 'no' && slip.side !== 'yes') throw new Error('Invalid fancy side.')
        await placeFancyOffer(eventId, slip.selection, slip.side, slip.odds, stakeNum)
        setSlipDone(
          `${slip.side === 'yes' ? 'Yes' : 'No'} offer placed: ${slip.selection} @ ${slip.odds} for ${stakeNum} credits.`,
        )
      } else {
        if (slip.side !== 'back' && slip.side !== 'lay') throw new Error('Invalid side.')
        await placeOffer(eventId, slip.selection, slip.side, slip.odds, stakeNum)
        setSlipDone(
          `${slip.side === 'back' ? 'Back' : 'Lay'} offer placed: ${slip.selection} @ ${slip.odds} for ${stakeNum} credits.`,
        )
      }
      await refreshUser()
      triggerRefresh()
      load()
      loadPositions()
    } catch (e) {
      // The backend is the authority: show the SERVER's message verbatim
      // (409 RATE_MISMATCH / RATE_UNAVAILABLE / fancy rejections), slip
      // stays open so the user can retry or close it.
      setSlipError(e instanceof ApiError ? e.message : 'Could not place the offer. Try again.')
    } finally {
      setPlacing(false)
    }
  }

  if (!loaded) {
    return (
      <div>
        <NoticeBanner />
        <MarketSkeleton />
      </div>
    )
  }

  if (error || !event) {
    return (
      <div>
        <NoticeBanner />
        <ErrorBox message={error || 'Match not found.'} />
        <button type="button" className="admin-nav-btn" onClick={() => navigate('/in-play')}>
          Back to In-Play
        </button>
      </div>
    )
  }

  // Crex-live ONLY (owner 1 Dec 06:05): a synthetic/scraped-only event
  // must never earn the live badge or live-rate application.
  const isLive = !event.synthetic && (event.live || event.status === 'live')
  const sData = scraped?.data ?? null
  const liveRatesAvailable = isFreshSnapshot(scraped)
  const effectiveAgeSec = scraped
    ? Math.floor(appliedAgeRef.current + (now - appliedAtRef.current) / 1000)
    : null

  // Live price for the open slip's selection/side (price-change re-confirm).
  // Fancy rows resolve by ROW INDEX — never by name (every live fancy row
  // is named "Ball Running"; a name lookup returns the first row's price).
  // Bookmaker rows resolve against the bookmaker table, never Match Odds
  // (a bookmaker price validated against Match Odds would always mismatch).
  let currentOdds: number | null = null
  if (slip && sData) {
    if (slip.marketName === 'Fancy') {
      const rows = scrapedFancyRows(sData)
      const row = slip.rowIndex !== undefined ? rows[slip.rowIndex] : undefined
      currentOdds = slip.side === 'yes' ? (row?.yes?.price ?? null) : (row?.no?.price ?? null)
    } else if (slip.marketName === 'Bookmaker') {
      const sel = scrapedBookmaker(sData)?.selections.find((s) => s.team === slip.selection)
      currentOdds =
        slip.side === 'back' ? (sel?.back?.price ?? null) : (sel?.lay?.price ?? null)
    } else {
      const sel = scrapedMatchOdds(sData)?.selections.find((s) => s.team === slip.selection)
      currentOdds =
        slip.side === 'back' ? (sel?.back?.price ?? null) : (sel?.lay?.price ?? null)
    }
  }
  // Existing position for the slip preview (§7.2 line 3). Fancy slips look
  // up the ROW's Yes/No outcome; Match Winner looks up the team.
  const existingIfWins = slip
    ? slip.marketName === 'Fancy'
      ? findFancyIfWins(
          positions,
          eventId ?? '',
          slip.selection,
          slip.side === 'yes' ? 'Yes' : 'No',
        )
      : findIfWins(positions, eventId ?? '', slip.marketName, slip.selection)
    : null

  return (
    <div>
      <NoticeBanner />
      {maintenanceMode && (
        <div className="error-box" role="alert">
          Maintenance mode is on — placing bets and offers is disabled.
        </div>
      )}

      <ScoreCard event={event} />

      {isLive && (
        <div className="live-sync-row">
          <LiveSyncBadge status={liveStatus} isLive={isLive} ageSec={effectiveAgeSec} />
        </div>
      )}

      {!liveRatesAvailable && (
        <div className="stale-banner" role="status">
          {lastSnap
            ? 'Live rates paused — betting unavailable. Showing score only.'
            : 'Live rates not available for this match yet.'}
        </div>
      )}

      {/* Bug 1 (owner's screenshot: an all-dash table): when no FRESH
          scraped snapshot exists, the market tables are NOT rendered at
          all — real prices or nothing. An empty dash table is never
          shown, and model odds from the event payload are never displayed
          (B-2 cleanup pending). The banner above is the only rates UI. */}
      {liveRatesAvailable && (
        <ScrapedMarketView
          data={sData}
          home={event.home}
          away={event.away}
          league={event.league}
          venue={event.venue}
          matchFormat={event.matchFormat}
          statusText={event.statusText}
          marketOpen={event.status !== 'finished'}
          maintenanceMode={maintenanceMode}
          stale={false}
          eventId={event.id}
          positions={user ? positions : null}
          onOpenSlip={openSlip}
        />
      )}

      <BetSlipSheet
        slip={slip}
        stake={stake}
        onStakeChange={setStake}
        placing={placing}
        slipError={slipError}
        slipDone={slipDone}
        user={user}
        liveRatesAvailable={liveRatesAvailable}
        bettingAvailable={slip?.marketName !== 'Bookmaker'}
        bettingUnavailableReason={
          slip?.marketName === 'Bookmaker'
            ? 'Bookmaker betting is not available yet — these prices are display-only.'
            : null
        }
        maintenanceMode={maintenanceMode}
        eventLabel={`${event.home} vs ${event.away}`}
        existingIfWins={existingIfWins}
        currentOdds={currentOdds}
        onOddsChange={(odds) => setSlip((prev) => (prev ? { ...prev, odds } : prev))}
        onClose={closeSlip}
        onPlace={placeSlip}
      />
    </div>
  )
}
