'use strict';

/**
 * quoteFormatter.js
 *
 * Turns a fulfillment plan + customer profile into the exact
 * WhatsApp quote message format Hassan uses.
 */

/**
 * @param {object} plan           - output of planFulfillment()
 * @param {object} customerProfile
 *   @param {string} customerProfile.name
 *   @param {string} customerProfile.invoiceType   - 'with_invoice' | 'without_invoice'
 *   @param {string} customerProfile.packingType   - 'without_packing' | 'with_packing' | 'palletized'
 *   @param {number} customerProfile.ratePerKg     - resolved rate for this gsm/category
 *   @param {boolean} customerProfile.upGramCharge - true if up-gram surcharge applies
 * @returns {string} WhatsApp message text
 */
function formatQuote(plan, customerProfile) {
  const { order, offeredQty, unitWeightKg, canFulfill } = plan;
  const { name, invoiceType, packingType, ratePerKg, upGramCharge } = customerProfile;

  const lines = [];

  lines.push(`FOR ${name.toUpperCase()}`);
  lines.push('');

  // Brand + category heading
  const brandLine = order.brand
    ? `${order.brand.toUpperCase()} ${categoryLabel(order.category).toUpperCase()}`
    : categoryLabel(order.category).toUpperCase();
  lines.push(brandLine);
  lines.push(`${order.gsm} GSM`);
  lines.push('');

  // Size + quantity
  const sizeStr = `${order.w1} x ${order.w2}`;
  const qtyLine = canFulfill
    ? `${sizeStr} - APPROX ${offeredQty} ${unitLabel(order.category).toUpperCase()}`
    : `${sizeStr} - ONLY ${offeredQty} ${unitLabel(order.category).toUpperCase()} AVAILABLE`;
  lines.push(qtyLine);

  // Size normalisation note
  if (order.wasNormalised) {
    lines.push(
      `(Note: size adjusted from ${order.originalW2}" to ${order.w2}" ` +
      `— minimum machine cut is 20". Qty halved accordingly from ${order.originalQty}.)`
    );
  }

  lines.push('');
  lines.push(`RATE @ ${ratePerKg}/-`);
  lines.push(upGramCharge ? 'WITH UP GRAM CHARGE' : 'NO UP GRAM CHARGE');
  lines.push(invoiceLabel(invoiceType));
  lines.push(packingLabel(packingType));

  // Shortfall note
  if (!canFulfill) {
    lines.push('');
    lines.push(`⚠ Full quantity of ${order.qty} pkts not available from current stock.`);
  }

  return lines.join('\n');
}

/**
 * Build the internal working summary (for the owner dashboard / audit trail).
 * Shows every step of the calculation in readable form.
 */
function formatWorkingSummary(plan) {
  const { order, unitWeightKg, steps, offeredQty, slittingActions, balanceDecisions } = plan;

  const lines = [];
  lines.push('── WORKING SUMMARY ──');
  lines.push(`Order: ${order.w1}x${order.w2} - ${order.gsm} GSM (${order.category})`);
  lines.push(`Qty requested: ${order.qty} | Fixed: ${order.qtyFixed ? 'yes' : 'no (flexible)'}`);
  lines.push(`Grain issue: ${order.grainIssue ? 'yes' : 'no'}`);
  lines.push(`Weight per unit: ${unitWeightKg} kg`);
  lines.push(`Total weight needed: ${plan.totalWeightNeededKg} kg`);
  lines.push('');

  steps.forEach((s, i) => {
    lines.push(`Step ${i + 1}: ${stepTypeLabel(s.type)}`);
    lines.push(`  Reel: ${s.reel.brand} ${s.reel.width}" - ${s.reel.gsm} GSM (${s.reel.weightKg} kg)`);

    if (s.slitDetail) {
      lines.push(`  Slit into: ${s.slitDetail.takingWidth}" (${s.slitDetail.takingWeightKg} kg used) + ${s.slitDetail.remainderWidth}" (${s.slitDetail.remainderWeightKg} kg → back to stock)`);
    }

    lines.push(`  Packets from this reel: ${s.pktsFromThisReel}`);
    lines.push(`  Weight used: ${s.weightUsedKg} kg`);

    if (s.balance) {
      const b = s.balance;
      const dispo = b.requiresDecision
        ? `⚠ OWNER DECISION NEEDED (${b.weightKg} kg < 400 kg threshold)`
        : `→ back to slitted stock (${b.weightKg} kg)`;
      lines.push(`  Balance reel: ${b.reelWidth}" ${b.weightKg} kg — ${dispo}`);
    }
    lines.push('');
  });

  lines.push(`TOTAL offered: ${offeredQty} pkts`);

  if (slittingActions.length) {
    lines.push('');
    lines.push('Slitting actions to record in stock:');
    slittingActions.forEach(a => {
      lines.push(`  Remove ${a.fromReel.brand} ${a.fromReel.width}" (${a.fromReel.weightKg} kg)`);
      lines.push(`  Add to slitted stock: ${a.remainderWidth}" ${a.remainderWeightKg} kg`);
    });
  }

  if (balanceDecisions.length) {
    lines.push('');
    lines.push('Balance reel decisions pending (owner must resolve):');
    balanceDecisions.forEach(b => {
      lines.push(`  ${b.brand} ${b.reelWidth}" - ${b.gsm} GSM - ${b.weightKg} kg`);
    });
  }

  return lines.join('\n');
}

// ── Label helpers ─────────────────────────────────────────────────────────────

function categoryLabel(cat) {
  return cat === 'board' ? 'Bleach Board' : 'Art Paper';
}

function unitLabel(cat) {
  return cat === 'board' ? 'pkts' : 'reams';
}

function invoiceLabel(type) {
  const map = {
    with_invoice:    'WITH INVOICE',
    without_invoice: 'WITHOUT INVOICE',
  };
  return map[type] || type.toUpperCase();
}

function packingLabel(type) {
  const map = {
    without_packing: 'WITHOUT PACKING/PALLETIZED/SHILLING WRAP',
    with_packing:    'WITH PACKING',
    palletized:      'WITH PACKING/PALLETIZED',
  };
  return map[type] || type.toUpperCase();
}

function stepTypeLabel(type) {
  const map = {
    prime_reel:   'Use prime reel directly',
    slitted_reel: 'Use existing slitted reel',
    slit_and_use: 'Slit jumbo reel',
  };
  return map[type] || type;
}

module.exports = { formatQuote, formatWorkingSummary };
