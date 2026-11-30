import { useCallback, useState } from 'react'
import { ApiError, fetchDemoGames } from '../api'
import type { DemoGame } from '../api'
import { DemoBanner, ErrorBox, Loading, useAutoRefresh } from '../components/Layout'

// Static fallback tiles — clearly labelled demo, no real play, no real money.
const FALLBACK_GAMES: DemoGame[] = [
  { name: 'Coin Toss', title: 'Coin Toss' },
  { name: 'Dice Roll', title: 'Dice Roll' },
  { name: 'Lucky Number', title: 'Lucky Number' },
  { name: 'Cricket Toss', title: 'Cricket Toss' },
]

export function Games() {
  const [games, setGames] = useState<DemoGame[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await fetchDemoGames()
      setGames(data.length > 0 ? data : FALLBACK_GAMES)
      setError(null)
    } catch (e) {
      // Backend demo catalog unavailable — show the labelled fallback tiles.
      setGames(FALLBACK_GAMES)
      setError(e instanceof ApiError ? `Demo catalog unavailable (${e.message}) — showing demo placeholders.` : null)
    } finally {
      setLoaded(true)
    }
  }, [])

  useAutoRefresh(load, 60000)

  const gameName = (g: DemoGame): string =>
    g.name ?? g.title ?? g.gameName ?? (typeof g.id === 'string' ? g.id : 'Demo game')

  return (
    <div>
      <DemoBanner />
      <h1 className="section-title" style={{ marginTop: 4 }}>Games</h1>
      <p className="muted" style={{ margin: '0 2px 12px' }}>
        <span className="demo-tag">DEMO ONLY</span>
        <br />
        Small demo games, virtual credits only. No real money, no real prizes.
      </p>

      {error && <ErrorBox message={error} />}
      {!loaded && <Loading />}
      {note && <div className="card">{note}</div>}

      <div className="game-grid">
        {games.map((g, i) => (
          <div className="game-tile" key={String(g.id ?? gameName(g) + i)}>
            <span className="demo-tag">DEMO</span>
            <div className="game-name">{gameName(g)}</div>
            <div className="game-note">Virtual credits only</div>
            <button
              className="btn btn-sm btn-secondary"
              type="button"
              style={{ marginTop: 8 }}
              onClick={() => setNote(`“${gameName(g)}” is a demo placeholder — play is disabled in this learning build.`)}
            >
              Play (demo)
            </button>
          </div>
        ))}
      </div>
      <p className="muted small" style={{ marginTop: 12 }}>
        The demo games catalog comes from the backend when available; otherwise these labelled
        placeholders are shown. Nothing here takes or pays real money.
      </p>
    </div>
  )
}
