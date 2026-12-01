// Mock tests for the multi-sport grouping + score logic (src/multisport.ts).
// Run: node scripts/test-multisport.mjs   (Node >= 22.18 strips types)
// No network, no backend: sample rows mirror the /sports/live-all contract.
// Assertions: correct sport sections, wickets-remaining math, no-score rows
// render WITHOUT a score line, merge dedupes cricket present in both feeds,
// mis-parsed rows are kept under 'Other', and nothing is invented.

import {
  appliesScrapedRates,
  filterFinishedToday,
  filterLive,
  filterUpcoming,
  groupLiveAll,
  groupMergedRows,
  isFbpQualified,
  isListableUpcoming,
  mergeLiveRows,
  normaliseSport,
  oddsForRow,
  passesLiveGate,
  scoreForRow,
  scoreFromScraped,
  wicketsRemaining,
} from '../src/multisport.ts'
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

const crexNzInd = {
  id: 'cbz-1001',
  sport: 'cricket',
  league: 'India tour of New Zealand',
  home: 'New Zealand',
  away: 'India',
  startTime: '2026-12-01T08:00:00.000Z',
  status: 'live',
  live: true,
  real: true,
  markets: [],
  // Crex-style score: innings array (runs/wickets/overs).
  score: [
    { team: 'NZ', runs: 112, wickets: 5, overs: '16.0' },
    { team: 'IND', runs: 0, wickets: 0, overs: '0.0' },
  ],
  statusText: 'New Zealand are 112 for 5, from 16.0 overs',
  matchFormat: 'T20',
  venue: 'Eden Park',
  // F/B/P gate (owner 1 Dec 08:07–08:10): F+B observed on the reference
  // Highlights list, so this match qualifies for every listing.
  marketFlags: { fancy: true, bookmaker: true, premium: false, observed: true },
  fbpQualified: true,
}

const scrapedNzInd = {
  matchKey: 'new-zealand-vs-india',
  home: 'New Zealand',
  away: 'India',
  title: null,
  sport: 'cricket',
  league: 'India tour of New Zealand',
  venue: 'Eden Park',
  receivedAt: '2026-12-01T00:50:00.000Z',
  ageSec: 12,
  matchOdds: {
    matched: '1,240 credits',
    selections: [
      { team: 'New Zealand', back: { price: 1.85, amount: '500' }, lay: { price: 1.9, amount: '300' }, suspended: false },
      { team: 'India', back: { price: 2.05, amount: '420' }, lay: { price: 2.1, amount: '260' }, suspended: false },
    ],
  },
  data: {
    matchKey: 'new-zealand-vs-india',
    home: 'New Zealand',
    away: 'India',
    score: {
      home: { team: 'New Zealand', short: 'NZ', runs: 112, wickets: 5, overs: '16.0', oversTotal: 20 },
      away: { team: 'India', short: 'IND', runs: 0, wickets: 0, overs: '0.0', oversTotal: 20 },
      statusText: 'New Zealand are 112 for 5, from 16.0 overs',
    },
    matchOdds: {
      matched: '1,240 credits',
      selections: [
        { team: 'New Zealand', back: { price: 1.85, amount: '500' }, lay: { price: 1.9, amount: '300' }, suspended: false },
        { team: 'India', back: { price: 2.05, amount: '420' }, lay: { price: 2.1, amount: '260' }, suspended: false },
      ],
    },
    fancy: [
      { name: '20 Over NZ', no: { price: 1.9, amount: '100' }, yes: { price: 2.0, amount: '90' }, result: null },
    ],
  },
}

