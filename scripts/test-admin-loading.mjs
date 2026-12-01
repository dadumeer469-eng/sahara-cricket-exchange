// Admin per-section loading checks (1 Dec 2026 — owner complaint: panel
// stuck on loading for 30 min).
//
// Static source checks, same style as test-monitoring.mjs: the panel must
// have NO global loading gate, every endpoint must run as its own task
// with a timeout, and every section must show its own status + Retry.
// Run: node scripts/test-admin-loading.mjs
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.dirname(fileURLToPath(import.meta.url))
const admin = readFileSync(path.join(root, '..', 'src', 'pages', 'Admin.tsx'), 'utf8')

let passed = 0
let failed = 0
function check(name, ok) {
  if (ok) {
    passed++
    console.log(`  ok  ${name}`)
  } else {
    failed++
    console.log(`  FAIL  ${name}`)
  }
}

console.log('admin per-section loading')

// Strip full-line // comments so a mention inside a comment is not
// mistaken for code.
const code = admin
  .split('\n')
  .filter((line) => !line.trim().startsWith('//'))
  .join('\n')

// 1. No global gate: the whole panel must never hide behind one spinner.
check('no global {!loaded && <Loading />} gate', !code.includes('{!loaded && <Loading />}'))
check('no global {loaded && (} layout gate', !code.includes('{loaded && ('))
check('no loaded state at all', !code.includes('[loaded, setLoaded]'))
check('no setLoaded call', !code.includes('setLoaded('))

// 2. Timeout: a hung endpoint fails instead of hanging its section.
check('safeTimeout helper exists', admin.includes('async function safeTimeout'))
check('timeout is 12s', admin.includes('SECTION_TIMEOUT_MS = 12000'))

// 3. Per-section task structure.
check('loadSection exists', admin.includes('const loadSection = useCallback'))
check('track() settles one endpoint at a time', admin.includes('const track = useCallback'))
check('load() fires every section in parallel', admin.includes('Promise.allSettled(keys.map((key) => loadSection(key, gen, meP)))'))
check('reloadSection exists (per-section Retry)', admin.includes('const reloadSection = useCallback'))
check('generation guard against stale runs', admin.includes('loadGenRef.current'))

// 4. Every section reports its own status.
check('SectionStatus component exists', admin.includes('function SectionStatus('))
const sectionIds = [
  'overview', 'agents', 'players', 'users', 'bets', 'match-reports',
  'markets', 'risk', 'monitoring', 'payments', 'promotions', 'reports',
  'settlements', 'hierarchy', 'settings', 'audit',
]
for (const id of sectionIds) {
  check(`sectionStatus wired for '${id}'`, admin.includes(`sectionStatus('${id}',`))
}

// 5. Nav shows which section is still loading.
check('nav button carries pending marker', admin.includes("pendingCounts[s.id]"))

// 6. Monitoring tab stays lazy (never in the eager load).
check('monitoring section is lazy (no fetches in loadSection)', /case 'monitoring':\s*\n\s*\/\/ Lazy tab/.test(admin))

// 7. No batch waits for the slowest endpoint: loadSection must not await
// a Promise.all of fetches before applying results (allSettled is only
// used to await settlement of already-independent track() tasks).
const loadSectionBody = admin.slice(admin.indexOf('const loadSection'), admin.indexOf('const load = useCallback'))
check('loadSection never awaits a fetch batch', !loadSectionBody.includes('await Promise.all('))

// 8. Shape guard: a 200 response carrying an error OBJECT where an ARRAY
// is expected must fail the section, never crash the panel (1 Dec 2026:
// /admin/topup-requests 200'd an error object in the stub and
// topups.filter crashed the whole panel to a blank page).
check('asArray shape guard exists', code.includes('function asArray'))
const arrayFetches = [
  'fetchAgents()', 'fetchAgentReports()', 'fetchPlayers()', 'fetchAdminUsers()',
  'fetchAdminBets()', 'fetchAdminMatches()', 'fetchAdminEvents()', 'fetchTopupRequests()',
  'fetchAdminTransactions()', 'fetchPromotions()', 'fetchSettlements()', 'fetchAuditLog(100)',
]
for (const f of arrayFetches) {
  check(`array guard on ${f}`, code.includes(`${f}.then((v) => asArray(v,`))
}
check('tree unwrap guarded', code.includes("asArray(tr?.tree, 'tree')"))
check('verify logs unwrap guarded', code.includes("asArray(l?.logs, 'verifyLogs')"))
check('track catches apply() throws', code.includes('try {\n            apply(v)'))

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
