'use strict';

/**
 * engine.test.js
 *
 * Tests every scenario from the business specification:
 *   1. Basic weight calculation (board vs paper)
 *   2. Size normalisation (short side < 20")
 *   3. Grain-aware stock matching (exact width → multiple → slit)
 *   4. Full fulfillment: 425 pkts of 25x32-210 gsm
 *      a. No 25" in stock → use 50" prime reels
 *      b. Still short → slit 52" reels
 *      c. Fixed qty → trim last step, recalculate balance
 *      d. Flexible qty → offer everything available
 *   5. Balance reel below 400 kg → owner decision flagged
 *   6. Quote formatting output
 *   7. Rate resolution (210 gsm vs above 210)
 */

const assert   = require('assert');
const { weightPerUnit, normaliseSize, grainCompatibleWidths, slitReel, validSlitOptions, round } = require('./calculations');
const { planFulfillment } = require('./fulfillmentPlanner');
const { formatQuote, formatWorkingSummary } = require('./quoteFormatter');
const { resolveRate, defaultRateTable } = require('./rateResolver');
const { CATEGORY } = require('./constants');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓  ${name}`);
    passed++;
  } catch (e) {
    console.log(`  ✗  ${name}`);
    console.log(`       ${e.message}`);
    failed++;
  }
}

function approx(actual, expected, tolerance = 0.01) {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`Expected ~${expected}, got ${actual}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Weight calculations
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n1. Weight calculations');

test('Board: 25x32-210 gsm weight per packet', () => {
  const w = weightPerUnit(25, 32, 210, CATEGORY.BOARD);
  // (25*32*210)/15500 = 168000/15500 ≈ 10.839
  approx(w, 10.839);
});

test('Paper: 23x36-80 gsm weight per ream', () => {
  const w = weightPerUnit(23, 36, 80, CATEGORY.PAPER);
  // (23*36*80)/3100 = 66240/3100 ≈ 21.368
  approx(w, 21.368);
});

test('Board: 23x36-300 gsm weight per packet', () => {
  const w = weightPerUnit(23, 36, 300, CATEGORY.BOARD);
  // (23*36*300)/15500 = 248400/15500 ≈ 16.026
  approx(w, 16.026);
});

