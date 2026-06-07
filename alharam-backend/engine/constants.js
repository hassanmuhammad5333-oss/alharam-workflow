'use strict';

const CATEGORY = {
  BOARD: 'board',
  PAPER: 'paper',
};

/**
 * Weight per unit formulas
 * Board/FBB:  (w * h * gsm) / 15500  → kg per packet
 * Paper:      (w * h * gsm) / 3100   → kg per ream
 */
const DIVISORS = {
  [CATEGORY.BOARD]: 15500,
  [CATEGORY.PAPER]: 3100,
};

/**
 * Standard market roll widths (inches).
 * Used for:
 *  1. Checking if a grain-matching width exists in stock
 *  2. Validating the leftover after slitting (is it a "marketable" width?)
 */
const STANDARD_ROLL_WIDTHS = [
  20, 22, 23, 25, 27, 28, 30, 36,
  40, 42, 44, 46, 50, 52, 54, 56,
  57, 60, 62, 63,
];

/**
 * Market cut sizes (inches) [width, height].
 * Used when a balance reel falls below 400 kg — the owner
 * chooses which of the compatible sizes to cut it into.
 */
const MARKET_CUT_SIZES = [
  [20, 30],
  [22, 28],
  [23, 36],
  [25, 30],
  [25, 36],
  [27, 34],
  [28, 44],
  [30, 40],
  [30, 50],
  [31, 43],
  [36, 50],
];

/**
 * Minimum second (short) side a cutting machine can handle.
 * Below this, we double the short side and halve the quantity.
 */
const MIN_SECOND_SIZE = 20;

/**
 * If a balance reel's weight drops below this threshold,
 * it must be cut to a market size (owner decides which).
 */
const BALANCE_REEL_THRESHOLD_KG = 400;

/**
 * Safety buffer packets added to "fixed qty" orders
 * to account for damage sheets during cutting.
 */
const DAMAGE_BUFFER_PKTS = 2;

module.exports = {
  CATEGORY,
  DIVISORS,
  STANDARD_ROLL_WIDTHS,
  MARKET_CUT_SIZES,
  MIN_SECOND_SIZE,
  BALANCE_REEL_THRESHOLD_KG,
  DAMAGE_BUFFER_PKTS,
};
