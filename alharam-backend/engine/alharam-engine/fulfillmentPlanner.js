'use strict';

/**
 * fulfillmentPlanner.js
 *
 * Given an order (size, qty, gsm, category, grain) and live stock,
 * produces a step-by-step fulfillment plan including:
 *   - which prime reels to use
 *   - which reels to slit and how
 *   - balance reel decisions (< 400 kg)
 *   - final offered quantity (fixed vs flexible)
 *
 * The plan is a pure data structure — no WhatsApp formatting here.
 * The quote formatter (quoteFormatter.js) handles the final message.
 */

const {
  BALANCE_REEL_THRESHOLD_KG,
  DAMAGE_BUFFER_PKTS,
} = require('./constants');

const {
  weightPerUnit,
  normaliseSize,
  grainCompatibleWidths,
  packetYield,
  reelBalanceAfterCut,
  slitReel,
  validSlitOptions,
  round,
} = require('./calculations');

/**
 * @typedef {Object} Reel
 * @property {string}  id          - unique identifier
 * @property {string}  brand
 * @property {number}  width       - inches
 * @property {number}  gsm
 * @property {string}  category    - 'board' | 'paper'
 * @property {number}  weightKg
 * @property {boolean} [isSlitted]
 */

/**
 * @typedef {Object} OrderParams
 * @property {number}  w1          - first dimension (inches)
 * @property {number}  w2          - second dimension (inches)
 * @property {number}  qty         - requested packets/reams
 * @property {number}  gsm
 * @property {string}  category    - 'board' | 'paper'
 * @property {boolean} grainIssue  - true → w1 must match reel width (or multiple)
 * @property {boolean} qtyFixed    - true → cut exactly requested qty; false → flexible
 * @property {string}  [brand]     - brand restriction (null = any)
 */

/**
 * @typedef {Object} FulfillmentStep
 * @property {string} type   - 'prime_reel' | 'slit_and_use' | 'slitted_reel'
 * @property {Reel}   reel
 * @property {number} pktsFromThisReel
 * @property {number} weightUsedKg
 * @property {object} [slitDetail]  - if type === 'slit_and_use'
 * @property {object} [balance]     - balance reel info if any
 */

/**
 * Main planner function.
 *
 * @param {OrderParams} order
 * @param {Reel[]}      stock  - full current stock (prime + slitted reels)
 * @returns {object}           - fulfillment plan
 */