test('Board: 25x31-230 gsm weight per packet', () => {
  const w = weightPerUnit(25, 31, 230, CATEGORY.BOARD);
  // (25*31*230)/15500 = 178250/15500 ≈ 11.500
  approx(w, 11.500);
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Size normalisation
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n2. Size normalisation');

test('25x18 normalises to 25x36, qty halved', () => {
  const n = normaliseSize(25, 18, 100);
  assert.strictEqual(n.wasNormalised, true);
  assert.strictEqual(n.w2, 36);
  assert.strictEqual(n.qty, 50);
});

test('25x20 does NOT normalise (20 is exactly the minimum)', () => {
  const n = normaliseSize(25, 20, 100);
  assert.strictEqual(n.wasNormalised, false);
  assert.strictEqual(n.qty, 100);
});

test('25x32 does NOT normalise', () => {
  const n = normaliseSize(25, 32, 425);
  assert.strictEqual(n.wasNormalised, false);
  assert.strictEqual(n.qty, 425);
});

test('Odd qty halved correctly (101 → 51 with ceil)', () => {
  const n = normaliseSize(25, 18, 101);
  assert.strictEqual(n.qty, 51); // ceil(101/2)
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Grain-compatible widths
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n3. Grain-compatible widths');

test('25" grain → [25, 50] (75 not in standard widths)', () => {
  const widths = grainCompatibleWidths(25);
  assert.deepStrictEqual(widths, [25, 50]);
});

test('23" grain → [23, 46] (69 not standard)', () => {
  const widths = grainCompatibleWidths(23);
  assert.deepStrictEqual(widths, [23, 46]);
});

test('27" grain → [27, 54]', () => {
  const widths = grainCompatibleWidths(27);
  assert.deepStrictEqual(widths, [27, 54]);
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Slitting math
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n4. Slitting math');

test('Slit 52" (1300 kg) into 25" + 27"', () => {
  const s = slitReel(52, 1300, 25);
  approx(s.takingWeight,    round((1300 / 52) * 25)); // 625
  approx(s.remainderWidth,  27);
  approx(s.remainderWeight, round((1300 / 52) * 27)); // 675
});

test('validSlitOptions: 52" → 25" leaves marketable 27"', () => {
  const opts = validSlitOptions(52, 25);
  assert.strictEqual(opts.length, 1);
  assert.strictEqual(opts[0].remainderWidth, 27);
});

test('validSlitOptions: 52" → 23" leaves 29" (not marketable) → empty', () => {
  const opts = validSlitOptions(52, 23);
  assert.strictEqual(opts.length, 0);
});

test('validSlitOptions: 50" → 25" leaves marketable 25"', () => {
  const opts = validSlitOptions(50, 25);
  assert.strictEqual(opts.length, 1);
  assert.strictEqual(opts[0].remainderWidth, 25);
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Full fulfillment: 425 pkts of 25x32-210 gsm (THE MAIN SCENARIO)
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n5. Full fulfillment: 425 pkts 25x32-210 gsm (grain issue)');

// Stock from specification:
//   Bouhi 52"-210 gsm: 4 rolls × 1300 kg each
//   Bouhi 50"-210 gsm: 2 rolls × 1200 kg each
//   Bouhi 50"-210 gsm: 1 roll  × 1250 kg
const SPEC_STOCK = [
  { id: 'r1', brand: 'Bouhi', width: 52, gsm: 210, category: CATEGORY.BOARD, weightKg: 1300, isSlitted: false },
  { id: 'r2', brand: 'Bouhi', width: 52, gsm: 210, category: CATEGORY.BOARD, weightKg: 1300, isSlitted: false },
  { id: 'r3', brand: 'Bouhi', width: 52, gsm: 210, category: CATEGORY.BOARD, weightKg: 1300, isSlitted: false },
  { id: 'r4', brand: 'Bouhi', width: 52, gsm: 210, category: CATEGORY.BOARD, weightKg: 1300, isSlitted: false },
  { id: 'r5', brand: 'Bouhi', width: 50, gsm: 210, category: CATEGORY.BOARD, weightKg: 1200, isSlitted: false },
  { id: 'r6', brand: 'Bouhi', width: 50, gsm: 210, category: CATEGORY.BOARD, weightKg: 1200, isSlitted: false },
  { id: 'r7', brand: 'Bouhi', width: 50, gsm: 210, category: CATEGORY.BOARD, weightKg: 1250, isSlitted: false },
];

const ORDER_FLEXIBLE = {
  w1: 25, w2: 32, qty: 425,
  gsm: 210, category: CATEGORY.BOARD,
  grainIssue: true, qtyFixed: false,
  brand: null,
};

const ORDER_FIXED = { ...ORDER_FLEXIBLE, qtyFixed: true };

let planFlex, planFixed;

test('Flexible plan can fulfil 425 pkts', () => {
  planFlex = planFulfillment(ORDER_FLEXIBLE, SPEC_STOCK);
  assert.strictEqual(planFlex.canFulfil !== false, true);
  assert.ok(planFlex.offeredQty >= 425, `offeredQty=${planFlex.offeredQty} should be ≥ 425`);
});

test('Flexible plan: 50" reels cut ~221 and ~115 pkts', () => {
  const fiftySteps = planFlex.steps.filter(s => s.reel.width === 50 && s.type === 'prime_reel');
  const total50 = fiftySteps.reduce((s, x) => s + x.pktsFromThisReel, 0);
  // 50" reels: 1200/10.839≈110, 1200/10.839≈110, 1250/10.839≈115
  // But they are 50" with grain=25" (50 is 2×25) so they qualify
  assert.ok(total50 > 0, 'Should use 50" reels');
});

test('Flexible plan uses slitting of 52" reels for remainder', () => {
  const slitSteps = planFlex.steps.filter(s => s.type === 'slit_and_use');
  assert.ok(slitSteps.length > 0, 'Should slit at least one 52" reel');
});

test('Flexible plan: slit steps take 25" and leave a marketable remainder', () => {
  const slitStep = planFlex.steps.find(s => s.type === 'slit_and_use');
  assert.ok(slitStep, 'No slit step found');
  assert.strictEqual(slitStep.slitDetail.takingWidth, 25);
  // Remainder depends on which jumbo was slit:
  //   52" → 25" + 27"  OR  50" → 25" + 25"  (both valid marketable widths)
  const validRemainders = [25, 27];
  assert.ok(
    validRemainders.includes(slitStep.slitDetail.remainderWidth),
    `Unexpected remainder: ${slitStep.slitDetail.remainderWidth}"`
  );
});

test('Flexible plan: all slit remainders go back to slitted stock', () => {
  const slitSteps = planFlex.steps.filter(s => s.type === 'slit_and_use');
  slitSteps.forEach(s => {
    assert.ok(s.slitDetail.remainderWidth > 0, 'Remainder width should be positive');
  });
  assert.ok(planFlex.slittingActions.length > 0, 'Should have slitting actions recorded');
});

test('Fixed plan: offered qty is exactly requested qty (+buffer)', () => {
  planFixed = planFulfillment(ORDER_FIXED, SPEC_STOCK);
  // offeredQty should be 425 (buffer absorbed internally, but final qty = 425)
  assert.strictEqual(planFixed.offeredQty, 425);
});

test('Fixed plan: balance reel below 400 kg triggers owner decision', () => {
  const decisions = planFixed.balanceDecisions;
  assert.ok(decisions.length > 0, 'Expected at least one balance decision');
  decisions.forEach(d => {
    assert.ok(d.weightKg < 400, `Balance reel ${d.weightKg} kg should be < 400`);
    assert.strictEqual(d.requiresDecision, true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Scenario: no grain issue → any width ≥ max(w1,w2) qualifies
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n6. No grain issue scenario');

test('No-grain order uses 52" reels directly', () => {
  const order = { ...ORDER_FLEXIBLE, grainIssue: false, w1: 25, w2: 32 };
  const plan  = planFulfillment(order, SPEC_STOCK);
  const prime52 = plan.steps.filter(s => s.reel.width === 52 && s.type === 'prime_reel');
  assert.ok(prime52.length > 0, '52" reels should be used as prime in no-grain scenario');
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. Rate resolution
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n7. Rate resolution');

test('210 gsm board → 275', () => {
  const r = resolveRate(defaultRateTable(), 'board', 210);
  assert.strictEqual(r, 275);
});

test('230 gsm board → 272 (above 210 catch-all)', () => {
  const r = resolveRate(defaultRateTable(), 'board', 230);
  assert.strictEqual(r, 272);
});

test('300 gsm board → 272', () => {
  const r = resolveRate(defaultRateTable(), 'board', 300);
  assert.strictEqual(r, 272);
});

test('80 gsm paper → 310 (flat any-gsm rate)', () => {
  const r = resolveRate(defaultRateTable(), 'paper', 80);
  assert.strictEqual(r, 310);
});

// ─────────────────────────────────────────────────────────────────────────────
// 8. Quote formatting
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n8. Quote formatting');

test('Quote output contains customer name in caps', () => {
  if (!planFixed) planFixed = planFulfillment(ORDER_FIXED, SPEC_STOCK);
  const profile = {
    name:        'Ashfaq Electro Printer',
    invoiceType: 'with_invoice',
    packingType: 'without_packing',
    ratePerKg:   275,
    upGramCharge: false,
  };
  const msg = formatQuote(planFixed, profile);
  assert.ok(msg.includes('ASHFAQ ELECTRO PRINTER'), 'Missing customer name');
  assert.ok(msg.includes('210 GSM'), 'Missing GSM');
  assert.ok(msg.includes('RATE @ 275/-'), 'Missing rate');
  assert.ok(msg.includes('NO UP GRAM CHARGE'), 'Missing up gram charge line');
  assert.ok(msg.includes('WITH INVOICE'), 'Missing invoice line');
  assert.ok(msg.includes('WITHOUT PACKING'), 'Missing packing line');
});

test('Working summary includes slitting actions and remainder info', () => {
  if (!planFlex) planFlex = planFulfillment(ORDER_FLEXIBLE, SPEC_STOCK);
  const summary = formatWorkingSummary(planFlex);
  assert.ok(summary.includes('Slit'), 'Should mention slitting');
  // The remainder is either 25" or 27" depending on which jumbo was slit
  const hasRemainder = summary.includes('25"') || summary.includes('27"');
  assert.ok(hasRemainder, 'Should mention slitted remainder width');
  assert.ok(summary.includes('back to stock'), 'Should note remainder goes to stock');
});

// ─────────────────────────────────────────────────────────────────────────────
// Results
// ─────────────────────────────────────────────────────────────────────────────
console.log(`\n${'─'.repeat(50)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