const football = {
  matchKey: 'cagliari-vs-ac-milan',
  home: 'Cagliari',
  away: 'AC Milan',
  title: null,
  sport: 'football',
  league: 'Serie A',
  venue: null,
  receivedAt: '2026-12-01T00:50:00.000Z',
  ageSec: 8,
  matchOdds: {
    matched: null,
    selections: [
      { team: 'Cagliari', back: { price: 4.2, amount: '100' }, lay: { price: 4.4, amount: '80' }, suspended: false },
      { team: 'AC Milan', back: { price: 1.75, amount: '900' }, lay: { price: 1.8, amount: '700' }, suspended: false },
    ],
  },
  data: {
    matchKey: 'cagliari-vs-ac-milan',
    home: 'Cagliari',
    away: 'AC Milan',
    score: {
      home: { team: 'Cagliari', short: 'CAG', runs: 1, wickets: null, overs: null, oversTotal: null },
      away: { team: 'AC Milan', short: 'MIL', runs: 0, wickets: null, overs: null, oversTotal: null },
      statusText: 'Cagliari lead AC Milan 1-0',
    },
    matchOdds: { matched: null, selections: [] },
  },
}

const tennis = {
  matchKey: 'rencheli-a-vs-villarreal-dulce-maria',
  home: 'Rencheli, A',
  away: 'Villarreal, Dulce Maria',
  title: null,
  sport: 'tennis',
  league: null,
  venue: null,
  receivedAt: '2026-12-01T00:50:00.000Z',
  ageSec: 30,
  matchOdds: {
    matched: null,
    selections: [
      { team: 'Rencheli, A', back: { price: 1.5, amount: '200' }, lay: { price: 1.55, amount: '150' }, suspended: false },
      { team: 'Villarreal, Dulce Maria', back: { price: 2.6, amount: '120' }, lay: { price: 2.7, amount: '90' }, suspended: false },
    ],
  },
  data: null, // tennis rows may arrive with odds only and no score block
}

const misparsed = {
  matchKey: 'over-vs-under',
  home: 'over',
  away: 'under',
  title: null,
  sport: 'other',
  league: null,
  venue: null,
  receivedAt: '2026-12-01T00:50:00.000Z',
  ageSec: 5,
  matchOdds: null,
  data: null,
}

const staleCricket = {
  ...scrapedNzInd,
  matchKey: 'stale-vs-match',
  home: 'Stale',
  away: 'Match',
  ageSec: 600, // stale: scraper off — odds/score must NOT show as live
}

console.log('multi-sport grouping + score tests')

check('sport labels normalise (soccer -> football)', normaliseSport('soccer') === 'football')
check('unknown sport -> other', normaliseSport('kabaddi') === 'other')

const grouped = groupLiveAll([scrapedNzInd, football, tennis, misparsed])
check('cricket section has 1 row', grouped.cricket.length === 1)
check('football section has 1 row', grouped.football.length === 1)
check('tennis section has 1 row', grouped.tennis.length === 1)
check('mis-parsed row kept under other (never hidden)', grouped.other.length === 1 && grouped.other[0].home === 'over')

check('wickets remaining: 112/5 -> 5 left', wicketsRemaining(5) === 5)
check('wickets remaining: 0/0 -> 10 left', wicketsRemaining(0) === 10)
check('wickets remaining: all out 10 -> 0 left', wicketsRemaining(10) === 0)
check('wickets remaining: unknown -> null (never invented)', wicketsRemaining(null) === null)

const scrapedScore = scoreFromScraped(scrapedNzInd.data, 'cricket')
check('scraped score line matches reference shape', !!scrapedScore && scrapedScore.lines[0] === 'NZ 112/5 (16.0/20 ov) · 5 wkts left', scrapedScore?.lines[0])
check('scraped all-out line shows no remaining', (() => {
  const allOut = scoreFromScraped(
    { score: { home: { team: 'X', short: 'X', runs: 120, wickets: 10, overs: '18.2', oversTotal: 20 }, away: null, statusText: null } },
    'cricket',
  )
  return !!allOut && allOut.lines[0] === 'X 120/10 (18.2/20 ov)'
})())

const merged = mergeLiveRows([crexNzInd], [scrapedNzInd, football, tennis, misparsed])
check('cricket in both feeds merges to ONE row', merged.filter((r) => r.home === 'New Zealand').length === 1)
check('merged row keeps Crex base + scraped overlay', merged[0].crexEvent?.id === 'cbz-1001' && merged[0].liveItem?.matchKey === 'new-zealand-vs-india')
check('merged row is marked Crex-live', merged[0].crexLive === true)
check('non-cricket feed items are DROPPED from the merge (cricket only)', merged.length === 1, `merged=${merged.length}`)

