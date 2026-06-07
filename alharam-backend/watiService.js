'use strict';

require('dotenv').config();

const WATI_BASE  = process.env.WATI_API_URL;
const WATI_TOKEN = process.env.WATI_API_TOKEN;
const OWNER_NUM  = process.env.OWNER_WHATSAPP;

/**
 * Send a plain text WhatsApp message via WATI.
 * @param {string} toNumber  - e.g. "923001234567"
 * @param {string} text
 */
async function sendMessage(toNumber, text) {
  const url = `${WATI_BASE}/api/v1/sendSessionMessage/${toNumber}`;
  const res  = await fetch(url, {
    method:  'POST',
    headers: {
      'Authorization': `Bearer ${WATI_TOKEN}`,
      'Content-Type':  'application/json',
    },
    body: JSON.stringify({ messageText: text }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`WATI send failed ${res.status}: ${body}`);
  }

  return res.json();
}

/**
 * Notify the owner on WhatsApp with a quote-pending message.
 * Includes a dashboard deep-link for override.
 */
async function notifyOwnerQuotePending({ customerName, quoteId, quoteSummary, autoSendAt }) {
  const mins = Math.round((new Date(autoSendAt) - Date.now()) / 60000);
  const text =
    `🔔 *New Quote Ready*\n\n` +
    `Customer: *${customerName}*\n` +
    `${quoteSummary}\n\n` +
    `Auto-sends in *${mins} min*. To override:\n` +
    `👉 https://dashboard.alharampapers.com/quotes/${quoteId}`;

  return sendMessage(OWNER_NUM, text);
}

/**
 * Notify the owner a balance reel decision is needed.
 */
async function notifyOwnerDecisionNeeded({ customerName, decisionId, reelDetails }) {
  const text =
    `⚠️ *Balance Reel Decision Needed*\n\n` +
    `Customer: *${customerName}*\n` +
    `Reel: ${reelDetails.brand} ${reelDetails.reelWidth}" - ${reelDetails.gsm} GSM - ${reelDetails.weightKg} kg\n\n` +
    `👉 https://dashboard.alharampapers.com/decisions/${decisionId}`;

  return sendMessage(OWNER_NUM, text);
}

module.exports = {
  sendMessage,
  notifyOwnerQuotePending,
  notifyOwnerDecisionNeeded,
};