function planFulfillment(order, stock) {
  // ── 1. Normalise size (handle short-side < 20")
  const norm   = normaliseSize(order.w1, order.w2, order.qty);
  const { w1, w2, qty } = norm;
  const unitWt = round(weightPerUnit(w1, w2, order.gsm, order.category));
  const totalWeightNeeded = round(qty * unitWt);

  // ── 2. Filter stock by GSM and category (and optional brand)
  let eligible = stock.filter(r =>
    r.gsm      === order.gsm     &&
    r.category === order.category &&
    (order.brand ? r.brand.toLowerCase() === order.brand.toLowerCase() : true)
  );

  // ── 3. Determine valid reel widths for this order
  //    If grain issue: reel width must be w1 or a multiple (25 → 25, 50, 75)
  //    If no grain:    reel width >= max(w1, w2) so the cut fits
  const minWidth = Math.max(w1, w2);
  let grainWidths = null;
  if (order.grainIssue) {
    grainWidths = grainCompatibleWidths(w1);
  }

  // Separate stock into (a) exactly matching prime, (b) slitted, (c) jumbos for slitting
  const primeMatching = eligible.filter(r =>
    !r.isSlitted && isWidthValid(r.width, w1, order.grainIssue, grainWidths, minWidth)
  );
  const slittedMatching = eligible.filter(r =>
    r.isSlitted && isWidthValid(r.width, w1, order.grainIssue, grainWidths, minWidth)
  );
  const jumbosAvailable = eligible.filter(r =>
    !r.isSlitted && r.width > minWidth
  ).sort((a, b) => a.width - b.width); // prefer narrowest jumbo

  // ── 4. Build fulfillment steps, greedy from best sources
  const steps   = [];
  let remaining = qty;

  // 4a. Use directly-matching prime reels first
  for (const reel of primeMatching) {
    if (remaining <= 0) break;
    const yld  = packetYield(reel.weightKg, unitWt);
    const take = Math.min(yld, remaining);
    const weightUsed = round(take * unitWt);
    const balanceWt  = round(reel.weightKg - weightUsed);

    steps.push({
      type:           'prime_reel',
      reel,
      pktsFromThisReel: take,
      weightUsedKg:   weightUsed,
      balance:        balanceInfo(balanceWt, reel.width, reel),
    });
    remaining -= take;
  }

  // 4b. Use slitted reels that match
  for (const reel of slittedMatching) {
    if (remaining <= 0) break;
    const yld  = packetYield(reel.weightKg, unitWt);
    const take = Math.min(yld, remaining);
    const weightUsed = round(take * unitWt);
    const balanceWt  = round(reel.weightKg - weightUsed);

    steps.push({
      type:           'slitted_reel',
      reel,
      pktsFromThisReel: take,
      weightUsedKg:   weightUsed,
      balance:        balanceInfo(balanceWt, reel.width, reel),
    });
    remaining -= take;
  }

  // 4c. Slit jumbo reels for the remainder
  for (const jumbo of jumbosAvailable) {
    if (remaining <= 0) break;

    // Find the taking width: for grain, must be w1 (or multiples), else w1 if fits
    const takingWidth = chooseTakingWidth(jumbo.width, w1, order.grainIssue, grainWidths);
    if (!takingWidth) continue;

    const opts = validSlitOptions(jumbo.width, takingWidth);
    if (!opts.length) continue; // remainder not marketable — skip this jumbo

    const opt      = opts[0];
    const slitData = slitReel(jumbo.width, jumbo.weightKg, opt.takingWidth);
    const yld      = packetYield(slitData.takingWeight, unitWt);
    const take     = Math.min(yld, remaining);
    const weightUsed = round(take * unitWt);
    const balanceWt  = round(slitData.takingWeight - weightUsed);

    steps.push({
      type:           'slit_and_use',
      reel:           jumbo,
      pktsFromThisReel: take,
      weightUsedKg:   weightUsed,
      slitDetail: {
        takingWidth:     opt.takingWidth,
        takingWeightKg:  round(slitData.takingWeight),
        remainderWidth:  opt.remainderWidth,
        remainderWeightKg: round(slitData.remainderWeight),
      },
      balance: balanceInfo(balanceWt, opt.takingWidth, jumbo),
    });
    remaining -= take;
  }

  // ── 5. Calculate totals
  const totalPktsAvailable = steps.reduce((s, x) => s + x.pktsFromThisReel, 0);
  const shortfall = Math.max(0, qty - totalPktsAvailable);

  // ── 6. Adjust for fixed qty orders (apply damage buffer, trim last step)
  let offeredQty = totalPktsAvailable;
  let adjustedSteps = steps;

  if (order.qtyFixed && shortfall === 0) {
    adjustedSteps = trimToFixedQty(steps, qty, unitWt);
    offeredQty = qty;
  }

  // ── 7. Collect all balance reel decisions needed
  const balanceDecisions = adjustedSteps
    .map(s => s.balance)
    .filter(b => b && b.requiresDecision);

  // ── 8. Collect all slitting actions (new stock entries to create)
  const slittingActions = adjustedSteps
    .filter(s => s.type === 'slit_and_use')
    .map(s => ({
      fromReel:        s.reel,
      takingWidth:     s.slitDetail.takingWidth,
      takingWeightKg:  s.slitDetail.takingWeightKg,
      remainderWidth:  s.slitDetail.remainderWidth,
      remainderWeightKg: s.slitDetail.remainderWeightKg,
      remainderGoesToStock: true,
    }));

  return {
    order: { ...order, w1, w2, qty, wasNormalised: norm.wasNormalised, originalW2: norm.originalW2, originalQty: norm.originalQty },
    unitWeightKg:    unitWt,
    totalWeightNeededKg: totalWeightNeeded,
    steps:           adjustedSteps,
    offeredQty,
    shortfall,
    canFulfill:      shortfall === 0,
    balanceDecisions,
    slittingActions,
  };
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Is this reel width valid for the order?
 */
function isWidthValid(reelWidth, w1, grainIssue, grainWidths, minWidth) {
  if (grainIssue) {
    return grainWidths.includes(reelWidth);
  }
  // No grain constraint: reel must be at least the longer sheet dimension
  return reelWidth >= minWidth;
}

/**
 * Choose the width to take when slitting a jumbo.
 * With grain: must take w1 (or largest grain-valid multiple that fits).
 * Without grain: take w1 if it fits, otherwise take minWidth.
 */
function chooseTakingWidth(jumboWidth, w1, grainIssue, grainWidths) {
  if (grainIssue) {
    // Try largest grain-compatible multiple that fits in the jumbo
    const valid = (grainWidths || [])
      .filter(gw => gw < jumboWidth)
      .sort((a, b) => b - a); // largest first
    return valid[0] || null;
  }
  // No grain: take w1 if it fits
  if (w1 < jumboWidth) return w1;
  return null;
}

/**
 * Build balance reel info for a step.
 */
function balanceInfo(balanceWt, reelWidth, sourceReel) {
  if (balanceWt <= 0) return null;
  const requiresDecision = balanceWt < BALANCE_REEL_THRESHOLD_KG;
  return {
    weightKg:        round(balanceWt),
    reelWidth,
    gsm:             sourceReel.gsm,
    brand:           sourceReel.brand,
    requiresDecision,
    // If requires decision: owner picks cut size. If not: goes to slitted stock.
    disposition:     requiresDecision ? 'owner_decision' : 'return_to_slitted_stock',
  };
}

/**
 * Trim the last step(s) so the total offered qty equals exactly
 * the requested qty + DAMAGE_BUFFER_PKTS.
 * This modifies the balance reel weight of the last step accordingly.
 */
function trimToFixedQty(steps, qty, unitWt) {
  if (!steps.length) return steps;
  const target = qty + DAMAGE_BUFFER_PKTS;
  const current = steps.reduce((s, x) => s + x.pktsFromThisReel, 0);
  if (current <= target) return steps;

  const excess = current - target;
  const result = steps.map((s, i) => ({ ...s })); // shallow clone

  // Walk from last step backwards, returning excess packets
  let toReturn = excess;
  for (let i = result.length - 1; i >= 0 && toReturn > 0; i--) {
    const step = result[i];
    const canReturn = Math.min(step.pktsFromThisReel, toReturn);
    step.pktsFromThisReel -= canReturn;
    const weightReturned = round(canReturn * unitWt);
    step.weightUsedKg    = round(step.weightUsedKg - weightReturned);

    // Recalculate balance for this step
    const originalReelWt = step.slitDetail
      ? step.slitDetail.takingWeightKg
      : step.reel.weightKg;
    const newBalanceWt = round(originalReelWt - step.weightUsedKg);
    step.balance = balanceInfo(newBalanceWt, step.balance?.reelWidth || step.reel.width, step.reel);

    toReturn -= canReturn;
  }

  return result.filter(s => s.pktsFromThisReel > 0);
}

module.exports = { planFulfillment };
