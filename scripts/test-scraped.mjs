// Unit tests for src/scraped.ts — the Puppeteer snapshot contract.
// Run: node scripts/test-scraped.mjs  (Node strips the .ts types; no build step)
// The sample snapshot below is copied from SCRAPED_MARKET_SHAPE.md (the owner's
// ADKR vs MI Emirates values), plus one settled fancy row.
import {
  ballClass,
  fancyCategoryForName,
  freshMatchOddsForEvent,
  isFreshSnapshot,
  isTimeOrDateName,
  matchKeyFor,
  normaliseTeamName,
  ordinal,
  pickScrapedSnapshot,
  scrapedBookmaker,
  scrapedBattingSide,
  scrapedCurrentRunRate,
  scrapedFancyRows,
  scrapedMatchOdds,
  scrapedScoreLines,
} from '../src/scraped.ts'

const sampleData = {
  source: 'wbhbhks5x3.xyz',
  matchKey: 'abu-dhabi-knight-riders-vs-mi-emirates',
  home: 'Abu Dhabi Knight Riders',
  away: 'MI Emirates',
  title: 'Abu Dhabi Knight Riders vs MI Emirates',
  league: 'International League T20 2026',
  venue: 'Zayed Cricket Stadium',
  score: {
    home: { team: 'Abu Dhabi Knight Riders', short: 'ADKR', runs: 112, wickets: 5, overs: '16.0', oversTotal: 20 },
    away: { team: 'MI Emirates', short: 'MIE', runs: 0, wickets: 0, overs: '0.0', oversTotal: 20 },
    statusText: 'Abu Dhabi Knight Riders are 112 for 5, from 16.0 overs',
  },
  winProbability: [
    { team: 'MI Emirates', pct: 73 },
    { team: 'Abu Dhabi Knight Riders', pct: 27 },
  ],
  ballByBall: [
    { over: 16, balls: ['4', '1', '0', '6', '1', '1'] },
    { over: 15, balls: ['6', '0'] },
  ],
  matchOdds: {
    matched: 'PTE45,454,309.56',
    matchedValue: 45454309.56,
    selections: [
      { team: 'Abu Dhabi Knight Riders', back: { price: 3.75, amount: '18,633' }, lay: { price: 3.85, amount: '650' }, suspended: false },
      { team: 'MI Emirates', back: { price: 1.35, amount: '3.15M' }, lay: { price: 1.36, amount: '50,955' }, suspended: false },
    ],
  },
  bookmaker: {
    title: 'Bookmaker Market | Zero Commission',
    selections: [
      { team: 'Abu Dhabi Knight Riders', back: null, lay: null, suspended: true },
      { team: 'MI Emirates', back: { price: 32.5, amount: null }, lay: { price: 34, amount: null }, suspended: false },
    ],
  },
  fancy: [
    { name: '20 Over ADKR', no: { price: 156, amount: '100' }, yes: { price: 157, amount: '100' }, result: null },
    { name: '17 Over ADKR', no: { price: 118, amount: '100' }, yes: { price: 119, amount: '100' }, result: null },
    { name: '16.3 Over ADKR', no: { price: 116, amount: '100' }, yes: { price: 117, amount: '100' }, result: null },
    { name: '6th Wkt ADKR Run Bhav', no: { price: 109, amount: '14' }, yes: { price: 109, amount: '9' }, result: null },
    { name: 'Moeen Ali Run Bhav', no: { price: 44, amount: '15' }, yes: { price: 44, amount: '10' }, result: null },
    { name: 'A Russell Run Bhav', no: { price: 8, amount: '12' }, yes: { price: 8, amount: '8' }, result: null },
    { name: '6th Wkt Caught Out ADKR @ 1', no: { price: 1, amount: '45' }, yes: { price: 1, amount: '30' }, result: null },
    { name: '18th Over Runs Only ADKR', no: { price: 11, amount: '115' }, yes: { price: 11, amount: '85' }, result: null },
    { name: 'LAMBI TOTAL ODD ADKR', no: { price: 1, amount: '102' }, yes: { price: 1, amount: '98' }, result: null },
    { name: 'Current Over Runs (Over 14)', no: null, yes: null, result: 'Over 1.5 (actual 3)' },
  ],
  sectionsFound: { score: true, winProbability: true, ballByBall: true, matchOdds: true, bookmaker: true, fancy: true },
  notes: [],
}

