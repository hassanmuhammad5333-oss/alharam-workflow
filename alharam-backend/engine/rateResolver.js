'use strict';

/**
 * rateResolver.js
 *
 * Determines the correct per-kg rate for a customer based on:
 *   - customer's rate table (editable by owner)
 *   - order GSM and category
 *
 * Rate table structure per customer:
 * {
 *   board: {
 *     "210":      275,   // exact gsm match
 *     "above210": 272,   // catch-all for gsm > 210
 *   },
 *   paper: {
 *     "any": 310,        // flat rate for all gsm
 *   }
 * }
 */

/**
 * Resolve the rate for an order.
 * @param {object} rateTable  - customer's rate table
 * @param {string} category   - 'board' | 'paper'
 * @param {number} gsm
 * @returns {number} rate per kg in PKR
 */
function resolveRate(rateTable, category, gsm) {
  const catRates = rateTable[category];
  if (!catRates) throw new Error(`No rates configured for category: ${category}`);

  // Exact GSM match first
  if (catRates[String(gsm)] !== undefined) {
    return catRates[String(gsm)];
  }

  // Paper: flat 'any' rate
  if (category === 'paper' && catRates['any'] !== undefined) {
    return catRates['any'];
  }

  // Board: above-210 catch-all
  if (category === 'board') {
    if (gsm > 210 && catRates['above210'] !== undefined) {
      return catRates['above210'];
    }
    if (gsm <= 210 && catRates['upto210'] !== undefined) {
      return catRates['upto210'];
    }
  }

  // Fallback: take first defined rate
  const first = Object.values(catRates)[0];
  if (first !== undefined) return first;

  throw new Error(`Cannot resolve rate for ${category} ${gsm} GSM`);
}

/**
 * Example default rate table for a customer.
 * Owner edits this via the dashboard.
 */
function defaultRateTable() {
  return {
    board: {
      '210':      275,
      'above210': 272,
    },
    paper: {
      'any': 310,
    },
  };
}

module.exports = { resolveRate, defaultRateTable };
