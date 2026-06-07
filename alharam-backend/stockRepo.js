'use strict';

const { query, withTransaction } = require('./db');

/**
 * Fetch all active (unconsumed) reels from stock.
 * Returns them in the format the fulfillment engine expects.
 */
async function getActiveStock(filters = {}) {
  const conditions = ['consumed_at IS NULL'];
  const params = [];

  if (filters.category) {
    params.push(filters.category);
    conditions.push(`category = $${params.length}`);
  }
  if (filters.gsm) {
    params.push(filters.gsm);
    conditions.push(`gsm = $${params.length}`);
  }
  if (filters.brand) {
    params.push(filters.brand.toLowerCase());
    conditions.push(`LOWER(brand) = $${params.length}`);
  }

  const sql = `
    SELECT
      id,
      brand,
      width_inches  AS width,
      gsm,
      category,
      weight_kg     AS "weightKg",
      is_slitted    AS "isSlitted",
      source_reel_id,
      batch_date,
      notes
    FROM stock_reels
    WHERE ${conditions.join(' AND ')}
    ORDER BY is_slitted ASC, width_inches ASC, weight_kg DESC
  `;

  const res = await query(sql, params);
  return res.rows;
}

/**
 * Insert a single reel into stock.
 */
async function insertReel({ brand, widthInches, gsm, category, weightKg, isSlitted = false, sourceReelId = null, notes = null }) {
  const res = await query(
    `INSERT INTO stock_reels (brand, width_inches, gsm, category, weight_kg, is_slitted, source_reel_id, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [brand, widthInches, gsm, category, weightKg, isSlitted, sourceReelId, notes]
  );
  return res.rows[0].id;
}

/**
 * Bulk-insert reels (after stock upload confirmation).
 * Replaces today's prime reels with the new upload.
 */
async function bulkReplaceStock(reels) {
  return withTransaction(async (client) => {
    // Soft-delete all prime reels from today's batch date
    await client.query(`
      UPDATE stock_reels
      SET consumed_at = NOW()
      WHERE is_slitted = FALSE
        AND consumed_at IS NULL
        AND batch_date = CURRENT_DATE
    `);

    // Insert the new batch
    for (const reel of reels) {
      await client.query(
        `INSERT INTO stock_reels (brand, width_inches, gsm, category, weight_kg, is_slitted, notes)
         VALUES ($1, $2, $3, $4, $5, FALSE, $6)`,
        [reel.brand, reel.widthInches, reel.gsm, reel.category, reel.weightKg, reel.notes || null]
      );
    }

    return { replaced: reels.length };
  });
}

/**
 * Mark a reel as consumed (fully used up).
 */
async function markConsumed(reelId) {
  await query(
    `UPDATE stock_reels SET consumed_at = NOW() WHERE id = $1`,
    [reelId]
  );
}

/**
 * Apply a fulfillment plan to the database:
 *   - Mark used prime reels as consumed
 *   - Create new slitted reel entries for remainders going to stock
 *   - Reduce weights where partial use
 *
 * This is called after a quote is sent and confirmed.
 */
async function applyFulfillmentPlan(plan) {
  return withTransaction(async (client) => {
    for (const step of plan.steps) {
      if (step.type === 'prime_reel' || step.type === 'slitted_reel') {
        // If fully consumed, mark it
        if (!step.balance || step.balance.weightKg <= 0) {
          await client.query(
            `UPDATE stock_reels SET consumed_at = NOW() WHERE id = $1`,
            [step.reel.id]
          );
        } else {
          // Partial use — update weight
          await client.query(
            `UPDATE stock_reels SET weight_kg = $1 WHERE id = $2`,
            [step.balance.weightKg, step.reel.id]
          );
        }
      }

      if (step.type === 'slit_and_use') {
        // Mark the original jumbo as consumed
        await client.query(
          `UPDATE stock_reels SET consumed_at = NOW() WHERE id = $1`,
          [step.reel.id]
        );

        // Insert the remainder as a new slitted reel (goes back to stock)
        if (step.slitDetail.remainderWeightKg > 0) {
          const { rows } = await client.query(
            `INSERT INTO stock_reels
               (brand, width_inches, gsm, category, weight_kg, is_slitted, source_reel_id)
             VALUES ($1, $2, $3, $4, $5, TRUE, $6)
             RETURNING id`,
            [
              step.reel.brand,
              step.slitDetail.remainderWidth,
              step.reel.gsm,
              step.reel.category,
              step.slitDetail.remainderWeightKg,
              step.reel.id,
            ]
          );

          // Log the slitting action
          await client.query(
            `INSERT INTO slitting_log
               (source_reel_id, taking_width, taking_weight_kg,
                remainder_reel_id, remainder_width, remainder_weight_kg)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              step.reel.id,
              step.slitDetail.takingWidth,
              step.slitDetail.takingWeightKg,
              rows[0].id,
              step.slitDetail.remainderWidth,
              step.slitDetail.remainderWeightKg,
            ]
          );
        }
      }
    }
  });
}

/**
 * Get stock summary metrics for the dashboard.
 */
async function getStockSummary() {
  const res = await query(`
    SELECT
      COUNT(*)                                            AS total_rolls,
      SUM(weight_kg)                                     AS total_weight_kg,
      COUNT(*) FILTER (WHERE is_slitted = TRUE)          AS slitted_count,
      SUM(weight_kg) FILTER (WHERE is_slitted = TRUE)    AS slitted_weight_kg,
      COUNT(*) FILTER (WHERE is_slitted = FALSE)         AS prime_count,
      SUM(weight_kg) FILTER (WHERE is_slitted = FALSE)   AS prime_weight_kg
    FROM stock_reels
    WHERE consumed_at IS NULL
  `);
  return res.rows[0];
}

module.exports = {
  getActiveStock,
  insertReel,
  bulkReplaceStock,
  markConsumed,
  applyFulfillmentPlan,
  getStockSummary,
};
