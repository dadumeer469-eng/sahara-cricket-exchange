# Sahara Cricket Exchange

Clean React + Vite + TypeScript frontend, built from scratch. Cricket only.
All money is **play credits** — no real money, no real betting.

## Run locally

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

## Deploy (Vercel)

- Root Directory: this repo root
- Framework preset: Vite
- Environment variable: `REACT_APP_HOST_API=https://sahara-learning-demo-production.up.railway.app`
  (`VITE_API_BASE` is also accepted; both fall back to the Railway URL above.)
- SPA rewrites are in `vercel.json`.

## Backend

Existing Railway backend (unchanged by this repo):
`https://sahara-learning-demo-production.up.railway.app`

Auth is JWT (`Authorization: Bearer <token>`). There is **no public
registration** — `POST /auth/register` is disabled server-side and this
frontend has no Sign up UI. Accounts are created by the admin only
(`/admin` route).

## Logins

- Admin: `admin@sahara.local` / `admin1234`

## Pages

- `/` Home — live-now strip + upcoming matches
- `/in-play` — news ticker + match list with pinning
- `/sports` — all cricket fixtures (live / upcoming / finished)
- `/sports/market/:eventId` — Match Odds (Back/Lay from the exchange book,
  model odds with "—" amount as fallback), Bookmaker Market (honestly
  "Suspend" — no bookmaker feed exists), Fancy Bet (odds only, never invented
  amounts), Premium Cricket tabs, bet slip (exchange Back/Lay offers)
- `/multi` — My Bets / My Offers (cancel an offer)
- `/account` — wallet, transactions
- `/login` — login only
- `/admin` — stats, Create User, users table (Credit / Deduct / Block-Unblock /
  Delete, respecting backend guards), bets + transactions tables, live-match
  status, 5s refresh

## Honesty notes

- Crex (crex.com) is a live-score source only: scores, fixtures, teams and
  match status — it does **not** provide betting odds. Odds come from the
  backend's own model and the exchange book. The backend poller switch from
  Cricbuzz to Crex is a backend change and is not part of this frontend repo.
- "Ball Running" is never shown: the backend has no ball-by-ball state.
- Fancy amounts are never shown: the backend fancy markets carry odds only.