const sections = groupMergedRows(merged)
check(
  'sections are cricket only',
  sections.map((s) => s.sport).join(',') === 'cricket',
  sections.map((s) => s.sport).join(','),
)

const nzRow = merged.find((r) => r.home === 'New Zealand')
const nzScore = nzRow ? scoreForRow(nzRow) : null
// DATA SOURCE RULE (owner 1 Dec 11:25): the row score is the REFERENCE
// SITE's scraped score — never Crex. Same lines scoreFromScraped gives.
check('merged row score is the scraped score (reference site, not Crex)', !!nzScore && nzScore.lines[0] === 'NZ 112/5 (16.0/20 ov) · 5 wkts left', nzScore?.lines[0])
check('merged row score carries the scraped status sentence', !!nzScore && nzScore.statusText === 'New Zealand are 112 for 5, from 16.0 overs', nzScore?.statusText)
check('non-live row with a fresh snapshot: no score (0/0 pre-start never shows as live)', !!nzRow && scoreForRow({ ...nzRow, crexLive: false }) === null)
check('merged row has fresh odds', !!nzRow && (oddsForRow(nzRow)?.length ?? 0) === 2)
check('merged row passes the listing gate (Crex-live)', !!nzRow && passesLiveGate(nzRow))

const crexOnlyRow = mergeLiveRows([crexNzInd], [])[0]
check('Crex-live row passes WITHOUT a scraped snapshot (scraper down)', !!crexOnlyRow && passesLiveGate(crexOnlyRow))
check('Crex-only row (no snapshot): no score — Crex never drives score UI', !!crexOnlyRow && scoreForRow(crexOnlyRow) === null)

const staleRow = mergeLiveRows([], [staleCricket])[0]
check('stale snapshot: no live odds', oddsForRow(staleRow) === null)
check('stale snapshot: no live score', scoreForRow(staleRow) === null)
check('scraped-only row never passes the listing gate (no Crex event)', passesLiveGate(staleRow) === false)
check('scraped-only row is NOT Crex-live', staleRow.crexLive === false)

// Owner 1 Dec 06:05/06:06 — a synthetic (scraper-derived) event that
// slipped into the events feed must never earn a LIVE badge or a live
// listing, even though it carries status 'live' and a fresh snapshot.
const syntheticEvent = {
  ...crexNzInd,
  id: 'scraped-mumbai-vs-warriorz-women',
  home: 'Mumbai',
  away: 'Warriorz Women',
  status: 'live',
  live: true,
  synthetic: true,
}
const syntheticScraped = {
  matchKey: 'mumbai-vs-warriorz-women',
  home: 'Mumbai',
  away: 'Warriorz Women',
  title: null,
  sport: 'cricket',
  league: null,
  venue: null,
  receivedAt: new Date().toISOString(),
  ageSec: 5,
  matchOdds: null,
  data: null,
}
const syntheticRows = mergeLiveRows([syntheticEvent], [syntheticScraped])
check('synthetic event is NOT treated as Crex-live', syntheticRows[0].crexLive === false)
check('synthetic row never passes the listing gate', passesLiveGate(syntheticRows[0]) === false)

