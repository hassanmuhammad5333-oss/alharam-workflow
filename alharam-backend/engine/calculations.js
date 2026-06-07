'use strict';

const {
  CATEGORY,
  DIVISORS,
  MIN_SECOND_SIZE,
  MARKET_CUT_SIZES,
  STANDARD_ROLL_WIDTHS,
} = require('./constants');

/**
 * Calculate weight per unit (packet for board, ream for paper).
 * @param {number} width  - sheet width in inches
 * @param {number} height - sheet height in inches
 * @param {number} gsm    - grams per square metre
 * @param {string} category - 'board' | 'paper'
 * @returns {number} kg per unit (packet or ream)
 */
function weightPerUnit(width, height, gsm, category) {
  const divisor = DIVISORS[category];
  if (!divisor) throw new Error(`Unknown category: ${category}`);
  return (width * height * gsm) / divisor;
}

/**
 * Validate and normalise the order size.
 * Rule: if the second (shorter) size is below MIN_SECOND_SIZE,
 * double the shorter size and halve the quantity.
 *
 * The "second size" is the smaller of the two dimensions.
 * e.g. 25x18 → second size = 18 < 20 → becomes 25x36, qty/2
 *
 * @param {number} w1   - first dimension
 * @param {number} w2   - second dimension
 * @param {number} qty  - requested quantity
 * @returns {{ w1, w2, qty, wasNormalised, originalW2, originalQty }}
 */
function normaliseSize(w1, w2, qty) {
  const larger  = Math.max(w1, w2);
  const smaller = Math.min(w1, w2);

  if (smaller < MIN_SECOND_SIZE) {
    // double the short side, halve the quantity
    const newSmaller = smaller * 2;
    const newQty     = Math.ceil(qty / 2);
    // preserve original orientation (w1 stays w1)
    const newW1 = w1 === larger  ? larger   : newSmaller;
    const newW2 = w2 === smaller ? newSmaller : larger;
    return {
      w1: newW1,
      w2: newW2,
      qty: newQty,
      wasNormalised: true,
      originalW2: smaller,
      originalQty: qty,
    };
  }

  return { w1, w2, qty, wasNormalised: false };
}

/**
 * Determine which roll widths satisfy the grain constraint.
 * Grain rule: the FIRST size (or a multiple of it) must be the reel width.
 * Multiples checked: 1× (exact), 2× (50" for 25"), 3× (75" for 25")
 *
 * @param {number} firstSize - the grain-sensitive dimension (inches)
 * @returns {number[]} valid reel widths in ascending order
 */
function grainCompatibleWidths(firstSize) {
  return [1, 2, 3]
    .map(m => firstSize * m)
    .filter(w => STANDARD_ROLL_WIDTHS.includes(w));
}

/**
 * How many packets/reams can a single reel produce?
 * @param {number} reelWeightKg
 * @param {number} unitWeightKg - kg per packet or ream
 * @returns {number} floor of (reelWeight / unitWeight)
 */
function packetYield(reelWeightKg, unitWeightKg) {
  return Math.floor(reelWeightKg / unitWeightKg);
}

/**
 * After taking N packets from a reel, what weight remains?
 * @param {number} reelWeightKg
 * @param {number} pktsToTake
 * @param {number} unitWeightKg
 * @returns {number}
 */
function reelBalanceAfterCut(reelWeightKg, pktsToTake, unitWeightKg) {
  return reelWeightKg - pktsToTake * unitWeightKg;
}

/**
 * Split a wide reel into two: the required width + remainder.
 * Weights are proportional to widths.
 *
 * @param {number} sourceWidth   - original reel width (inches)
 * @param {number} sourceWeightKg
 * @param {number} takingWidth   - the width we need (inches)
 * @returns {{ takingWeight, remainderWidth, remainderWeight }}
 */
function slitReel(sourceWidth, sourceWeightKg, takingWidth) {
  if (takingWidth >= sourceWidth) {
    throw new Error(
      `Cannot slit ${sourceWidth}" reel into ${takingWidth}" — taking width must be smaller.`
    );
  }
  const takingWeight    = (sourceWeightKg / sourceWidth) * takingWidth;
  const remainderWidth  = sourceWidth - takingWidth;
  const remainderWeight = sourceWeightKg - takingWeight;
  return { takingWeight, remainderWidth, remainderWeight };
}

/**
 * Is a given roll width a standard marketable size?
 * Used to decide if the slitting remainder is worth keeping in stock.
 */
function isMarketableWidth(widthInches) {
  return STANDARD_ROLL_WIDTHS.includes(widthInches);
}

/**
 * Given a reel of width W, return all valid single-slit options
 * (one cut into exactly two pieces) where:
 *   - takingWidth matches our required width
 *   - remainderWidth is a standard marketable width
 *
 * @param {number} reelWidth      - reel to slit (inches)
 * @param {number} requiredWidth  - width we need (inches)
 * @returns {{ takingWidth, remainderWidth }[]}
 */
function validSlitOptions(reelWidth, requiredWidth) {
  if (requiredWidth >= reelWidth) return [];
  const remainder = reelWidth - requiredWidth;
  if (isMarketableWidth(remainder)) {
    return [{ takingWidth: requiredWidth, remainderWidth: remainder }];
  }
  return [];
}

/**
 * Get the market cut sizes compatible with a given reel width.
 * A size is compatible if its first dimension equals the reel width
 * (we cut sheets whose width equals the reel width).
 *
 * @param {number} reelWidth
 * @returns {[number,number][]} array of [w, h] compatible market sizes
 */
function compatibleMarketSizes(reelWidth) {
  return MARKET_CUT_SIZES.filter(([w]) => w === reelWidth);
}

/**
 * Round a number to N decimal places (avoids floating point noise).
 */
function round(n, decimals = 3) {
  return Math.round(n * 10 ** decimals) / 10 ** decimals;
}

module.exports = {
  weightPerUnit,
  normaliseSize,
  grainCompatibleWidths,
  packetYield,
  reelBalanceAfterCut,
  slitReel,
  isMarketableWidth,
  validSlitOptions,
  compatibleMarketSizes,
  round,
};
