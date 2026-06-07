'use strict';

const express = require('express');
const router  = express.Router();
const { query } = require('../db');

// GET /api/customers
router.get('/', async (req, res) => {
  try {
    const { rows } = await query(`
      SELECT c.*,
        json_agg(json_build_object(
          'category', r.category,
          'gsm_key',  r.gsm_key,
          'rate',     r.rate_per_kg
        ) ORDER BY r.category, r.gsm_key) AS rates
      FROM customers c
      LEFT JOIN customer_rates r ON r.customer_id = c.id
      GROUP BY c.id
      ORDER BY c.name
    `);
    res.json({ ok: true, data: rows });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/customers/:id
router.get('/:id', async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT * FROM customers WHERE id = $1`, [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ ok: false, error: 'Not found' });
    res.json({ ok: true, data: rows[0] });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/customers
router.post('/', async (req, res) => {
  try {
    const { name, whatsapp_number, invoice_type, packing_type, up_gram_charge, notes } = req.body;
    const { rows } = await query(
      `INSERT INTO customers (name, whatsapp_number, invoice_type, packing_type, up_gram_charge, notes)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [name, whatsapp_number, invoice_type || 'with_invoice',
       packing_type || 'without_packing', up_gram_charge || false, notes]
    );
    res.json({ ok: true, data: rows[0] });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// PATCH /api/customers/:id
router.patch('/:id', async (req, res) => {
  try {
    const fields = ['name','invoice_type','packing_type','up_gram_charge','notes'];
    const updates = [];
    const vals    = [];
    fields.forEach(f => {
      if (req.body[f] !== undefined) {
        vals.push(req.body[f]);
        updates.push(`${f} = $${vals.length}`);
      }
    });
    if (!updates.length) return res.status(400).json({ ok: false, error: 'Nothing to update' });
    vals.push(req.params.id);
    updates.push(`updated_at = NOW()`);
    const { rows } = await query(
      `UPDATE customers SET ${updates.join(', ')} WHERE id = $${vals.length} RETURNING *`,
      vals
    );
    res.json({ ok: true, data: rows[0] });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// PUT /api/customers/:id/rates — replace all rates for a customer
router.put('/:id/rates', async (req, res) => {
  try {
    const { rates } = req.body; // [{ category, gsm_key, rate_per_kg }]
    if (!Array.isArray(rates)) return res.status(400).json({ ok: false, error: 'rates array required' });

    // Upsert each rate
    for (const r of rates) {
      await query(
        `INSERT INTO customer_rates (customer_id, category, gsm_key, rate_per_kg)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (customer_id, category, gsm_key)
         DO UPDATE SET rate_per_kg = $4, updated_at = NOW()`,
        [req.params.id, r.category, r.gsm_key, r.rate_per_kg]
      );
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