// Owner 1 Dec 05:16 / 06:06, regression for the 06:24 sighting — the
// Upcoming section showed matches through Fri 05 Dec (Bangladesh vs
// Ireland, Sri Lanka vs Pakistan, South Africa vs West Indies,
// Australia Women vs India Women, New Zealand Women vs India Women).
// Upcoming lists ONLY fixtures starting on today's PKT date; a live
// multi-day match is never an upcoming row (it passes passesLiveGate).
const nowDec1 = new Date('2026-12-01T06:30:00.000Z') // 11:30 PKT, 1 Dec 2026
// Default flags = qualified F+B (observed), so the date-gate fixtures
// below keep testing the date rule; F/B/P-specific fixtures pass
// explicit flags instead.
const FLAGS_FB = { marketFlags: { fancy: true, bookmaker: true, premium: false, observed: true }, fbpQualified: true }
const FLAGS_FBP = { marketFlags: { fancy: true, bookmaker: true, premium: true, observed: true }, fbpQualified: true }
const mkUpcoming = (id, home, away, startTime, status = 'upcoming', flags = FLAGS_FB) => ({
  id, home, away, startTime, status, live: status === 'live', sport: 'cricket', league: '', real: true, markets: [], ...flags,
})
const upcomingFixtures = [
  mkUpcoming('cbz-1534', 'Karachi Region Blues', 'Peshawar Region Blue', '2026-12-01T04:30:00.000Z'), // today 09:30 PKT
  mkUpcoming('cbz-122S', 'India U19-Women', 'England U19-Women', '2026-12-01T12:30:00.000Z'), // today 17:30 PKT
  mkUpcoming('cbz-ban-ire', 'Bangladesh', 'Ireland', '2026-12-02T04:30:00.000Z'), // Tomorrow 09:30 PKT
  mkUpcoming('cbz-sl-pak', 'Sri Lanka', 'Pakistan', '2026-12-02T04:30:00.000Z'), // Tomorrow
  mkUpcoming('cbz-sa-wi', 'South Africa', 'West Indies', '2026-12-04T04:30:00.000Z'), // Thu 04 Dec
  mkUpcoming('cbz-ausw-indw', 'Australia Women', 'India Women', '2026-12-04T08:00:00.000Z'), // Thu 04 Dec
  mkUpcoming('cbz-nzw-indw', 'New Zealand Women', 'India Women', '2026-12-05T04:30:00.000Z'), // Fri 05 Dec
  mkUpcoming('cbz-12JN', 'New Zealand', 'India', '2026-11-26T22:00:00.000Z', 'live'), // live Test, started 26 Nov
  mkUpcoming('cbz-fin', 'Lahore Region Whites', 'Sialkot Region Blue', '2026-12-01T04:30:00.000Z', 'finished'),
]
const listed = filterUpcoming(upcomingFixtures, nowDec1)
check('upcoming: today-PKT fixtures are listed', listed.length === 2, `listed=${listed.length}`)
check(
  'upcoming: only today-PKT fixtures listed, earliest first',
  listed.map((e) => e.id).join(',') === 'cbz-1534,cbz-122S',
  listed.map((e) => e.id).join(','),
)
check('upcoming: Tomorrow fixture is NOT listed', !listed.some((e) => e.id === 'cbz-ban-ire'))
check('upcoming: Thu 04 Dec fixture is NOT listed', !listed.some((e) => e.id === 'cbz-sa-wi'))
check('upcoming: Fri 05 Dec fixture is NOT listed', !listed.some((e) => e.id === 'cbz-nzw-indw'))
check('upcoming: live Test is NOT an upcoming row', isListableUpcoming(upcomingFixtures[7], nowDec1) === false)
check('upcoming: finished match is NOT an upcoming row', isListableUpcoming(upcomingFixtures[8], nowDec1) === false)
check('upcoming: null / empty input lists nothing', filterUpcoming(null, nowDec1).length === 0 && filterUpcoming([], nowDec1).length === 0)

// ---------- F/B/P gate (owner 1 Dec 08:07–08:10, FINAL) ----------
// ONLY matches carrying F+B, or F+B+P, on the reference Highlights list
// qualify. F-only, B-only, P-only, F+P-without-B do NOT qualify — both
// F AND B must be present; P is optional. Missing flags → unqualified
// (fail-closed: until the backend ships real flags, nothing lists).

