'use strict';

const express = require('express');
const router  = express.Router();
const { query } = require('../db');
const { cancelTimer, scheduleQuote } = require('../quoteTimer');
const { sendMessage } = require('../watiService');

// GET /api/quotes — all quotes with customer info
router.get('/', async (req, res) => {
  try {
    const { status } = req.query;
    const conditions = status ? `WHERE q.status = $1` : '';
    const params     = status ? [status] : [];
    const { rows } = await query(`
      SELECT q.*, c.name AS customer_name, c.whatsapp_number,
             cv.order_params
      FROM quotes q
      JOIN conversations cv ON cv.id = q.conversation_id
      JOIN customers c ON c.id = q.customer_id
      ${conditions}
      ORDER BY q.drafted_at DESC
      LIMIT 100
    `, params);
    res.json({ ok: true, data: rows });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/quotes/:id — single quote detail
router.get('/:id', async (req, res) => {
  try {
    const { rows } = await query(`
      SELECT q.*, c.name AS customer_name, c.whatsapp_number
      FROM quotes q
      JOIN conversations cv ON cv.id = q.conversation_id
      JOIN customers c ON c.id = q.customer_id
      WHERE q.id = $1
    `, [req.params.id]);
    if (!rows.length) return res.status(404).json({ ok: false, error: 'Not found' });
    res.json({ ok: true, data: rows[0] });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/quotes/:id/override — owner edits the quote text
router.post('/:id/override', async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ ok: false, error: 'text required' });

    const { rows } = await query(
      `UPDATE quotes
       SET override_text = $1, was_overridden = TRUE
       WHERE id = $2 AND status = 'pending'
       RETURNING *, (SELECT whatsapp_number FROM customers c
                     JOIN conversations cv ON cv.customer_id = c.id
                     WHERE cv.id = quotes.conversation_id) AS whatsapp_number`,
      [text, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ ok: false, error: 'Quote not found or already sent' });

    res.json({ ok: true, message: 'Override saved. Quote will send with your text.' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/quotes/:id/send-now — owner sends immediately without waiting
router.post('/:id/send-now', async (req, res) => {
  try {
    const { rows } = await query(`
      SELECT q.*, c.whatsapp_number
      FROM quotes q
      JOIN conversations cv ON cv.id = q.conversation_id
      JOIN customers c ON c.id = cv.customer_id
      WHERE q.id = $1 AND q.status = 'pending'
    `, [req.params.id]);

    if (!rows.length) return res.status(404).json({ ok: false, error: 'Quote not found or already sent' });
    const quote = rows[0];

    // Cancel timer, send now
    cancelTimer(quote.id);
    const textToSend = quote.override_text || quote.message_text;
    await sendMessage(quote.whatsapp_number, textToSend);

    await query(
      `UPDATE quotes SET status = 'sent', sent_at = NOW() WHERE id = $1`,
      [quote.id]
    );
    await query(
      `UPDATE conversations SET status = 'quote_sent', last_message_at = NOW()
       WHERE id = $1`, [quote.conversation_id]
    );

    res.json({ ok: true, message: 'Quote sent immediately.' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/quotes/:id/cancel — owner cancels the quote
router.post('/:id/cancel', async (req, res) => {
  try {
    cancelTimer(req.params.id);
    await query(
      `UPDATE quotes SET status = 'cancelled' WHERE id = $1 AND status = 'pending'`,
      [req.params.id]
    );
    res.json({ ok: true, message: 'Quote cancelled.' });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
