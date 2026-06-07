'use strict';

const express = require('express');
const router  = express.Router();
const { query } = require('../db');

// GET /api/decisions — all pending decisions
router.get('/', async (req, res) => {
  try {
    const { rows } = await query(`
      SELECT d.*, c.name AS customer_name
      FROM balance_decisions d
      JOIN customers c ON c.id = d.customer_id
      WHERE d.status = 'pending'
      ORDER BY d.created_at ASC
    `);
    res.json({ ok: true, data: rows });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/decisions/:id/resolve — owner picks a market cut size or keep_in_stock
router.post('/:id/resolve', async (req, res) => {
  try {
    const { resolution } = req.body; // e.g. '25x36' | '25x30' | 'keep_in_stock'
    if (!resolution) return res.status(400).json({ ok: false, error: 'resolution required' });

    const { rows } = await query(
      `UPDATE balance_decisions
       SET status = 'resolved', resolution = $1, resolved_at = NOW()
       WHERE id = $2 AND status = 'pending'
       RETURNING *`,
      [resolution, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ ok: false, error: 'Decision not found' });

    // If keeping in stock, add slitted reel entry
    if (resolution === 'keep_in_stock') {
      const d = rows[0];
      await query(
        `INSERT INTO stock_reels (brand, width_inches, gsm, category, weight_kg, is_slitted, notes)
         VALUES ($1, $2, $3, $4, $5, TRUE, 'Balance reel — kept in stock')`,
        [d.brand, d.reel_width, d.gsm, 'board', d.weight_kg]
      );
    }

    res.json({ ok: true, data: rows[0] });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
