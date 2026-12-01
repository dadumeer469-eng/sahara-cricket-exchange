import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { fetchMe, login as apiLogin } from './api'
import type { User } from './api'

interface AuthState {
  user: User | null
  token: string | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => void
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [token, setToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem('sahara_token')
    } catch {
      return null
    }
  })
  const [loading, setLoading] = useState<boolean>(!!token)

  const refreshUser = useCallback(async () => {
    const t = (() => {
      try {
        return localStorage.getItem('sahara_token')
      } catch {
        return null
      }
    })()
    if (!t) {
      setUser(null)
      return
    }
    try {
      const { user: me } = await fetchMe()
      setUser(me)
    } catch {
      try {
        localStorage.removeItem('sahara_token')
      } catch {
        /* ignore */
      }
      setToken(null)
      setUser(null)
    }
  }, [])

  useEffect(() => {
    if (token) {
      setLoading(true)
      refreshUser().finally(() => setLoading(false))
    } else {
      setLoading(false)
    }
  }, [token, refreshUser])

  const login = useCallback(async (email: string, password: string) => {
    const { accessToken, user: u } = await apiLogin(email, password)
    try {
      localStorage.setItem('sahara_token', accessToken)
    } catch {
      /* ignore */
    }
    setToken(accessToken)
    setUser(u)
  }, [])

  const logout = useCallback(() => {
    try {
      localStorage.removeItem('sahara_token')
    } catch {
      /* ignore */
    }
    setToken(null)
    setUser(null)
  }, [])

  const value = useMemo<AuthState>(
    () => ({ user, token, loading, login, logout, refreshUser }),
    [user, token, loading, login, logout, refreshUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

/** Where each role lands after login (and when it hits a route it may not use). */
export function homePathForRole(role: string | undefined): string {
  if (role === 'admin') return '/admin'
  if (role === 'agent') return '/agent'
  return '/account'
}
