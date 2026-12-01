import { useState } from 'react'
import type { FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../api'
import { useAuth, homePathForRole } from '../auth'
import { NoticeBanner, ErrorBox } from '../components/Layout'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'

export function Login() {
  const { user, login, loading } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Already signed in (or just logged in — the auth state re-renders us):
  // land on the home for this role.
  if (user) {
    navigate(homePathForRole(user.role), { replace: true })
    return null
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      // login() sets the auth user; the re-render above routes by role
      // (admin → /admin, agent → /agent, player → /account).
      await login(email.trim(), password)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed. Check your email and password.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <NoticeBanner />
      <h1 className="section-title" style={{ marginTop: 4 }}>Log in</h1>
      <p className="muted" style={{ margin: '0 2px 14px' }}>
        Log in to place bets with virtual credits. There is no public registration —
        accounts are created by the admin only.
      </p>

      <form className="card" onSubmit={submit}>
        <div className="field">
          <Label htmlFor="login-email">Email</Label>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            placeholder="you@example.com"
          />
        </div>
        <div className="field">
          <Label htmlFor="login-password">Password</Label>
          <Input
            id="login-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            placeholder="Your password"
          />
        </div>
        {error && <ErrorBox message={error} />}
        <Button className="w-full" type="submit" disabled={busy || loading}>
          {busy ? 'Logging in…' : 'Log in'}
        </Button>
      </form>
    </div>
  )
}
