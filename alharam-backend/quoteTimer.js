'use strict';

require('dotenv').config();

const { query } = require('./db');
const { sendMessage } = require('./watiService');

const DELAY_MS = parseInt(process.env.QUOTE_AUTO_SEND_DELAY_MS) || 120000;

// In-memory map of pending timers: quoteId → setTimeout handle
// (On restart the DB is used to recover pending quotes)
const pendingTimers = new Map();

/**
 * Schedule a quote for auto-send after DELAY_MS.
 * If the owner overrides before the timer fires, call cancelTimer(quoteId).
 *
 * @param {string} quoteId
 * @param {string} customerWhatsapp
 * @param {string} messageText
 */
function scheduleQuote(quoteId, customerWhatsapp, messageText) {
  // Cancel any existing timer for this quote (safety)
  cancelTimer(quoteId);

  const handle = setTimeout(async () => {
    try {
      // Re-check DB — owner may have overridden between schedule and fire
      const res = await query(
        `SELECT status, override_text FROM quotes WHERE id = $1`,
        [quoteId]
      );
      const quote = res.rows[0];
      if (!quote || quote.status !== 'pending') {
        console.log(`[timer] Quote ${quoteId} already handled, skipping auto-send.`);
        return;
      }

      const textToSend = quote.override_text || messageText;

      // Send via WATI
      await sendMessage(customerWhatsapp, textToSend);

      // Mark sent
      await query(
        `UPDATE quotes SET status = 'sent', sent_at = NOW() WHERE id = $1`,
        [quoteId]
      );

      // Update conversation status
      await query(
        `UPDATE conversations
         SET status = 'quote_sent', last_message_at = NOW()
         WHERE id = (SELECT conversation_id FROM quotes WHERE id = $1)`,
        [quoteId]
      );

      // Store outbound message
      await query(
        `INSERT INTO messages (conversation_id, direction, body, wati_message_id)
         SELECT conversation_id, 'outbound', $2, $3
         FROM quotes WHERE id = $1`,
        [quoteId, textToSend, `auto-${quoteId}`]
      );

      console.log(`[timer] Auto-sent quote ${quoteId} to ${customerWhatsapp}`);
    } catch (err) {
      console.error(`[timer] Auto-send failed for quote ${quoteId}:`, err);
    } finally {
      pendingTimers.delete(quoteId);
    }
  }, DELAY_MS);

  pendingTimers.set(quoteId, handle);
  console.log(`[timer] Quote ${quoteId} scheduled — auto-send in ${DELAY_MS / 1000}s`);
}

/**
 * Cancel a pending timer (e.g. owner has overridden).
 */
function cancelTimer(quoteId) {
  if (pendingTimers.has(quoteId)) {
    clearTimeout(pendingTimers.get(quoteId));
    pendingTimers.delete(quoteId);
    console.log(`[timer] Timer cancelled for quote ${quoteId}`);
  }
}

/**
 * On server startup, recover any quotes that were pending before restart.
 * Fires them immediately if overdue, or reschedules if still in window.
 */
async function recoverPendingQuotes() {
  const res = await query(`
    SELECT
      q.id,
      q.message_text,
      q.auto_send_at,
      q.override_text,
      c.whatsapp_number
    FROM quotes q
    JOIN conversations cv ON cv.id = q.conversation_id
    JOIN customers c ON c.id = cv.customer_id
    WHERE q.status = 'pending'
  `);

  for (const row of res.rows) {
    const msRemaining = new Date(row.auto_send_at) - Date.now();
    const delay = Math.max(0, msRemaining);
    scheduleQuote(row.id, row.whatsapp_number, row.override_text || row.message_text);
    console.log(`[timer] Recovered quote ${row.id} — fires in ${Math.round(delay / 1000)}s`);
  }
}

module.exports = { scheduleQuote, cancelTimer, recoverPendingQuotes, DELAY_MS };
