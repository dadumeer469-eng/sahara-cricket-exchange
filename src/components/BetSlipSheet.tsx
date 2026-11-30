import { useNavigate } from 'react-router-dom'
import type { User } from '../api'
import { ErrorBox } from './Layout'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Separator } from './ui/separator'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './ui/sheet'

export interface SlipState {
  marketName: string
  selection: string
  side: 'back' | 'lay'
  odds: number
}

interface BetSlipSheetProps {
  slip: SlipState | null
  stake: string
  onStakeChange: (v: string) => void
  placing: boolean
  slipError: string | null
  slipDone: string | null
  user: User | null
  /** False when no FRESH scraped snapshot exists — betting is paused. */
  liveRatesAvailable: boolean
  /**
   * False when this match has no exchange event to place against (scraped-only
   * matches: the offer endpoint needs a cbz-* event in the backend DB). The
   * slip stays open and honest instead of sending a doomed request.
   */
  bettingAvailable: boolean
  bettingUnavailableReason?: string | null
  maintenanceMode: boolean
  /** e.g. "New Zealand vs India". */
  eventLabel: string
  onClose: () => void
  onPlace: () => void
}

/**
 * The bet slip, shared by the cricket market page and the scraped-only
 * market page. Fail-closed, exactly like the backend: placing is disabled
 * unless live rates are fresh AND an exchange event exists for the match,
 * and a RATE_MISMATCH / RATE_UNAVAILABLE rejection from the server is shown
 * verbatim with the slip left open.
 */
export function BetSlipSheet({
  slip,
  stake,
  onStakeChange,
  placing,
  slipError,
  slipDone,
  user,
  liveRatesAvailable,
  bettingAvailable,
  bettingUnavailableReason,
  maintenanceMode,
  eventLabel,
  onClose,
  onPlace,
}: BetSlipSheetProps) {
  const navigate = useNavigate()
  const stakeNum = Number(stake)
  const stakeValid = Number.isFinite(stakeNum) && stakeNum >= 1
  const backReturn = stakeValid && slip ? stakeNum * slip.odds : 0
  const backProfit = stakeValid && slip ? stakeNum * (slip.odds - 1) : 0
  const layLiability = stakeValid && slip ? stakeNum * (slip.odds - 1) : 0
  const canPlace = bettingAvailable && liveRatesAvailable && !maintenanceMode

  return (
    <Sheet open={slip !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <SheetContent side="bottom" className="sheet mx-auto">
        {slip && (
          <>
            <span className={`slip-side ${slip.side}`}>{slip.side === 'back' ? 'BACK' : 'LAY'}</span>
            <SheetHeader className="gap-1 p-0">
              <SheetTitle className="text-[17px] font-extrabold">{slip.selection}</SheetTitle>
              <SheetDescription className="text-[13px] text-[var(--muted)]">
                {slip.marketName} · {eventLabel} · Odds {slip.odds}
              </SheetDescription>
            </SheetHeader>

            {slipDone ? (
              <>
                <div className="card" style={{ marginBottom: 0 }}>{slipDone}</div>
                <div className="sheet-actions">
                  <Button variant="secondary" type="button" className="flex-1" onClick={onClose}>
                    Done
                  </Button>
                  <Button type="button" className="flex-1" onClick={() => navigate('/multi')}>
                    View my bets
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="field">
                  <Label htmlFor="slip-stake">Stake (credits, demo)</Label>
                  <Input
                    id="slip-stake"
                    type="number"
                    min={1}
                    step={1}
                    value={stake}
                    onChange={(e) => onStakeChange(e.target.value)}
                    placeholder="100"
                  />
                </div>
                <div className="slip-figures">
                  {slip.side === 'back' ? (
                    <>
                      <div className="slip-figure">
                        <div className="k">Return if wins</div>
                        <div className="v">{stakeValid ? backReturn.toFixed(2) : '—'}</div>
                      </div>
                      <div className="slip-figure">
                        <div className="k">Profit</div>
                        <div className="v">{stakeValid ? backProfit.toFixed(2) : '—'}</div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="slip-figure">
                        <div className="k">Liability</div>
                        <div className="v">{stakeValid ? layLiability.toFixed(2) : '—'}</div>
                      </div>
                      <div className="slip-figure">
                        <div className="k">Win if selection loses</div>
                        <div className="v">{stakeValid ? stakeNum.toFixed(2) : '—'}</div>
                      </div>
                    </>
                  )}
                </div>
                <Separator />
                {!user && (
                  <p className="muted small">
                    You need to log in to place a bet. Demo login: demo@sahara.local / demo1234.
                  </p>
                )}
                {!bettingAvailable && bettingUnavailableReason && (
                  <p className="muted small" role="status">
                    {bettingUnavailableReason}
                  </p>
                )}
                {bettingAvailable && !liveRatesAvailable && (
                  <p className="muted small" role="status">
                    Live rates unavailable — betting is paused for this match. Betting resumes
                    when live rates return.
                  </p>
                )}
                {slipError && <ErrorBox message={slipError} />}
                <div className="sheet-actions">
                  <Button variant="outline" type="button" className="flex-1" onClick={onClose}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    className="flex-1"
                    disabled={placing || !canPlace || !stakeValid}
                    onClick={onPlace}
                  >
                    {placing
                      ? 'Placing…'
                      : !bettingAvailable
                        ? 'Betting not available for this match'
                        : !liveRatesAvailable
                          ? 'Live rates unavailable — betting paused'
                          : user
                            ? `Place ${slip.side === 'back' ? 'Back' : 'Lay'} offer`
                            : 'Log in to place'}
                  </Button>
                </div>
              </>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