const flags = (fancy, bookmaker, premium, observed = true) => ({
  marketFlags: { fancy, bookmaker, premium, observed },
})
check('FBP: F+B qualifies (flags-derived, no boolean)', isFbpQualified(flags(true, true, false)) === true)
check('FBP: F+B+P qualifies (flags-derived, no boolean)', isFbpQualified(flags(true, true, true)) === true)
check('FBP: F-only does NOT qualify', isFbpQualified(flags(true, false, false)) === false)
check('FBP: B-only does NOT qualify', isFbpQualified(flags(false, true, false)) === false)
check('FBP: P-only does NOT qualify', isFbpQualified(flags(false, false, true)) === false)
check('FBP: F+P without B does NOT qualify', isFbpQualified(flags(true, false, true)) === false)
check('FBP: F+B but unobserved does NOT qualify', isFbpQualified(flags(true, true, false, false)) === false)
check('FBP: null marketFlags does NOT qualify', isFbpQualified({ marketFlags: null }) === false)
check('FBP: missing flags does NOT qualify (fail-closed)', isFbpQualified({}) === false)
check('FBP: null / undefined event does NOT qualify', isFbpQualified(null) === false && isFbpQualified(undefined) === false)
check('FBP: explicit fbpQualified boolean wins', isFbpQualified({ fbpQualified: true }) === true)
check('FBP: explicit fbpQualified false wins over qualifying flags', isFbpQualified({ ...flags(true, true, false), fbpQualified: false }) === false)

// Live gate: a qualified live match stays listed (even with no scraped
// snapshot — existing crexOnlyRow check above still passes because the
// fixture now carries F+B flags); an F-only or unflagged live match is hidden.
const liveFOnly = { ...crexNzInd, id: 'cbz-fonly', ...flags(true, false, false), fbpQualified: false }
const liveFOnlyRow = mergeLiveRows([liveFOnly], [])[0]
check('live: F-only live match is HIDDEN from every list', passesLiveGate(liveFOnlyRow) === false)
const liveUnflagged = {
  id: 'cbz-unflag', sport: 'cricket', league: 'Quaid-e-Azam Trophy', home: 'Karachi Region Blues',
  away: 'Peshawar Region Blue', startTime: '2026-12-01T04:30:00.000Z', status: 'live', live: true, real: true, markets: [],
}
const liveUnflaggedRow = mergeLiveRows([liveUnflagged], [])[0]
check('live: unflagged live match (no icons) is HIDDEN', passesLiveGate(liveUnflaggedRow) === false)
check('live: qualified live match stays listed', passesLiveGate(mergeLiveRows([crexNzInd], [])[0]) === true)
check('filterLive: only the qualified live event lists', (() => {
  const listed = filterLive([crexNzInd, liveFOnly, liveUnflagged])
  return listed.length === 1 && listed[0].id === 'cbz-1001'
})())
check('filterLive: null / empty input lists nothing', filterLive(null).length === 0 && filterLive([]).length === 0)

// Upcoming gate: qualified today-PKT fixtures list WITH their start time
// (standing 06:34 rule — no rates, no live mark, start time shown);
// unflagged / F-only fixtures starting today are hidden, including a
// Quaid-e-Azam Trophy fixture with no Highlights icons.
const fbpUpcoming = [
  mkUpcoming('cbz-qea', 'Karachi Region Blues', 'Peshawar Region Blue', '2026-12-01T04:30:00.000Z', 'upcoming', { marketFlags: null }),
  mkUpcoming('cbz-fonly-upc', 'Lahore Region Whites', 'Sialkot Region Blue', '2026-12-01T05:30:00.000Z', 'upcoming', { ...flags(true, false, false), fbpQualified: false }),
  mkUpcoming('cbz-fb-upc', 'New Zealand', 'India', '2026-12-01T08:00:00.000Z', 'upcoming', FLAGS_FB),
  mkUpcoming('cbz-fbp-upc', 'Australia', 'England', '2026-12-01T12:30:00.000Z', 'upcoming', FLAGS_FBP),
  mkUpcoming('cbz-tomorrow-fb', 'Bangladesh', 'Ireland', '2026-12-02T04:30:00.000Z', 'upcoming', FLAGS_FB),
]
const fbpListed = filterUpcoming(fbpUpcoming, nowDec1)
check('upcoming FBP: F+B and F+B+P today fixtures list, earliest first', fbpListed.map((e) => e.id).join(',') === 'cbz-fb-upc,cbz-fbp-upc', fbpListed.map((e) => e.id).join(','))
check('upcoming FBP: unflagged Quaid-e-Azam Trophy fixture today is HIDDEN', !fbpListed.some((e) => e.id === 'cbz-qea'))
check('upcoming FBP: F-only fixture today is HIDDEN', !fbpListed.some((e) => e.id === 'cbz-fonly-upc'))
check('upcoming FBP: qualified TOMORROW fixture is still HIDDEN (date gate unchanged)', !fbpListed.some((e) => e.id === 'cbz-tomorrow-fb'))
check(
  'upcoming FBP: listed rows keep their start time (start-time display rule)',
  fbpListed.length === 2 && fbpListed[0].startTime === '2026-12-01T08:00:00.000Z' && fbpListed[1].startTime === '2026-12-01T12:30:00.000Z',
  JSON.stringify(fbpListed.map((e) => e.startTime)),
)

