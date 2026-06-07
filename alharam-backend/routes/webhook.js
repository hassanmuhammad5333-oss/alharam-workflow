'use strict';

const express  = require('express');
const router   = express.Router();
const { query, withTransaction } = require('../db');
const { getActiveStock }         = require('../stockRepo');
const { planFulfillment }        = require('../engine/fulfillmentPlanner');
const { formatQuote, formatWorkingSummary } = require('../engine/quoteFormatter');
const { resolveRate }            = require('../engine/rateResolver');
const { sendMessage, notifyOwnerQuotePending, notifyOwnerDecisionNeeded } = require('../watiService');
const { scheduleQuote, DELAY_MS } = require('../quoteTimer');
const {
  STATES, parseOrderMessage, detectCategory, transition, getPromptForState,
} = require('../conversationFSM');

/**
 * POST /api/webhook/wati
 *
 * WATI sends every incoming WhatsApp message here.
 * Payload shape (WATI v1):
 * {
 *   waId: "923001234567",
 *   senderName: "Ashfaq",
 *   text: { body: "25x32-210 gsm 425 pkts" },
 *   timestamp: "1234567890",
 *   id: "wati_msg_id"
 * }
 */
router.post('/', async (req, res) => {
  // Acknowledge immediately — WATI retries if we don't respond in 5s
  res.json({ ok: true });

  try {
    const payload = req.body;
    const waId    = payload.waId || payload.from;
    const msgBody = (payload.text?.body || payload.body || '').trim();
    const watiId  = payload.id;

    if (!waId || !msgBody) return;

    // Deduplicate (WATI occasionally resends)
    const dup = await query(
      `SELECT id FROM messages WHERE wati_message_id = $1`, [watiId]
    );
    if (dup.rows.length) return;

    // Look up customer
    const custRes = await query(
      `SELECT * FROM customers WHERE whatsapp_number = $1`, [waId]
    );
    if (!custRes.rows.length) {
      // Unknown number — politely decline
      await sendMessage(waId,
        `Hello! This number isn't registered with Al Haram Papers. ` +
        `Please contact us at +92-XXX-XXXXXXX to set up your account.`
      );
      return;
    }
    const customer = custRes.rows[0];

    // Find active conversation or start one
    let convRes = await query(
      `SELECT * FROM conversations
       WHERE whatsapp_number = $1 AND status IN ('active','quote_pending','awaiting_decision')
       ORDER BY started_at DESC LIMIT 1`,
      [waId]
    );

    let conv = convRes.rows[0] || null;

    // ── Store inbound message ────────────────────────────────────────────────
    if (conv) {
      await query(
        `INSERT INTO messages (conversation_id, direction, body, wati_message_id)
         VALUES ($1, 'inbound', $2, $3)`,
        [conv.id, msgBody, watiId]
      );
      await query(
        `UPDATE conversations SET last_message_at = NOW() WHERE id = $1`, [conv.id]
      );
    }

    // ── CASE 1: No active conversation — try to parse as new order ───────────
    if (!conv) {
      const items = parseOrderMessage(msgBody);
      if (!items) {
        await sendMessage(waId,
          `Hello *${customer.name}*! 👋\n\n` +
          `Please send your order details like:\n` +
          `_25x32-210 gsm 425 pkts_\nor\n_23x36-80 gsm 200 reams_`
        );
        return;
      }

      // Use first line item (multi-item handled in future phase)
      const item = items[0];
      const category = detectCategory(msgBody);

      const newConvRes = await query(
        `INSERT INTO conversations
           (customer_id, whatsapp_number, status, state, order_params)
         VALUES ($1, $2, 'active', $3, $4)
         RETURNING *`,
        [
          customer.id, waId,
          JSON.stringify({ currentState: STATES.ASK_GRAIN }),
          JSON.stringify({ ...item, category, brand: null }),
        ]
      );
      conv = newConvRes.rows[0];

      await query(
        `INSERT INTO messages (conversation_id, direction, body, wati_message_id)
         VALUES ($1, 'inbound', $2, $3)`,
        [conv.id, msgBody, watiId]
      );

      // Ask first question
      const prompt = getPromptForState(STATES.ASK_GRAIN, item);
      await _reply(conv.id, waId, prompt);
      return;
    }

    // ── CASE 2: Active conversation — advance state machine ──────────────────
    const state      = conv.state || {};
    const currentSt  = state.currentState;
    const orderParams = conv.order_params || {};

    // Handle owner "intervene" commands mid-conversation
    if (/^\/cancel$/i.test(msgBody)) {
      await query(
        `UPDATE conversations SET status = 'cancelled' WHERE id = $1`, [conv.id]
      );
      await sendMessage(waId, `Conversation cancelled.`);
      return;
    }

    // Advance FSM
    const { nextState, parsedValue, errorMessage } = transition(currentSt, msgBody, state);

    if (errorMessage) {
      await _reply(conv.id, waId, errorMessage);
      return;
    }

    // Store parsed answer in order_params
    const questionKey = _questionKey(currentSt);
    if (questionKey && parsedValue !== null) {
      orderParams[questionKey] = parsedValue;
      await query(
        `UPDATE conversations SET order_params = $1, state = $2 WHERE id = $3`,
        [
          JSON.stringify(orderParams),
          JSON.stringify({ currentState: nextState }),
          conv.id,
        ]
      );
    }

    // ── CASE 3: All questions answered — run the engine ──────────────────────
    if (nextState === STATES.CALCULATING) {
      await _runCalculationAndDraftQuote(conv, customer, orderParams, waId);
      return;
    }

    // ── CASE 4: More questions to ask ────────────────────────────────────────
    const prompt = getPromptForState(nextState, orderParams);
    if (prompt) {
      await _reply(conv.id, waId, prompt);
    }

  } catch (err) {
    console.error('[webhook] Error:', err);
  }
});

