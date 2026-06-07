'use strict';

require('dotenv').config();
const express = require('express');
const cors    = require('cors');

const stockRoutes     = require('./routes/stock');
const customerRoutes  = require('./routes/customers');
const quoteRoutes     = require('./routes/quotes');
const decisionRoutes  = require('./routes/decisions');
const webhookRoutes   = require('./routes/webhook');
const uploadRoutes    = require('./routes/upload');
const { recoverPendingQuotes } = require('./quoteTimer');

const app  = express();
const PORT = process.env.PORT || 4000;

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (req, res) => res.json({ ok: true, ts: new Date() }));

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/stock',     stockRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/quotes',    quoteRoutes);
app.use('/api/decisions', decisionRoutes);
app.use('/api/upload',    uploadRoutes);
app.use('/api/webhook/wati', webhookRoutes);

// ── Global error handler ──────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('[server] Unhandled error:', err);
  res.status(500).json({ ok: false, error: 'Internal server error' });
});

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`\n🟢 Al Haram Backend running on port ${PORT}`);
  console.log(`   Webhook: POST /api/webhook/wati`);
  console.log(`   Stock:   GET  /api/stock`);
  console.log(`   Health:  GET  /health\n`);

  // Recover any quotes that were mid-timer when server last stopped
  try {
    await recoverPendingQuotes();
  } catch (e) {
    console.warn('[startup] Could not recover pending quotes (DB not ready?):', e.message);
  }
});

module.exports = app;
