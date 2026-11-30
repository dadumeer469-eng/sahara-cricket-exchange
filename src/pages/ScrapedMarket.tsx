import { useCallback, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ApiError, fetchEvents, fetchLiveAll, fetchScrapedRate, placeOffer } from '../api'
import type { CricketEvent } from '../api'
import { useAuth } from '../auth'
import { DemoBanner, ErrorBox, triggerRefresh, useAutoRefresh, useSiteSettings } from '../components/Layout'
import { MarketSkeleton } from '../components/loading-skeletons'
import { isFreshSnapshot } from '../scraped'
import type { ScrapedData, ScrapedSnapshot } from '../scraped'
import { isFreshLiveItem, normaliseSport } from '../multisport'
import type { LiveAllItem, LiveSport } from '../multisport'
import { Button } from '../components/ui/button'
import { BetSlipSheet } from '../components/BetSlipSheet'
import type { SlipState } from '../components/BetSlipSheet'
import { ScrapedMarketView } from '../components/ScrapedMarketView'
import type { SlipRequest } from '../components/ScrapedMarketView'

/**
 * Market page for a scraped-only match (football / tennis / other — anything
 * in /sports/live-all with no Crex event). Renders the same live reference
 * market as the cricket page via ScrapedMarketView.
 *
 * Betting: the exchange offer endpoint needs a cbz-* event in the backend
 * DB, and a scraped-only match has none — so placing is honestly disabled
 * here ("Betting not available for this match") instead of sending a doomed
 * request. If a matching Crex event exists, this page redirects to it, so
 * its normal fail-closed slip applies. When the backend gains an offer path
 * for scraped matches, flip `bettingAvailable` to use that event id.
 */