// ── Private helpers ──────────────────────────────────────────────────────────

async function _reply(convId, waId, text) {
  await sendMessage(waId, text);
  await query(
    `INSERT INTO messages (conversation_id, direction, body)
     VALUES ($1, 'outbound', $2)`,
    [convId, text]
  );
}

function _questionKey(state) {
  const map = {
    [STATES.ASK_GRAIN]:      'grainIssue',
    [STATES.ASK_PRINT_SIZE]: 'printSize',
    [STATES.ASK_BRAND]:      'brandPreference',
    [STATES.ASK_QTY_FIXED]:  'qtyFixed',
  };
  return map[state] || null;
}

async function _runCalculationAndDraftQuote(conv, customer, orderParams, waId) {
  // Notify customer we are calculating
  await _reply(conv.id, waId,
    `⏳ Checking stock and calculating your order...\nWe'll have a quote for you shortly!`
  );

  // Fetch live stock
  const stock = await getActiveStock({
    category: orderParams.category,
    gsm:      orderParams.gsm,
    brand:    orderParams.brandPreference || undefined,
  });

  // Build order object for engine
  const order = {
    w1:          orderParams.w1,
    w2:          orderParams.w2,
    qty:         orderParams.qty,
    gsm:         orderParams.gsm,
    category:    orderParams.category,
    grainIssue:  orderParams.grainIssue  ?? false,
    qtyFixed:    orderParams.qtyFixed    ?? false,
    brand:       orderParams.brandPreference || null,
  };

  // Run fulfillment engine
  const plan = planFulfillment(order, stock);

  // Resolve rate for this customer + gsm + category
  const ratesRes = await query(
    `SELECT category, gsm_key, rate_per_kg
     FROM customer_rates WHERE customer_id = $1`,
    [customer.id]
  );
  const rateTable = { board: {}, paper: {} };
  for (const r of ratesRes.rows) {
    rateTable[r.category][r.gsm_key] = parseFloat(r.rate_per_kg);
  }
  const ratePerKg = resolveRate(rateTable, order.category, order.gsm);

  // Build customer profile for formatter
  const profile = {
    name:         customer.name,
    invoiceType:  customer.invoice_type,
    packingType:  customer.packing_type,
    upGramCharge: customer.up_gram_charge,
    ratePerKg,
  };

  const messageText   = formatQuote(plan, profile);
  const workingSummary = formatWorkingSummary(plan);

  // Persist quote
  const autoSendAt = new Date(Date.now() + DELAY_MS);
  const quoteRes   = await query(
    `INSERT INTO quotes
       (conversation_id, customer_id, fulfillment_plan, message_text, working_summary, auto_send_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [conv.id, customer.id, JSON.stringify(plan), messageText, workingSummary, autoSendAt]
  );
  const quoteId = quoteRes.rows[0].id;

  // Persist any balance decisions
  for (const bd of plan.balanceDecisions) {
    const decRes = await query(
      `INSERT INTO balance_decisions
         (quote_id, conversation_id, customer_id, brand, reel_width, gsm, weight_kg, auto_resolve)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        quoteId, conv.id, customer.id,
        bd.brand, bd.reelWidth, bd.gsm, bd.weightKg,
        bd.disposition === 'return_to_slitted_stock', // auto_resolve if simple keep
      ]
    );

    // Notify owner of decision needed
    await notifyOwnerDecisionNeeded({
      customerName: customer.name,
      decisionId:   decRes.rows[0].id,
      reelDetails:  bd,
    }).catch(e => console.error('[webhook] Decision notify failed:', e));
  }

  // Update conversation status
  await query(
    `UPDATE conversations SET status = 'quote_drafted', state = $1 WHERE id = $2`,
    [JSON.stringify({ currentState: STATES.QUOTE_PENDING }), conv.id]
  );

  // Schedule auto-send timer
  scheduleQuote(quoteId, waId, messageText);

  // Notify owner on WhatsApp
  const previewLines = messageText.split('\n').slice(0,5).join('\n');
  await notifyOwnerQuotePending({
    customerName: customer.name,
    quoteId,
    quoteSummary: previewLines,
    autoSendAt,
  }).catch(e => console.error('[webhook] Owner notify failed:', e));
}

module.exports = router;
