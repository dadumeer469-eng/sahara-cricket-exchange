import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, homePathForRole, useAuth } from './auth'
import { Layout, Loading } from './components/Layout'
import { Account } from './pages/Account'
import { Admin } from './pages/Admin'
import { Agent } from './pages/Agent'
import { Home } from './pages/Home'
import { InPlay } from './pages/InPlay'
import { Login } from './pages/Login'
import { Market } from './pages/Market'
import { Multi } from './pages/Multi'
import { Sports } from './pages/Sports'

/**
 * Route guard: unauthenticated users go to /login; a signed-in user whose
 * role is not allowed is sent to their own home (/admin, /agent or /account).
 */
function RequireRole({ roles, children }: { roles: string[]; children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
  if (!user) return <Navigate to="/login" replace />
  if (!roles.includes(user.role)) return <Navigate to={homePathForRole(user.role)} replace />
  return <>{children}</>
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Layout>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/in-play" element={<InPlay />} />
            <Route path="/sports" element={<Sports />} />
            <Route path="/sports/market/:eventId" element={<Market />} />
            <Route path="/multi" element={<Multi />} />
            <Route path="/account" element={<Account />} />
            <Route path="/login" element={<Login />} />
            <Route
              path="/agent"
              element={
                <RequireRole roles={['agent']}>
                  <Agent />
                </RequireRole>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireRole roles={['admin']}>
                  <Admin />
                </RequireRole>
              }
            />
            <Route path="*" element={<Home />} />
          </Routes>
        </Layout>
      </AuthProvider>
    </BrowserRouter>
  )
}