const freshSnap = {
  matchKey: sampleData.matchKey,
  home: 'Abu Dhabi Knight Riders',
  away: 'MI Emirates',
  receivedAt: '2026-11-30T15:30:00.000Z',
  ageSec: 12,
  data: sampleData,
}

let failures = 0
function check(name, cond) {
  if (cond) {
    console.log(`ok   ${name}`)
  } else {
    failures++
    console.log(`FAIL ${name}`)
  }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// --- Matching + freshness ---
check('matchKeyFor slugs both teams', matchKeyFor('Abu Dhabi Knight Riders', 'MI Emirates') === 'abu-dhabi-knight-riders-vs-mi-emirates')
check('normalise strips punctuation/case', normaliseTeamName("Quaid-e-Azam Trophy") === 'quaid e azam trophy')
// Cross-source spellings (1 Dec 2026): Crex "Women" vs reference "W",
// Crex "Warriorz" vs reference "Warriors" — same teams, must match.
check('normalise maps Women -> W', normaliseTeamName('Melbourne Renegades Women') === 'melbourne renegades w')
check('normalise maps Warriorz -> Warriors', normaliseTeamName('Sharjah Warriorz') === 'sharjah warriors')
check('matchKeyFor unifies W/Women spellings', matchKeyFor('Melbourne Renegades Women', 'Brisbane Heat Women') === 'melbourne-renegades-w-vs-brisbane-heat-w')
check('fresh W snapshot matches Women event', pickScrapedSnapshot([{ ...freshSnap, matchKey: 'melbourne-renegades-w-vs-brisbane-heat-w', home: 'Melbourne Renegades W', away: 'Brisbane Heat W' }], 'Melbourne Renegades Women', 'Brisbane Heat Women') !== null)
check('distinct teams still do not match', pickScrapedSnapshot([freshSnap], 'Abu Dhabi Knight Riders', 'Sharjah Warriorz') === null)
check('fresh snapshot picked (ageSec 12)', pickScrapedSnapshot([freshSnap], 'Abu Dhabi Knight Riders', 'MI Emirates') === freshSnap)
check('swapped team order still matches', pickScrapedSnapshot([freshSnap], 'MI Emirates', 'Abu Dhabi Knight Riders') === freshSnap)
check('stale snapshot rejected (ageSec 3600)', pickScrapedSnapshot([{ ...freshSnap, ageSec: 3600 }], 'Abu Dhabi Knight Riders', 'MI Emirates') === null)
check('boundary ageSec 60 is fresh', pickScrapedSnapshot([{ ...freshSnap, ageSec: 60 }], 'Abu Dhabi Knight Riders', 'MI Emirates')?.matchKey === freshSnap.matchKey)
check('boundary ageSec 61 is stale', pickScrapedSnapshot([{ ...freshSnap, ageSec: 61 }], 'Abu Dhabi Knight Riders', 'MI Emirates') === null)
check('empty list -> null', pickScrapedSnapshot([], 'Abu Dhabi Knight Riders', 'MI Emirates') === null)
check('null list -> null', pickScrapedSnapshot(null, 'Abu Dhabi Knight Riders', 'MI Emirates') === null)
check('wrong teams -> null', pickScrapedSnapshot([freshSnap], 'New Zealand', 'India') === null)
check('isFresh: 0s true, -1 false, NaN false', isFreshSnapshot({ ageSec: 0 }) && !isFreshSnapshot({ ageSec: -1 }) && !isFreshSnapshot({ ageSec: NaN }))

// --- Upcoming rates (owner 1 Dec ~10:18): fresh Match Odds for an event,
// live or upcoming alike — same freshness rule, same no-rate = no-show ---
const freshOdds = freshMatchOddsForEvent([freshSnap], 'Abu Dhabi Knight Riders', 'MI Emirates')
check(
  'upcoming rates: fresh snapshot returns Match Odds + Matched',
  freshOdds !== null && freshOdds.matched === 'PTE45,454,309.56' && freshOdds.selections.length === 2
    && freshOdds.selections[0].back?.price === 3.75 && freshOdds.selections[1].lay?.price === 1.36,
)
check('upcoming rates: stale snapshot (ageSec 3600) -> null', freshMatchOddsForEvent([{ ...freshSnap, ageSec: 3600 }], 'Abu Dhabi Knight Riders', 'MI Emirates') === null)
check('upcoming rates: boundary ageSec 61 -> null', freshMatchOddsForEvent([{ ...freshSnap, ageSec: 61 }], 'Abu Dhabi Knight Riders', 'MI Emirates') === null)
check('upcoming rates: boundary ageSec 60 -> odds', freshMatchOddsForEvent([{ ...freshSnap, ageSec: 60 }], 'Abu Dhabi Knight Riders', 'MI Emirates') !== null)
check('upcoming rates: snapshot without matchOdds -> null', freshMatchOddsForEvent([{ ...freshSnap, data: {} }], 'Abu Dhabi Knight Riders', 'MI Emirates') === null)
check('upcoming rates: wrong teams -> null', freshMatchOddsForEvent([freshSnap], 'New Zealand', 'India') === null)
check(
  'upcoming rates: W/Women spelling still matches (Melbourne)',
  freshMatchOddsForEvent(
    [{ ...freshSnap, matchKey: 'melbourne-renegades-w-vs-brisbane-heat-w', home: 'Melbourne Renegades W', away: 'Brisbane Heat W' }],
    'Melbourne Renegades Women',
    'Brisbane Heat Women',
  ) !== null,
)

// --- Score ---
const score = scrapedScoreLines(sampleData)
check('score innings lines', eq(score?.innings, ['ADKR 112/5 (16.0/20 ov)', 'MIE 0/0 (0.0/20 ov)']))
check('score statusText kept', score?.statusText === 'Abu Dhabi Knight Riders are 112 for 5, from 16.0 overs')

// --- Batting side + CRR (data-source rule, owner 1 Dec 11:25) ---
// The batting side is identified ONLY from the reference site's status
// sentence — never from Crex, never guessed. CRR is pure arithmetic on
// the scraped batting side's runs/overs.
const batting = scrapedBattingSide(sampleData)
check('batting side is ADKR from the status sentence', batting?.batting.team === 'Abu Dhabi Knight Riders')
check('batting other side is MI Emirates', batting?.other?.team === 'MI Emirates')
check('CRR 112 runs / 16.0 ov = 7.00', scrapedCurrentRunRate(sampleData) === 7)
check('CRR 112 runs / 16.3 ov = 6.79', scrapedCurrentRunRate({
  score: {
    home: { team: 'Abu Dhabi Knight Riders', short: 'ADKR', runs: 112, wickets: 5, overs: '16.3', oversTotal: 20 },
    away: { team: 'MI Emirates', short: 'MIE', runs: 0, wickets: 0, overs: '0.0', oversTotal: 20 },
    statusText: 'Abu Dhabi Knight Riders are 112 for 5, from 16.3 overs',
  },
}) === 6.79)
check('away side can bat: MI Emirates identified', (() => {
  const found = scrapedBattingSide({
    score: {
      home: { team: 'Abu Dhabi Knight Riders', short: 'ADKR', runs: 150, wickets: 7, overs: '20.0', oversTotal: 20 },
      away: { team: 'MI Emirates', short: 'MIE', runs: 45, wickets: 2, overs: '5.2', oversTotal: 20 },
      statusText: 'MI Emirates are 45 for 2, from 5.2 overs',
    },
  })
  return found?.batting.team === 'MI Emirates' && found?.other?.team === 'Abu Dhabi Knight Riders'
})())
check('CRR away chase 45 / 5.2 ov = 8.44', scrapedCurrentRunRate({
  score: {
    home: { team: 'Abu Dhabi Knight Riders', short: 'ADKR', runs: 150, wickets: 7, overs: '20.0', oversTotal: 20 },
    away: { team: 'MI Emirates', short: 'MIE', runs: 45, wickets: 2, overs: '5.2', oversTotal: 20 },
    statusText: 'MI Emirates are 45 for 2, from 5.2 overs',
  },
}) === 8.44)
check('no status sentence -> batting null, CRR null',
  scrapedBattingSide({ score: { home: sampleData.score.home, away: sampleData.score.away, statusText: null } }) === null
  && scrapedCurrentRunRate({ score: { home: sampleData.score.home, away: sampleData.score.away, statusText: null } }) === null)
check('sentence naming an unknown team -> batting null (never guessed)', scrapedBattingSide({
  score: { home: sampleData.score.home, away: sampleData.score.away, statusText: 'Some Other Team are 10 for 0, from 1.0 overs' },
}) === null)
check('0 overs bowled -> CRR null (no division by zero)', scrapedCurrentRunRate({
  score: {
    home: { team: 'Abu Dhabi Knight Riders', short: 'ADKR', runs: 0, wickets: 0, overs: '0.0', oversTotal: 20 },
    away: { team: 'MI Emirates', short: 'MIE', runs: 0, wickets: 0, overs: '0.0', oversTotal: 20 },
    statusText: 'Abu Dhabi Knight Riders are 0 for 0, from 0.0 overs',
  },
}) === null)
check('empty data -> batting null, CRR null', scrapedBattingSide({}) === null && scrapedCurrentRunRate({}) === null)

// --- Match Odds ---
const odds = scrapedMatchOdds(sampleData)
check('matched string as displayed', odds?.matched === 'PTE45,454,309.56')
check('ADKR back 3.75 / 18,633', odds?.selections[0].back?.price === 3.75 && odds?.selections[0].back?.amount === '18,633')
check('ADKR lay 3.85 / 650', odds?.selections[0].lay?.price === 3.85 && odds?.selections[0].lay?.amount === '650')
check('MI back 1.35 / 3.15M', odds?.selections[1].back?.price === 1.35 && odds?.selections[1].back?.amount === '3.15M')
check('MI lay 1.36 / 50,955', odds?.selections[1].lay?.price === 1.36 && odds?.selections[1].lay?.amount === '50,955')

// --- Bookmaker ---
const book = scrapedBookmaker(sampleData)
check('bookmaker ADKR suspended, no prices', book?.selections[0].suspended === true && book?.selections[0].back === null)
check('bookmaker MI 32.5 / 34, no amounts', book?.selections[1].back?.price === 32.5 && book?.selections[1].lay?.price === 34 && book?.selections[1].back?.amount === null)

// --- Fancy ---
const fancy = scrapedFancyRows(sampleData)
check('all 10 fancy rows kept', fancy.length === 10)
check('first row No 156/100 Yes 157/100', fancy[0].no?.price === 156 && fancy[0].no?.amount === '100' && fancy[0].yes?.price === 157 && fancy[0].yes?.amount === '100')
check('first row not settled, category Over', fancy[0].settled === false && fancy[0].category === 'Over')
check('Moeen Ali row category Popular', fancy[4].category === 'Popular')
check('settled row keeps result, no prices', fancy[9].settled === true && fancy[9].result === 'Over 1.5 (actual 3)' && fancy[9].no === null && fancy[9].yes === null)
check('categories: wicket->Match, innings->Innings',
  fancyCategoryForName('Fall of Next Wicket') === 'Match' &&
  fancyCategoryForName('Innings Total (ADKR)') === 'Innings' &&
  fancyCategoryForName('20 Over ADKR') === 'Over')

// --- Time/date fancy guard (owner 1 Dec 07:18 — fake fancy must never render) ---
// Live NZ vs India snapshot carried five rows named only with times
// ("13:30", "13:40", "18:00", "20:00", "Tomorrow 13:45") — the identical
// five on four other stopped pages — while the reference site has no such
// fancy at all. Such rows are lottery/fixture labels, never markets: they
// are dropped here, so no tab (All included) shows them and no slip can
// ever be opened from one.
check('isTimeOrDateName: pure times', isTimeOrDateName('13:30') && isTimeOrDateName('1:30 PM') && isTimeOrDateName('13:30:00'))
check('isTimeOrDateName: day-word + time', isTimeOrDateName('Tomorrow 13:45') && isTimeOrDateName('Today 09:30') && isTimeOrDateName('Yesterday 18:00'))
check('isTimeOrDateName: time-first fixture label', isTimeOrDateName('13:30 Karachi Region Blues'))
check('isTimeOrDateName: dates', isTimeOrDateName('01 Dec') && isTimeOrDateName('Dec 1') && isTimeOrDateName('01/12/2026') && isTimeOrDateName('2026-12-01'))
check('isTimeOrDateName: real market names kept',
  !isTimeOrDateName('20 Over ADKR') && !isTimeOrDateName('16.3 Over ADKR') && !isTimeOrDateName('1st Wkt SA Adv')
  && !isTimeOrDateName('50 Over SA Adv') && !isTimeOrDateName('Fall of Next Wicket') && !isTimeOrDateName('Ball Running'))
const indiaFancy = {
  fancy: [
    { name: '13:30', no: { price: 1.18, amount: '1.19' }, yes: { price: 6.2, amount: '6.6' } },
    { name: '13:40', no: { price: 1.83, amount: '1.85' }, yes: { price: 2.18, amount: '2.2' } },
    { name: '18:00', no: { price: 1.13, amount: '1.17' }, yes: { price: 7, amount: '10.5' } },
    { name: '20:00', no: { price: 2.18, amount: '2.22' }, yes: { price: 1.81, amount: '1.84' } },
    { name: 'Tomorrow 13:45', no: { price: 2.06, amount: '2.08' }, yes: { price: 1.92, amount: '1.93' } },
  ],
}
check('India stopped-page snapshot: all 5 time rows dropped -> empty fancy', scrapedFancyRows(indiaFancy).length === 0)
const mixedFancy = {
  fancy: [
    { name: '13:30', no: { price: 1.18, amount: '1.19' }, yes: { price: 6.2, amount: '6.6' } },
    { name: '50 Over SA Adv', no: { price: 318, amount: null }, yes: { price: 322, amount: null }, minMax: 'Min/Max 1.00 / 781.00' },
    { name: 'Tomorrow 13:45', no: { price: 2.06, amount: '2.08' }, yes: { price: 1.92, amount: '1.93' } },
    { name: '1st Wkt SA Adv', no: { price: 32, amount: null }, yes: { price: 32, amount: null }, minMax: 'Min/Max 1.00 / 781.00' },
  ],
}
const mixed = scrapedFancyRows(mixedFancy)
check('mixed snapshot: time rows dropped, real rows kept verbatim',
  mixed.length === 2 && mixed[0].name === '50 Over SA Adv' && mixed[1].name === '1st Wkt SA Adv'
  && mixed[0].minMax === 'Min/Max 1.00 / 781.00' && mixed[0].no?.price === 318)
check('slip index is the filtered position (dropped rows shift nothing)',
  mixed[0].index === 0 && mixed[1].index === 1)

// --- Missing sections: degrade, never throw ---
check('empty data: matchOdds null', scrapedMatchOdds({}) === null)
check('empty data: bookmaker null', scrapedBookmaker({}) === null)
check('empty data: fancy []', eq(scrapedFancyRows({}), []))
check('empty data: score null', scrapedScoreLines({}) === null)
check('null score sides -> null', scrapedScoreLines({ score: { home: null, away: null } }) === null)
check('snapshot with empty data still picked (display helpers degrade)', pickScrapedSnapshot([{ ...freshSnap, data: {} }], 'Abu Dhabi Knight Riders', 'MI Emirates') !== null)

// --- Small helpers ---
check('ordinal', ordinal(1) === '1st' && ordinal(2) === '2nd' && ordinal(3) === '3rd' && ordinal(4) === '4th' && ordinal(11) === '11th' && ordinal(12) === '12th' && ordinal(13) === '13th' && ordinal(15) === '15th' && ordinal(16) === '16th' && ordinal(21) === '21st' && ordinal(22) === '22nd' && ordinal(23) === '23rd')
check('ballClass', ballClass('4') === 'four' && ballClass('6') === 'six' && ballClass('W') === 'wicket' && ballClass('wd') === 'extra' && ballClass('nb') === 'extra' && ballClass('1') === '' && ballClass('0') === '')

console.log(failures === 0 ? `\nAll checks passed.` : `\n${failures} check(s) FAILED.`)
process.exit(failures === 0 ? 0 : 1)
