'use strict';

/**
 * conversationFSM.js
 *
 * Finite State Machine for the customer WhatsApp conversation.
 *
 * States (in order):
 *   idle              → customer sends first message with item + qty
 *   ask_grain         → AI asks: grain issue?
 *   ask_print_size    → AI asks: exact printing size?
 *   ask_brand         → AI asks: brand restriction or cheapest?
 *   ask_qty_fixed     → AI asks: fixed qty or flexible?
 *   calculating       → engine runs, quote being drafted
 *   quote_pending     → quote drafted, 2-min timer running, owner notified
 *   awaiting_decision → balance reel decision(s) needed from owner
 *   completed         → quote sent
 *
 * The state is stored as JSON in conversations.state (so it survives restarts).
 */

const STATES = {
  IDLE:               'idle',
  ASK_GRAIN:          'ask_grain',
  ASK_PRINT_SIZE:     'ask_print_size',
  ASK_BRAND:          'ask_brand',
  ASK_QTY_FIXED:      'ask_qty_fixed',
  CALCULATING:        'calculating',
  QUOTE_PENDING:      'quote_pending',
  AWAITING_DECISION:  'awaiting_decision',
  COMPLETED:          'completed',
};

/**
 * Questions the AI asks the customer, in order.
 * Each question has a key (stored in order_params) and the message text.
 */
const QUESTIONS = {
  [STATES.ASK_GRAIN]: {
    key: 'grainIssue',
    text: (params) =>
      `For *${params.w1}×${params.w2} - ${params.gsm} GSM*, ` +
      `is there a *grain issue*? ` +
      `(Folding against the grain causes cracking on printed surfaces)\n\n` +
      `Please reply:\n*1* — Yes, grain matters\n*2* — No grain issue`,
    parse: (msg) => {
      const m = msg.trim();
      if (/^1$|yes|grain/i.test(m))  return true;
      if (/^2$|no/i.test(m))         return false;
      return null; // unrecognised
    },
  },

  [STATES.ASK_PRINT_SIZE]: {
    key: 'printSize',
    text: () =>
      `What is the *exact printing/plate size*? ` +
      `This helps confirm whether the sheet size will work for your job.\n` +
      `(Reply with dimensions, e.g. _24×31_ or type *skip* if not applicable)`,
    parse: (msg) => {
      if (/skip/i.test(msg)) return 'N/A';
      const match = msg.match(/(\d+(?:\.\d+)?)\s*[xX×]\s*(\d+(?:\.\d+)?)/);
      if (match) return `${match[1]}×${match[2]}`;
      return 'N/A'; // treat anything else as skip
    },
  },

  [STATES.ASK_BRAND]: {
    key: 'brandPreference',
    text: (params) =>
      `Any *brand preference* for ${params.gsm} GSM ${params.category}?\n\n` +
      `*1* — No preference (cheapest available)\n*2* — Specific brand (reply with brand name)`,
    parse: (msg) => {
      const m = msg.trim();
      if (/^1$|no|any|cheap/i.test(m)) return null;    // null = no restriction
      if (/^2$/i.test(m))             return 'PENDING'; // wait for next message
      return m; // treat the reply itself as the brand name
    },
  },

  [STATES.ASK_QTY_FIXED]: {
    key: 'qtyFixed',
    text: (params) =>
      `Should the quantity be *exactly ${params.qty} ${params.category === 'board' ? 'pkts' : 'reams'}*, ` +
      `or is it *flexible* (we offer whatever the reel yields)?\n\n` +
      `*1* — Fixed — exactly ${params.qty}\n*2* — Flexible — offer reel quantity`,
    parse: (msg) => {
      const m = msg.trim();
      if (/^1$|fix|exact/i.test(m))  return true;
      if (/^2$|flex/i.test(m))       return false;
      return null;
    },
  },
};

/**
 * The sequence of states the conversation walks through.
 */
const STATE_SEQUENCE = [
  STATES.ASK_GRAIN,
  STATES.ASK_PRINT_SIZE,
  STATES.ASK_BRAND,
  STATES.ASK_QTY_FIXED,
  STATES.CALCULATING,
];

/**
 * Parse the customer's opening message to extract order line items.
 * Handles multi-line orders.
 *
 * Recognises patterns like:
 *   "bleach card required\n25x32-210 gsm 425 pkts"
 *   "25x32-210   425 pkt"
 *   "nevia art paper 23x36 80gsm 200 reams"
 *
 * Returns null if nothing could be parsed.
 *
 * @param {string} message
 * @returns {object[]|null}  array of order line items
 */
function parseOrderMessage(message) {
  const lines = message.split('\n').map(l => l.trim()).filter(Boolean);
  const items = [];

  for (const line of lines) {
    // Pattern: dimensions like 25x32 or 25×32, then optional gsm, then qty
    const m = line.match(
      /(\d+(?:\.\d+)?)\s*[xX×]\s*(\d+(?:\.\d+)?)\s*[-–]?\s*(\d+)\s*gsm\s+(\d+)/i
    ) || line.match(
      /(\d+(?:\.\d+)?)\s*[xX×]\s*(\d+(?:\.\d+)?)\s+(\d+)\s*(?:pkts?|reams?|pkt)/i
    );

    if (!m) continue;

    const w1  = parseFloat(m[1]);
    const w2  = parseFloat(m[2]);
    const gsm = parseInt(m[3]);
    const qty = parseInt(m[4] || m[3]); // fallback for pattern without gsm

    if (w1 && w2 && qty) {
      items.push({ w1, w2, gsm: gsm || null, qty });
    }
  }

  return items.length ? items : null;
}

/**
 * Detect category from keywords in the opening message.
 * Board keywords override paper.
 */
function detectCategory(message) {
  const lower = message.toLowerCase();
  if (/board|card|fbb|bleach|duplex/i.test(lower)) return 'board';
  if (/paper|art|bond|newsprint/i.test(lower))      return 'paper';
  return 'board'; // default for this business
}

/**
 * Given the current state and customer reply, return the next state
 * and any parsed value to store.
 *
 * @param {string} currentState
 * @param {string} customerMessage
 * @param {object} stateData  - current conversation state JSON
 * @returns {{ nextState, parsedValue, errorMessage }}
 */
function transition(currentState, customerMessage, stateData) {
  const question = QUESTIONS[currentState];
  if (!question) {
    return { nextState: currentState, parsedValue: null, errorMessage: null };
  }

  const parsed = question.parse(customerMessage);

  if (parsed === null && currentState !== STATES.ASK_PRINT_SIZE) {
    return {
      nextState:    currentState, // stay — ask again
      parsedValue:  null,
      errorMessage: `Sorry, I didn't understand that. ${question.text(stateData.orderParams || {})}`,
    };
  }

  // Advance to next state in sequence
  const idx      = STATE_SEQUENCE.indexOf(currentState);
  const nextState = STATE_SEQUENCE[idx + 1] || STATES.CALCULATING;

  return { nextState, parsedValue: parsed, errorMessage: null };
}

/**
 * Build the message text for a given state.
 */
function getPromptForState(state, orderParams) {
  const question = QUESTIONS[state];
  if (!question) return null;
  return question.text(orderParams || {});
}

module.exports = {
  STATES,
  STATE_SEQUENCE,
  QUESTIONS,
  parseOrderMessage,
  detectCategory,
  transition,
  getPromptForState,
};