// Finished gate (Results sections on Home / Sports): qualified finished
// today lists; unflagged finished today does not; finished yesterday does not.
const finishedFixtures = [
  mkUpcoming('cbz-fin-fb', 'Karachi Region Blues', 'Peshawar Region Blue', '2026-12-01T04:30:00.000Z', 'finished', FLAGS_FB),
  mkUpcoming('cbz-fin-unflag', 'Lahore Region Whites', 'Sialkot Region Blue', '2026-12-01T05:30:00.000Z', 'finished', { marketFlags: null }),
  mkUpcoming('cbz-fin-old', 'New Zealand', 'India', '2026-11-30T08:00:00.000Z', 'finished', FLAGS_FB),
]
const finishedListed = filterFinishedToday(finishedFixtures, nowDec1)
check('finished: only qualified finished-today lists', finishedListed.map((e) => e.id).join(',') === 'cbz-fin-fb', finishedListed.map((e) => e.id).join(','))

// ---------- Upcoming rates gate (owner 1 Dec ~10:18) ----------
// A scraped snapshot may be applied to a LIVE or UPCOMING event's market
// page and list rows — never finished, never synthetic. Freshness
// (ageSec <= 60) is enforced separately by pickScrapedSnapshot; this
// gate only decides eligibility. The LIVE badge is untouched (Crex-only).
check('rates gate: live event applies', appliesScrapedRates({ status: 'live', live: true }) === true)
check('rates gate: upcoming event applies', appliesScrapedRates({ status: 'upcoming', live: false }) === true)
check('rates gate: upcoming applies even when live flag is false', appliesScrapedRates(mkUpcoming('cbz-x', 'A', 'B', '2026-12-01T08:00:00.000Z')) === true)
check('rates gate: live event from fixtures applies', appliesScrapedRates(upcomingFixtures[7]) === true)
check('rates gate: finished event does NOT apply', appliesScrapedRates({ status: 'finished', live: false }) === false)
check('rates gate: finished fixture does NOT apply', appliesScrapedRates(upcomingFixtures[8]) === false)
check('rates gate: synthetic live does NOT apply', appliesScrapedRates({ status: 'live', live: true, synthetic: true }) === false)
check('rates gate: synthetic upcoming does NOT apply', appliesScrapedRates({ status: 'upcoming', live: false, synthetic: true }) === false)
check('rates gate: null / undefined does NOT apply', appliesScrapedRates(null) === false && appliesScrapedRates(undefined) === false)

// Deep-link rule: the market page route must still exist and the Market
// page itself must carry NO listing gate — /sports/market/:eventId loads
// for any event id, qualified or not. Guarded by source inspection so a
// future edit that gates the deep link fails loudly here.
const appSrc = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
check('deep link: /sports/market/:eventId route still exists', appSrc.includes('/sports/market/:eventId'))
const marketSrc = readFileSync(new URL('../src/pages/Market.tsx', import.meta.url), 'utf8')
check(
  'deep link: Market page carries no F/B/P gate (no redirect/404 for unqualified ids)',
  !marketSrc.includes('fbpQualified') && !marketSrc.includes('isFbpQualified') && !marketSrc.includes('marketFlags'),
)

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
