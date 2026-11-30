// Unit tests for src/scraped.ts — the Puppeteer snapshot contract.
// Run: node scripts/test-scraped.mjs  (Node strips the .ts types; no build step)
// The sample snapshot below is copied from SCRAPED_MARKET_SHAPE.md (the owner's
// ADKR vs MI Emirates values), plus one settled fancy row.
import {
  ballClass,
  fancyCategoryForName,
  isFreshSnapshot,
  matchKeyFor,
  modelFancyToDisplay,
  normaliseTeamName,
  ordinal,
  pickScrapedSnapshot,
  scrapedBookmaker,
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
check('fresh snapshot picked (ageSec 12)', pickScrapedSnapshot([freshSnap], 'Abu Dhabi Knight Riders', 'MI Emirates') === freshSnap)
check('swapped team order still matches', pickScrapedSnapshot([freshSnap], 'MI Emirates', 'Abu Dhabi Knight Riders') === freshSnap)
check('stale snapshot rejected (ageSec 3600)', pickScrapedSnapshot([{ ...freshSnap, ageSec: 3600 }], 'Abu Dhabi Knight Riders', 'MI Emirates') === null)
check('boundary ageSec 60 is fresh', pickScrapedSnapshot([{ ...freshSnap, ageSec: 60 }], 'Abu Dhabi Knight Riders', 'MI Emirates')?.matchKey === freshSnap.matchKey)
check('boundary ageSec 61 is stale', pickScrapedSnapshot([{ ...freshSnap, ageSec: 61 }], 'Abu Dhabi Knight Riders', 'MI Emirates') === null)
check('empty list -> null', pickScrapedSnapshot([], 'Abu Dhabi Knight Riders', 'MI Emirates') === null)
check('null list -> null', pickScrapedSnapshot(null, 'Abu Dhabi Knight Riders', 'MI Emirates') === null)
check('wrong teams -> null', pickScrapedSnapshot([freshSnap], 'New Zealand', 'India') === null)
check('isFresh: 0s true, -1 false, NaN false', isFreshSnapshot({ ageSec: 0 }) && !isFreshSnapshot({ ageSec: -1 }) && !isFreshSnapshot({ ageSec: NaN }))

// --- Score ---
const score = scrapedScoreLines(sampleData)
check('score innings lines', eq(score?.innings, ['ADKR 112/5 (16.0/20 ov)', 'MIE 0/0 (0.0/20 ov)']))
check('score statusText kept', score?.statusText === 'Abu Dhabi Knight Riders are 112 for 5, from 16.0 overs')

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

// --- Model fancy conversion (must not crash on missing selections) ---
const modelOpen = modelFancyToDisplay({
  name: 'Current Over Runs (Over 15)', status: 'open', line: 6.5,
  selections: [{ name: 'Under', odds: 2.06 }, { name: 'Over', odds: 1.77 }],
})
check('model open row: No 2.06 Yes 1.77 line 6.5 Over', modelOpen.no?.price === 2.06 && modelOpen.yes?.price === 1.77 && modelOpen.line === 6.5 && modelOpen.category === 'Over' && modelOpen.settled === false)
const modelSettled = modelFancyToDisplay({
  name: 'Current Over Runs (Over 14)', status: 'settled',
  result: { winningSelection: 'Over 1.5', actual: 3 },
})
check('model settled row without selections: no crash, result text', modelSettled.settled === true && modelSettled.result === 'Over 1.5 (actual 3)' && modelSettled.no === null && modelSettled.yes === null)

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
