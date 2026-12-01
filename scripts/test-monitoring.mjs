// Mock tests for the CBVS Slice 3 admin monitoring tab:
// src/api.ts verify fetchers + src/pages/Admin.tsx role gating.
// Run: node scripts/test-monitoring.mjs   (Node >= 22.18 strips types)
// No network, no backend: global fetch is mocked, localStorage is stubbed
// with a test token. Assertions: correct URLs incl. query params, Bearer
// header, response parsing, logs pagination/search param building, 401/403
// surfacing, and the monitoring section being master-only + lazily fetched.

import { readFileSync } from 'node:fs'

let passed = 0
let failed = 0
function check(name, cond, extra = '') {
  if (cond) {
    passed++
    console.log(`  ok  ${name}`)
  } else {
    failed++
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ''}`)
  }
}

// ---------- Mock transport (installed BEFORE importing src/api.ts) ----------

/** Captured fetch calls: { url, method, headers, body }. */
const calls = []

/** path (after the API base) -> { status, body } */
const routes = new Map()

function mockResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  }
}

globalThis.localStorage = {
  getItem: (k) => (k === 'sahara_token' ? 'test-token-123' : null),
  setItem: () => {},
  removeItem: () => {},
}

globalThis.fetch = async (url, init = {}) => {
  calls.push({ url, method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body })
  const u = new URL(url)
  const hit = routes.get(u.pathname)
  if (!hit) return mockResponse(404, { message: 'not mocked' })
  return mockResponse(hit.status, hit.body)
}

const {
  API_BASE,
  ApiError,
  getVerifyHealth,
  getVerifyLogs,
  getVerifyScraper,
  resumeVerification,
  suspendVerification,
} = await import('../src/api.ts')

function lastCall() {
  return calls[calls.length - 1]
}

console.log('admin monitoring (verify fetchers + role gating) tests')

// ---------- GET /admin/verify/health ----------

routes.set('/admin/verify/health', {
  status: 200,
  body: {
    ok: true,
    paused: false,
    service: 'cbvs',
    uptimeSec: 221,
    lastVerificationAt: '2026-12-01T03:30:00.000Z',
    lastRejectionAt: '2026-12-01T03:28:00.000Z',
    totals: { verified: 42, rejected: 3, byReason: { RATE_MISMATCH: 2, RATE_UNAVAILABLE: 1 } },
    latencyMs: { p50: 12, p95: 48, samples: 45 },
    recentRejections: [{ at: '2026-12-01T03:28:00.000Z', reason_code: 'RATE_MISMATCH', event_id: 'ev-1' }],
  },
})
const health = await getVerifyHealth()
check(
  'health: correct URL',
  lastCall().url === `${API_BASE}/admin/verify/health`,
  lastCall().url,
)
check('health: Bearer token header sent', lastCall().headers.Authorization === 'Bearer test-token-123')
check(
  'health: parses paused/totals/byReason/latency',
  health.paused === false &&
    health.totals.verified === 42 &&
    health.totals.rejected === 3 &&
    health.totals.byReason.RATE_MISMATCH === 2 &&
    health.totals.byReason.RATE_UNAVAILABLE === 1 &&
    health.latencyMs.p50 === 12 &&
    health.latencyMs.p95 === 48 &&
    health.latencyMs.samples === 45,
)
check(
  'health: parses lastVerificationAt / lastRejectionAt / recentRejections',
  health.lastVerificationAt === '2026-12-01T03:30:00.000Z' &&
    health.lastRejectionAt === '2026-12-01T03:28:00.000Z' &&
    health.recentRejections[0].reason_code === 'RATE_MISMATCH',
)

// ---------- GET /admin/verify/logs (search + pagination params) ----------

const logsBody = {
  ok: true,
  total: 120,
  limit: 50,
  offset: 100,
  logs: [
    {
      id: 'log-1',
      idempotency_key: 'idem-1',
      user_id: 'u-1',
      event_id: 'ev-1',
      market: 'Match Odds',
      selection: 'India',
      side: 'back',
      odds: 1.85,
      snapshot_match_key: 'india-vs-new-zealand',
      snapshot_received_at: '2026-12-01T03:29:00.000Z',
      result: 'REJECTED',
      reason_code: 'RATE_MISMATCH',
      latency_ms: 23,
      created_at: '2026-12-01T03:29:05.000Z',
    },
  ],
}
routes.set('/admin/verify/logs', { status: 200, body: logsBody })

const logs = await getVerifyLogs({
  limit: 50,
  offset: 100,
  result: 'REJECTED',
  reason: 'RATE_MISMATCH',
  eventId: 'ev-1',
  userId: 'u-1',
})
const logsUrl = new URL(lastCall().url)
check('logs: correct path', logsUrl.pathname === '/admin/verify/logs', logsUrl.pathname)
check('logs: limit param', logsUrl.searchParams.get('limit') === '50')
check('logs: offset param (page 3)', logsUrl.searchParams.get('offset') === '100')
check('logs: result filter param', logsUrl.searchParams.get('result') === 'REJECTED')
check('logs: reason filter param', logsUrl.searchParams.get('reason') === 'RATE_MISMATCH')
check('logs: eventId filter param', logsUrl.searchParams.get('eventId') === 'ev-1')
check('logs: userId filter param', logsUrl.searchParams.get('userId') === 'u-1')
check('logs: Bearer token header sent', lastCall().headers.Authorization === 'Bearer test-token-123')
check(
  'logs: parses total + rows (event/market/selection/side/odds/latency)',
  logs.total === 120 &&
    logs.logs.length === 1 &&
    logs.logs[0].event_id === 'ev-1' &&
    logs.logs[0].market === 'Match Odds' &&
    logs.logs[0].selection === 'India' &&
    logs.logs[0].side === 'back' &&
    logs.logs[0].odds === 1.85 &&
    logs.logs[0].latency_ms === 23 &&
    logs.logs[0].result === 'REJECTED' &&
    logs.logs[0].reason_code === 'RATE_MISMATCH',
)

// Empty params -> no query string at all (never send limit=undefined).
await getVerifyLogs({})
check('logs: empty params send no query string', !lastCall().url.includes('?'), lastCall().url)
await getVerifyLogs()
check('logs: no-arg call sends no query string', !lastCall().url.includes('?'), lastCall().url)

// Pagination: page 1 (offset 0) then page 2 (offset 50) differ only in offset.
await getVerifyLogs({ limit: 50, offset: 0 })
const page1 = new URL(lastCall().url)
await getVerifyLogs({ limit: 50, offset: 50 })
const page2 = new URL(lastCall().url)
check(
  'logs: pagination advances offset 0 -> 50 at limit 50',
  page1.searchParams.get('offset') === '0' &&
    page2.searchParams.get('offset') === '50' &&
    page2.searchParams.get('limit') === '50',
)

// ---------- GET /admin/verify/scraper ----------

routes.set('/admin/verify/scraper', {
  status: 200,
  body: {
    ok: true,
    scraperKeyConfigured: true,
    realMode: true,
    matches: [
      {
        matchKey: 'new-zealand-vs-india',
        home: 'New Zealand',
        away: 'India',
        receivedAt: '2026-12-01T03:30:00.000Z',
        ageSec: 12,
        fresh: true,
        parserVersion: '1.2.9',
        version: '1.2.9',
        seq: 104,
        lastSeq: 104,
        prevSeq: 103,
        seqGap: 0,
        seqGapNote: null,
        marketFlags: { fancy: true, bookmaker: true, premium: false, observed: true },
        fbpQualified: true,
        source: 'reference',
        fancyRows: 14,
      },
      {
        matchKey: 'stale-vs-match',
        home: 'Stale',
        away: 'Match',
        receivedAt: '2026-12-01T03:20:00.000Z',
        ageSec: 612,
        fresh: false,
        parserVersion: '1.2.9',
        version: '1.2.9',
        seq: 88,
        lastSeq: 88,
        prevSeq: 85,
        seqGap: 2,
        seqGapNote: 'missed seq 86-87',
        marketFlags: null,
        fbpQualified: false,
        source: 'reference',
        fancyRows: 0,
      },
    ],
    total: 2,
    freshCount: 1,
    phantomRowsDroppedTotal: 7,
  },
})
const scraper = await getVerifyScraper()
check(
  'scraper: correct URL',
  lastCall().url === `${API_BASE}/admin/verify/scraper`,
  lastCall().url,
)
check(
  'scraper: parses key/realMode/total/freshCount/phantomRows',
  scraper.scraperKeyConfigured === true &&
    scraper.realMode === true &&
    scraper.total === 2 &&
    scraper.freshCount === 1 &&
    scraper.phantomRowsDroppedTotal === 7,
)
check(
  'scraper: parses per-match age/fresh/parser/seq/seqGap/flags',
  scraper.matches[0].ageSec === 12 &&
    scraper.matches[0].fresh === true &&
    scraper.matches[0].parserVersion === '1.2.9' &&
    scraper.matches[0].seq === 104 &&
    scraper.matches[0].seqGap === 0 &&
    scraper.matches[0].marketFlags.fancy === true &&
    scraper.matches[0].marketFlags.bookmaker === true &&
    scraper.matches[0].fbpQualified === true &&
    scraper.matches[1].fresh === false &&
    scraper.matches[1].seqGap === 2 &&
    scraper.matches[1].seqGapNote === 'missed seq 86-87' &&
    scraper.matches[1].marketFlags === null &&
    scraper.matches[1].fbpQualified === false,
)

// ---------- POST /admin/verify/suspend + /admin/verify/resume ----------

routes.set('/admin/verify/suspend', { status: 200, body: { ok: true, verifyPaused: true } })
const suspended = await suspendVerification()
check(
  'suspend: POST to /admin/verify/suspend',
  lastCall().url === `${API_BASE}/admin/verify/suspend` && lastCall().method === 'POST',
  `${lastCall().method} ${lastCall().url}`,
)
check('suspend: parses verifyPaused true', suspended.verifyPaused === true)

routes.set('/admin/verify/resume', { status: 200, body: { ok: true, verifyPaused: false } })
const resumed = await resumeVerification()
check(
  'resume: POST to /admin/verify/resume',
  lastCall().url === `${API_BASE}/admin/verify/resume` && lastCall().method === 'POST',
  `${lastCall().method} ${lastCall().url}`,
)
check('resume: parses verifyPaused false', resumed.verifyPaused === false)

// ---------- 401 / 403 surface honestly (never fake data) ----------

routes.set('/admin/verify/health', { status: 403, body: { message: 'Master admin only.' } })
let threw403 = null
try {
  await getVerifyHealth()
} catch (e) {
  threw403 = e
}
check(
  'health: agent 403 surfaces as ApiError 403',
  threw403 instanceof ApiError && threw403.status === 403 && threw403.message === 'Master admin only.',
  threw403 ? `${threw403.status} ${threw403.message}` : 'no error thrown',
)

routes.set('/admin/verify/health', { status: 401, body: { message: 'Missing token.' } })
let threw401 = null
try {
  await getVerifyHealth()
} catch (e) {
  threw401 = e
}
check(
  'health: unauthenticated 401 surfaces as ApiError 401',
  threw401 instanceof ApiError && threw401.status === 401,
  threw401 ? `${threw401.status}` : 'no error thrown',
)

// No token -> no Authorization header (getToken reads localStorage at call time).
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} }
routes.set('/admin/verify/health', { status: 200, body: { ok: true, paused: false } })
await getVerifyHealth()
check('health: no token -> no Authorization header', !('Authorization' in lastCall().headers))

// ---------- Role gating + lazy fetch (source inspection, Admin.tsx) ----------

const adminSrc = readFileSync(new URL('../src/pages/Admin.tsx', import.meta.url), 'utf8')

function sectionList(src, name) {
  const m = src.match(new RegExp(`${name}: Array<[^>]+> = \\[([\\s\\S]*?)\\]`))
  return m ? m[1] : ''
}
const masterList = sectionList(adminSrc, 'MASTER_SECTIONS')
const agentList = sectionList(adminSrc, 'AGENT_SECTIONS')
check("gating: 'monitoring' is in MASTER_SECTIONS", masterList.includes("{ id: 'monitoring', label: 'Puppeteer Monitoring' }"))
check("gating: 'monitoring' is NOT in AGENT_SECTIONS", !agentList.includes("'monitoring'"))
check(
  "gating: SectionId includes 'monitoring'",
  adminSrc.includes("| 'monitoring'"),
)
check(
  'gating: monitoring render is master-guarded',
  adminSrc.includes("section === 'monitoring' && isMaster"),
)
check(
  'gating: monitoring render block sits after the Risk section',
  adminSrc.indexOf("section === 'risk'") < adminSrc.indexOf("section === 'monitoring'"),
)
// Lazy: the eager load() must never fetch verify data — exactly one call
// site each (inside loadMonitoring), plus the import line (no parens).
const countCalls = (name) => (adminSrc.match(new RegExp(`${name}\\(`, 'g')) ?? []).length
check('lazy: getVerifyHealth called from exactly one place (loadMonitoring)', countCalls('getVerifyHealth') === 1, `count=${countCalls('getVerifyHealth')}`)
check('lazy: getVerifyScraper called from exactly one place (loadMonitoring)', countCalls('getVerifyScraper') === 1, `count=${countCalls('getVerifyScraper')}`)
check('lazy: getVerifyLogs called from exactly one place (loadMonitoring)', countCalls('getVerifyLogs') === 1, `count=${countCalls('getVerifyLogs')}`)
check(
  'lazy: monitoring fetch is NOT in the eager load()',
  !/const load = useCallback\(async \(\) => \{[\s\S]*?getVerifyHealth[\s\S]*?\n  \}, \[user\]\)/.test(adminSrc),
)
check(
  'poll: monitoring re-fetches on a 30s interval while the tab is open',
  adminSrc.includes('window.setInterval(() => loadMonitoring(buildLogParams(logOffsetRef.current)), 30000)'),
)
check(
  'poll: interval is cleared when leaving the tab',
  adminSrc.includes('return () => window.clearInterval(id)'),
)
// Suspend asks for confirmation before pausing verification.
check(
  'suspend: confirmation before suspending',
  adminSrc.includes('window.confirm(') && adminSrc.includes('Suspend bet verification?'),
)
// Alerts derive only from real data — no invented browser-crash event.
check(
  'alerts: no invented browser-crash event',
  !adminSrc.toLowerCase().includes('browser crash'),
)
check(
  'alerts: feed-stale wording says plainly no fresh snapshots',
  adminSrc.includes('no fresh snapshots — scraper feed paused or scraper not running'),
)
// No secret values in the new code.
const apiSrc = readFileSync(new URL('../src/api.ts', import.meta.url), 'utf8')
check(
  'secrets: no SCRAPER_KEY / JWT_SECRET / token value in api.ts or Admin.tsx',
  !/SCRAPER_KEY|JWT_SECRET/.test(apiSrc) &&
    !/SCRAPER_KEY|JWT_SECRET/.test(adminSrc) &&
    !adminSrc.includes('sahara-demo-scraper-key'),
)

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
