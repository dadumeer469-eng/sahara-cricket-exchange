import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { fetchMyOffers, fetchPublicSettings, fetchWallet } from '../api'
import type { SiteSettings } from '../api'
import { useAuth } from '../auth'

export function triggerRefresh() {
  window.dispatchEvent(new Event('sahara:refresh'))
}

let cachedSettings: SiteSettings | null = null

/** Site settings (announcement + maintenance mode). Fails silently — never crashes a page. */
export function useSiteSettings(): SiteSettings | null {
  const [settings, setSettings] = useState<SiteSettings | null>(cachedSettings)
  useEffect(() => {
    let live = true
    fetchPublicSettings()
      .then((s) => {
        cachedSettings = s
        if (live) setSettings(s)
      })
      .catch(() => {
        /* Settings endpoint unavailable — render nothing extra. */
      })
    return () => {
      live = false
    }
  }, [])
  return settings
}

/** Re-run `fn` every `ms` and whenever the top-bar refresh button is tapped. */
export function useAutoRefresh(fn: () => void, ms = 30000) {
  // Bug 2 hardening: the interval must always call the LATEST `fn`, not the
  // one captured at mount. The old effect closed over the mount-time
  // callback, so after a client-side navigation (e.g. market A -> market
  // B) the poll kept fetching market A while the URL said B — a stale
  // match's data on the wrong page. A ref tracks the latest callback.
  const fnRef = useRef(fn)
  fnRef.current = fn
  useEffect(() => {
    const tick = () => fnRef.current()
    tick()
    const id = window.setInterval(tick, ms)
    const onRefresh = () => fnRef.current()
    window.addEventListener('sahara:refresh', onRefresh)
    return () => {
      window.clearInterval(id)
      window.removeEventListener('sahara:refresh', onRefresh)
    }
  }, [ms])
}

function TopBar() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [balance, setBalance] = useState<number | null>(null)
  const [exposure, setExposure] = useState<number>(0)

  const load = useCallback(async () => {
    if (!user) {
      setBalance(null)
      setExposure(0)
      return
    }
    try {
      const w = await fetchWallet()
      setBalance(w.balance)
    } catch {
      setBalance(user.balance)
    }
    try {
      const offers = await fetchMyOffers()
      const open = offers.filter((o) => o.status !== 'cancelled' && o.status !== 'settled')
      setExposure(open.reduce((sum, o) => sum + (o.stake || 0), 0))
    } catch {
      setExposure(0)
    }
  }, [user])

  useEffect(() => {
    load()
    const onRefresh = () => load()
    window.addEventListener('sahara:refresh', onRefresh)
    return () => window.removeEventListener('sahara:refresh', onRefresh)
  }, [load])

  return (
    <header className="topbar">
      <button className="topbar-bets" onClick={() => navigate('/multi')} type="button">
        <span className="coin" aria-hidden="true">$</span> Bets
      </button>
      <div className="topbar-right">
        <div className="topbar-balance">
          <span className="topbar-label">Main</span>
          <strong>{balance === null ? '—' : balance.toLocaleString('en-US')}</strong>
          <span className="topbar-unit">credits</span>
        </div>
        <div className="topbar-exposure">
          <span className="topbar-label">Exposure</span>
          <strong>{exposure.toFixed(2)}</strong>
        </div>
        <button className="icon-btn" onClick={triggerRefresh} type="button" aria-label="Refresh" title="Refresh">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <path d="M21 3v6h-6" />
          </svg>
        </button>
        <button className="icon-btn" onClick={() => navigate('/account')} type="button" aria-label="Settings" title="Account settings">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3.2" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
      </div>
    </header>
  )
}

const NAV_ITEMS = [
  {
    to: '/',
    label: 'Home',
    icon: (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V21h14V9.5" />
      </svg>
    ),
  },
  {
    to: '/in-play',
    label: 'In-Play',
    icon: (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    ),
  },
  {
    to: '/sports',
    label: 'Sports',
    icon: (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18M3.5 9h17M3.5 15h17" />
      </svg>
    ),
  },
  {
    to: '/multi',
    label: 'Multi',
    icon: (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m12 3 9 5-9 5-9-5 9-5z" />
        <path d="m3 13 9 5 9-5" />
      </svg>
    ),
  },
  {
    to: '/account',
    label: 'Account',
    icon: (
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" />
      </svg>
    ),
  },
]

function BottomNav() {
  const { user } = useAuth()
  const items = [...NAV_ITEMS]
  if (user?.role === 'agent') {
    items.push({
      to: '/agent',
      label: 'Agent',
      icon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 20c1-3 3.5-4.5 6.5-4.5s5.5 1.5 6.5 4.5" />
          <path d="M16 4.5a3.5 3.5 0 0 1 0 7M17.5 15.5c2 .6 3.5 2 4 4.5" />
        </svg>
      ),
    })
  }
  if (user?.role === 'admin') {
    items.push({
      to: '/admin',
      label: 'Admin',
      icon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 2 4 5.5v5.6c0 5 3.4 8.6 8 10.4 4.6-1.8 8-5.4 8-10.4V5.5L12 2z" />
          <path d="m8.5 12 2.5 2.5 4.5-5" />
        </svg>
      ),
    })
  }
  return (
    <nav className="bottomnav" aria-label="Main navigation">
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          className={({ isActive }) => `bottomnav-item${isActive ? ' active' : ''}`}
        >
          {item.icon}
          <span>{item.label}</span>
        </NavLink>
      ))}
    </nav>
  )
}

export function Layout({ children }: { children: ReactNode }) {
  const settings = useSiteSettings()
  return (
    <div className="app-shell">
      <TopBar />
      {settings?.announcement ? (
        <div className="announcement-banner" role="status">
          {settings.announcement}
        </div>
      ) : null}
      {settings?.maintenanceMode ? (
        <div className="maintenance-banner" role="status">
          Maintenance mode is on — placing bets is currently disabled.
        </div>
      ) : null}
      <main className="page">{children}</main>
      <BottomNav />
    </div>
  )
}

// Notice banner removed (owner order, 1 Dec 2026): the disclaimer text
// no longer appears anywhere on the site. The component is kept as a
// no-op so existing imports (incl. Admin/Agent pages, owned by another
// agent) keep compiling.
export function NoticeBanner() {
  return null
}

export function ErrorBox({ message }: { message: string }) {
  return <div className="error-box" role="alert">{message}</div>
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="loading">{label}</div>
}