export function ScrapedMarket() {
  const { matchKey } = useParams<{ matchKey: string }>()
  const { user, refreshUser } = useAuth()
  const navigate = useNavigate()
  const [item, setItem] = useState<LiveAllItem | null>(null)
  const [fallbackSnap, setFallbackSnap] = useState<ScrapedSnapshot | null>(null)
  const [crexEvent, setCrexEvent] = useState<CricketEvent | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [slip, setSlip] = useState<SlipState | null>(null)
  const [stake, setStake] = useState<string>('100')
  const [placing, setPlacing] = useState(false)
  const [slipError, setSlipError] = useState<string | null>(null)
  const [slipDone, setSlipDone] = useState<string | null>(null)
  const siteSettings = useSiteSettings()
  const maintenanceMode = siteSettings?.maintenanceMode === true

  const load = useCallback(async () => {
    if (!matchKey) return
    try {
      const [liveAll, events, snap] = await Promise.all([
        fetchLiveAll().catch(() => [] as LiveAllItem[]),
        fetchEvents().catch(() => [] as CricketEvent[]),
        fetchScrapedRate(matchKey).catch(() => null),
      ])
      const found = liveAll.find((i) => i.matchKey === decodeURIComponent(matchKey)) ?? null
      setItem(found)
      // A matching Crex event means this match belongs on the cricket page.
      const crex = found
        ? (events.find(
            (e) =>
              (e.live || e.status === 'live') &&
              ((e.home === found.home && e.away === found.away) ||
                (e.home === found.away && e.away === found.home)),
          ) ?? null)
        : null
      setCrexEvent(crex)
      setFallbackSnap(snap && isFreshSnapshot(snap) ? snap : null)
      setError(null)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load this market.')
    } finally {
      setLoaded(true)
    }
  }, [matchKey])

  useAutoRefresh(load)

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

  // Only reachable when a Crex event exists for this match (redirect case
  // below normally handles that first) — kept so the fail-closed path is
  // identical to the cricket page if one ever applies here.
  const placeSlip = async () => {
    if (!slip || !crexEvent) return
    if (maintenanceMode) {
      setSlipError('Maintenance mode is on — placing bets is disabled.')
      return
    }
    if (!isFreshSnapshot(fallbackSnap) && !(item && isFreshLiveItem(item))) {
      setSlipError('Live rates unavailable — betting paused for this match')
      return
    }
    if (!user) {
      navigate('/login')
      return
    }
    const stakeNum = Number(stake)
    if (!Number.isFinite(stakeNum) || stakeNum < 1) {
      setSlipError('Enter a stake of at least 1 credit (demo).')
      return
    }
    setPlacing(true)
    setSlipError(null)
    try {
      await placeOffer(crexEvent.id, slip.selection, slip.side, slip.odds, stakeNum)
      setSlipDone(
        `${slip.side === 'back' ? 'Back' : 'Lay'} offer placed: ${slip.selection} @ ${slip.odds} for ${stakeNum} credits (demo).`,
      )
      await refreshUser()
      triggerRefresh()
      load()
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'RATE_MISMATCH' || e.code === 'RATE_UNAVAILABLE')) {
        setSlipError(e.message)
      } else {
        setSlipError(e instanceof ApiError ? e.message : 'Could not place the offer. Try again.')
      }
    } finally {
      setPlacing(false)
    }
  }

  if (!loaded) {
    return (
      <div>
        <DemoBanner />
        <MarketSkeleton />
      </div>
    )
  }

  if (error) {
    return (
      <div>
        <DemoBanner />
        <ErrorBox message={error} />
        <Button variant="secondary" type="button" onClick={() => navigate('/in-play')}>
          Back to In-Play
        </Button>
      </div>
    )
  }

  // This match has a Crex event after all — its market page is the home for it.
  if (crexEvent) {
    navigate(`/sports/market/${encodeURIComponent(crexEvent.id)}`, { replace: true })
    return (
      <div>
        <DemoBanner />
        <div className="card muted">Opening the match market…</div>
      </div>
    )
  }

  const data: ScrapedData | null = item?.data ?? fallbackSnap?.data ?? null
  const fresh = (item && isFreshLiveItem(item)) || isFreshSnapshot(fallbackSnap)
  const sport: LiveSport = normaliseSport(item?.sport ?? 'other')
  const home = item?.home ?? fallbackSnap?.home ?? decodeURIComponent(matchKey ?? 'Unknown match')
  const away = item?.away ?? fallbackSnap?.away ?? ''
  const title = item?.title ?? fallbackSnap?.data?.title ?? null
  const league = item?.league ?? fallbackSnap?.data?.league ?? null
  const venue = item?.venue ?? fallbackSnap?.data?.venue ?? null

  return (
    <div>
      <DemoBanner />
      {maintenanceMode && (
        <div className="error-box" role="alert">
          Maintenance mode is on — placing bets and offers is disabled.
        </div>
      )}

      {!data || !fresh ? (
        <div>
          <div className="market-head">
            <h1>
              {home}
              {away ? ` vs ${away}` : ''}
            </h1>
            <div className="meta">
              {league ? `${league} · ` : ''}
              {title ? `${title} · ` : ''}
              {venue ? `${venue}` : ''}
            </div>
          </div>
          <div className="card">
            <p style={{ fontWeight: 800, margin: '0 0 6px' }}>Live rates not available right now</p>
            <p className="muted" style={{ margin: 0 }}>
              This match is listed as live, but no fresh rates have arrived from the reference
              site in the last minute. No odds are shown — nothing here is invented. Check back
              in a moment, or come back when the scraper is running.
            </p>
          </div>
          <Button variant="secondary" type="button" onClick={() => navigate('/in-play')}>
            Back to In-Play
          </Button>
        </div>
      ) : (
        <ScrapedMarketView
          data={data}
          home={home}
          away={away}
          league={league}
          venue={venue}
          matchFormat={null}
          statusText={data.score?.statusText ?? title}
          sport={sport}
          crexScoreText={null}
          marketOpen={true}
          maintenanceMode={maintenanceMode}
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
        liveRatesAvailable={fresh}
        bettingAvailable={false}
        bettingUnavailableReason="Betting isn't available for this match yet — there's no exchange event for it in this demo, so no offer can be placed against live rates. Odds shown are live reference prices only."
        maintenanceMode={maintenanceMode}
        eventLabel={away ? `${home} vs ${away}` : home}
        onClose={closeSlip}
        onPlace={placeSlip}
      />
    </div>
  )
}
