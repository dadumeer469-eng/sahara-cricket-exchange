// Bet slip bottom sheet (design-spec §3.8 + §7.2).
//
// Fail-closed, exactly like the backend: placing is disabled unless live
// rates are fresh AND an exchange event exists for the match, and a
// RATE_MISMATCH / RATE_UNAVAILABLE rejection from the server is shown
// verbatim with the slip left open.
//
// P/L preview (§7.2, mandatory): three lines recomputed on every keystroke
// and on every price change — profit if the chosen selection wins, loss if
// it loses, and the new position after this bet. Fancy slips use the same
// three lines with the No/Yes outcome in place of the team; the fancy
// price IS a decimal odd, so no invented formula is needed. Place stays
// disabled until the stake is valid (min Rs 10, max = available balance)
// and the price is current — a price change mid-slip requires re-confirm
// via "Use new price" and never places at the stale price.
import { useNavigate } from 'react-router-dom'
import type { User } from '../api'
import { ErrorBox } from './Layout'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Separator } from './ui/separator'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './ui/sheet'
import { formatRs, plClass, slipFigures } from '../positions'

export interface SlipState {
  marketName: string
  selection: string
  side: 'back' | 'lay' | 'no' | 'yes'
  odds: number
  /**
   * Fancy only: the row's index in the snapshot's `data.fancy` array.
   * The live price is resolved by this index, never by `selection` (the
   * live feed names every fancy row "Ball Running"). The offer payload
   * still sends `selection` — the backend validates by name.
   */
  rowIndex?: number
  /** Header label; for overlay-named fancy rows this is "Fancy N". */
  displayName?: string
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
   * False when this match has no exchange event to place against. The slip
   * stays open and honest instead of sending a doomed request.
   */
  bettingAvailable: boolean
  bettingUnavailableReason?: string | null
  maintenanceMode: boolean
  /** e.g. "New Zealand vs India". */
  eventLabel: string
  /** Current per-selection P/L if this selection wins (null = no position). */
  existingIfWins?: number | null
  /** Live scraped price for this slip's selection/side right now. */
  currentOdds?: number | null
  /** Re-confirm path: adopt the changed live price into the slip. */
  onOddsChange?: (odds: number) => void
  onClose: () => void
  onPlace: () => void
}

const QUICK_STAKES = [100, 500, 1000, 5000]
const MIN_STAKE = 10

