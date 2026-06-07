'use strict';

const express = require('express');
const router  = express.Router();
const { getActiveStock, bulkReplaceStock, getStockSummary, insertReel } = require('../stockRepo');

// GET /api/stock — all active reels
router.get('/', async (req, res) => {
  try {
    const { category, gsm, brand } = req.query;
    const stock = await getActiveStock({ category, gsm: gsm ? parseInt(gsm) : undefined, brand });
    res.json({ ok: true, data: stock });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/stock/summary — dashboard metrics
router.get('/summary', async (req, res) => {
  try {
    const summary = await getStockSummary();
    res.json({ ok: true, data: summary });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/stock/confirm — owner confirms parsed upload, saves to DB
router.post('/confirm', async (req, res) => {
  try {
    const { reels } = req.body;
    if (!reels || !Array.isArray(reels) || reels.length === 0) {
      return res.status(400).json({ ok: false, error: 'reels array required' });
    }
    const result = await bulkReplaceStock(reels);
    res.json({ ok: true, data: result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/stock/reel — add a single reel manually
router.post('/reel', async (req, res) => {
  try {
    const { brand, widthInches, gsm, category, weightKg, isSlitted, notes } = req.body;
    const id = await insertReel({ brand, widthInches, gsm, category, weightKg, isSlitted, notes });
    res.json({ ok: true, data: { id } });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