function sideLabel(side: SlipState['side']): string {
  switch (side) {
    case 'back':
      return 'BACK'
    case 'lay':
      return 'LAY'
    case 'no':
      return 'NO'
    case 'yes':
      return 'YES'
  }
}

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
  existingIfWins,
  currentOdds,
  onOddsChange,
  onClose,
  onPlace,
}: BetSlipSheetProps) {
  const navigate = useNavigate()
  const stakeNum = Number(stake)
  const balance = user?.balance ?? null
  const stakeValid =
    Number.isFinite(stakeNum) &&
    stakeNum >= MIN_STAKE &&
    (balance === null || stakeNum <= balance)
  const isFancy = slip?.marketName === 'Fancy'
  const priceChanged =
    !!slip && currentOdds !== null && currentOdds !== undefined && currentOdds !== slip.odds
  const canPlace = bettingAvailable && liveRatesAvailable && !maintenanceMode

  const figs =
    slip && stakeValid ? slipFigures(slip.side, slip.odds, stakeNum) : null
  const outcomeLabel = slip
    ? isFancy
      ? slip.side === 'yes'
        ? 'Yes'
        : 'No'
      : slip.selection
    : ''
  const oppositeLabel = slip
    ? isFancy
      ? slip.side === 'yes'
        ? 'No'
        : 'Yes'
      : slip.selection
    : ''
  const newPosition =
    figs !== null
      ? (existingIfWins ?? 0) + figs.winFig
      : (existingIfWins ?? null)

  return (
    <Sheet open={slip !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <SheetContent side="bottom" className="sheet mx-auto">
        <div className="slip-handle" aria-hidden="true" />
        {slip && (
          <>
            <span className={`slip-side ${slip.side}`}>{sideLabel(slip.side)}</span>
            <SheetHeader className="gap-1 p-0">
              <SheetTitle className="text-[17px] font-extrabold">
                {slip.marketName === 'Fancy' && !slip.displayName
                  ? 'Fancy market'
                  : slip.displayName ?? slip.selection}
              </SheetTitle>
              <SheetDescription className="slip-sub">
                {slip.marketName}
                {' · '}
                {eventLabel}
              </SheetDescription>
            </SheetHeader>

            {/* Big odds, coloured by side — the price is the slip's headline. */}
            <div className={`slip-odds-box ${slip.side}`}>
              <span className="k">
                {sideLabel(slip.side)} odds · {slip.marketName}
              </span>
              <span className="v">{slip.odds}</span>
            </div>

            {slipDone ? (
              <>
                <div className="card" style={{ marginBottom: 0 }}>{slipDone}</div>
                <div className="sheet-actions">
                  <Button variant="secondary" type="button" className="sheet-btn-light flex-1" onClick={onClose}>
                    Done
                  </Button>
                  <Button type="button" className="flex-1" onClick={() => navigate('/multi')}>
                    View my bets
                  </Button>
                </div>
              </>
            ) : (
              <>
                {priceChanged && currentOdds !== null && currentOdds !== undefined && (
                  <div className="price-changed" role="status">
                    Price changed to {currentOdds}
                    {onOddsChange && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onOddsChange(currentOdds)}
                      >
                        Use new price
                      </Button>
                    )}
                  </div>
                )}
                <div className="field">
                  <Label htmlFor="slip-stake">Stake (Rs)</Label>
                  <Input
                    id="slip-stake"
                    type="number"
                    min={MIN_STAKE}
                    step={1}
                    value={stake}
                    onChange={(e) => onStakeChange(e.target.value)}
                    placeholder="Enter stake (Rs)"
                  />
                  <div className="slip-available">
                    Available: {balance === null ? '—' : `Rs ${balance.toLocaleString('en-US')}`}
                  </div>
                  <div className="quick-stakes">
                    {QUICK_STAKES.map((q) => (
                      <button
                        key={q}
                        type="button"
                        className={`quick-stake${stake === String(q) ? ' active' : ''}`}
                        aria-pressed={stake === String(q)}
                        onClick={() => onStakeChange(String(q))}
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>

                {/* P/L preview (§7.2) — mandatory block, always rendered. */}
                <div className="slip-preview">
                  <div className="slip-preview-line">
                    <span className="k">Profit if {outcomeLabel} wins:</span>
                    <span className={`v ${figs ? plClass(figs.winFig) : ''}`}>
                      {figs ? formatRs(figs.winFig) : '—'}
                    </span>
                  </div>
                  <div className="slip-preview-line">
                    <span className="k">
                      Loss if {isFancy ? `${oppositeLabel} wins` : `${oppositeLabel} loses`}:
                    </span>
                    <span className={`v ${figs ? plClass(figs.loseFig) : ''}`}>
                      {figs ? formatRs(figs.loseFig) : '—'}
                    </span>
                  </div>
                  <Separator />
                  <div className="slip-preview-line">
                    <span className="k">
                      {figs !== null
                        ? `New position if ${outcomeLabel} wins:`
                        : `Current position if ${outcomeLabel} wins:`}
                    </span>
                    <span className={`v ${newPosition !== null ? plClass(newPosition) : ''}`}>
                      {newPosition !== null ? formatRs(newPosition) : '—'}
                    </span>
                  </div>
                </div>

                {slip.side === 'lay' && figs && (
                  <p className="slip-liability">
                    Liability: Rs {Math.round(-figs.winFig).toLocaleString('en-US')}
                  </p>
                )}
                <Separator />
                {!user && (
                  <p className="muted small">
                    You need to log in to place a bet.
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
                {stakeValid === false && stake !== '' && (
                  <p className="muted small" role="status">
                    Stake must be at least Rs {MIN_STAKE}
                    {balance !== null ? ` and no more than your available balance (Rs ${balance.toLocaleString('en-US')})` : ''}.
                  </p>
                )}
                {slipError && <ErrorBox message={slipError} />}
                <div className="sheet-actions">
                  <Button variant="outline" type="button" className="sheet-btn-light flex-1" onClick={onClose}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    className="place-btn flex-1"
                    disabled={placing || !canPlace || !stakeValid || priceChanged}
                    onClick={onPlace}
                  >
                    {placing
                      ? 'Placing…'
                      : !bettingAvailable
                        ? 'Betting not available'
                        : !liveRatesAvailable
                          ? 'Betting paused'
                          : priceChanged
                            ? 'Confirm new price'
                            : user
                              ? `Place ${sideLabel(slip.side)} offer`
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
