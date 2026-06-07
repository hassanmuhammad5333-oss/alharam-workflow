-- ═══════════════════════════════════════════════════════════════
-- Al Haram Papers — WhatsApp Workflow System
-- Database Schema
-- ═══════════════════════════════════════════════════════════════

-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ───────────────────────────────────────────────────────────────
-- 1. CUSTOMERS
--    One row per WhatsApp contact / customer business.
-- ───────────────────────────────────────────────────────────────
CREATE TABLE customers (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             TEXT NOT NULL,
  whatsapp_number  TEXT NOT NULL UNIQUE,   -- e.g. "923001234567" (no + or spaces)
  invoice_type     TEXT NOT NULL DEFAULT 'with_invoice'
                   CHECK (invoice_type IN ('with_invoice', 'without_invoice')),
  packing_type     TEXT NOT NULL DEFAULT 'without_packing'
                   CHECK (packing_type IN ('without_packing', 'with_packing', 'palletized')),
  up_gram_charge   BOOLEAN NOT NULL DEFAULT FALSE,
  notes            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ───────────────────────────────────────────────────────────────
-- 2. CUSTOMER RATES
--    Rate table per customer. One row per (customer, category, gsm_key).
--    gsm_key examples: '210', 'above210', 'any'
-- ───────────────────────────────────────────────────────────────
CREATE TABLE customer_rates (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id  UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  category     TEXT NOT NULL CHECK (category IN ('board', 'paper')),
  gsm_key      TEXT NOT NULL,    -- '210' | 'above210' | 'upto210' | 'any'
  rate_per_kg  NUMERIC(10,2) NOT NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (customer_id, category, gsm_key)
);

-- ───────────────────────────────────────────────────────────────
-- 3. STOCK — PRIME REELS
--    Each row = one physical reel in the warehouse.
--    When a reel is fully consumed it is soft-deleted (consumed_at set).
-- ───────────────────────────────────────────────────────────────
CREATE TABLE stock_reels (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand         TEXT NOT NULL,
  width_inches  NUMERIC(6,2) NOT NULL,
  gsm           INTEGER NOT NULL,
  category      TEXT NOT NULL CHECK (category IN ('board', 'paper')),
  weight_kg     NUMERIC(10,3) NOT NULL,
  is_slitted    BOOLEAN NOT NULL DEFAULT FALSE,
  source_reel_id UUID REFERENCES stock_reels(id),  -- set for slitted reels
  batch_date    DATE NOT NULL DEFAULT CURRENT_DATE, -- date stock was uploaded
  consumed_at   TIMESTAMPTZ,                         -- NULL = still in stock
  notes         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_stock_active   ON stock_reels (category, gsm, width_inches) WHERE consumed_at IS NULL;
CREATE INDEX idx_stock_slitted  ON stock_reels (is_slitted) WHERE consumed_at IS NULL;

-- ───────────────────────────────────────────────────────────────
-- 4. STOCK UPLOADS
--    Audit trail of every Busy screenshot upload + parse result.
-- ───────────────────────────────────────────────────────────────
CREATE TABLE stock_uploads (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploaded_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  image_url      TEXT,                   -- stored screenshot path
  raw_parse      JSONB,                  -- Claude Vision raw output
  parsed_items   JSONB,                  -- cleaned parsed rows
  confirmed_at   TIMESTAMPTZ,            -- when owner pressed "Save to stock"
  confirmed_by   TEXT DEFAULT 'owner'
);

-- ───────────────────────────────────────────────────────────────
-- 5. CONVERSATIONS
--    One row per customer WhatsApp thread.
--    Tracks the AI conversation state machine.
-- ───────────────────────────────────────────────────────────────
CREATE TABLE conversations (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id      UUID NOT NULL REFERENCES customers(id),
  whatsapp_number  TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active', 'quote_drafted', 'quote_sent', 'awaiting_owner', 'completed', 'cancelled')),
  -- Conversation state stored as JSON so the AI can resume mid-flow
  state            JSONB NOT NULL DEFAULT '{}',
  -- Collected order params (filled as customer answers questions)
  order_params     JSONB,
  started_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_message_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at     TIMESTAMPTZ
);

CREATE INDEX idx_conv_number  ON conversations (whatsapp_number, status);
CREATE INDEX idx_conv_status  ON conversations (status);

-- ───────────────────────────────────────────────────────────────
-- 6. MESSAGES
--    Every individual WhatsApp message in / out, in order.
-- ───────────────────────────────────────────────────────────────
CREATE TABLE messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  direction       TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  body            TEXT NOT NULL,
  sent_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  wati_message_id TEXT,             -- WATI's own message ID for dedup
  is_owner_override BOOLEAN DEFAULT FALSE
);

CREATE INDEX idx_msg_conv ON messages (conversation_id, sent_at);

-- ───────────────────────────────────────────────────────────────
-- 7. QUOTES
--    The computed fulfillment plan + formatted message for each order.
--    Linked to a conversation. Has the 2-min auto-send timer.
-- ───────────────────────────────────────────────────────────────
CREATE TABLE quotes (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id   UUID NOT NULL REFERENCES conversations(id),
  customer_id       UUID NOT NULL REFERENCES customers(id),
  -- The full fulfillment plan (engine output) stored for audit/dashboard
  fulfillment_plan  JSONB NOT NULL,
  -- The formatted WhatsApp message ready to send
  message_text      TEXT NOT NULL,
  -- Owner working summary (shown on dashboard)
  working_summary   TEXT NOT NULL,
  -- Timer / override
  drafted_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  auto_send_at      TIMESTAMPTZ NOT NULL,  -- drafted_at + 2 min
  sent_at           TIMESTAMPTZ,           -- NULL = not yet sent
  was_overridden    BOOLEAN DEFAULT FALSE,
  override_text     TEXT,                  -- if owner edited the message
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'sent', 'cancelled'))
);

CREATE INDEX idx_quotes_pending ON quotes (status, auto_send_at) WHERE status = 'pending';

-- ───────────────────────────────────────────────────────────────
-- 8. BALANCE REEL DECISIONS
--    When a balance reel < 400 kg, owner must decide what to cut.
--    Auto-resolves to "keep in stock" after 2 min if simple.
-- ───────────────────────────────────────────────────────────────
CREATE TABLE balance_decisions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id         UUID NOT NULL REFERENCES quotes(id),
  conversation_id  UUID NOT NULL REFERENCES conversations(id),
  customer_id      UUID NOT NULL REFERENCES customers(id),
  -- The reel details
  brand            TEXT NOT NULL,
  reel_width       NUMERIC(6,2) NOT NULL,
  gsm              INTEGER NOT NULL,
  weight_kg        NUMERIC(10,3) NOT NULL,
  -- Decision
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'resolved')),
  resolution       TEXT          -- '25x36' | '25x30' | 'keep_in_stock' | etc.
                   CHECK (status = 'pending' OR resolution IS NOT NULL),
  auto_resolve     BOOLEAN DEFAULT FALSE,  -- true = can auto-resolve to keep_in_stock
  resolved_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_decisions_pending ON balance_decisions (status) WHERE status = 'pending';

-- ───────────────────────────────────────────────────────────────
-- 9. SLITTING LOG
--    Every slit action: which jumbo reel was opened, what came out.
-- ───────────────────────────────────────────────────────────────
CREATE TABLE slitting_log (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id             UUID REFERENCES quotes(id),
  source_reel_id       UUID NOT NULL REFERENCES stock_reels(id),
  taking_width         NUMERIC(6,2) NOT NULL,
  taking_weight_kg     NUMERIC(10,3) NOT NULL,
  remainder_reel_id    UUID REFERENCES stock_reels(id),  -- new slitted stock entry
  remainder_width      NUMERIC(6,2) NOT NULL,
  remainder_weight_kg  NUMERIC(10,3) NOT NULL,
  slit_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ───────────────────────────────────────────────────────────────
-- SEED: Default customers (example)
-- ───────────────────────────────────────────────────────────────
INSERT INTO customers (name, whatsapp_number, invoice_type, packing_type, up_gram_charge) VALUES
  ('Ashfaq Electro Printer', '923210000001', 'with_invoice',    'without_packing', FALSE),
  ('Malik Hussain Printers', '923000000002', 'with_invoice',    'palletized',      FALSE),
  ('Raza Offset',            '923330000003', 'without_invoice', 'with_packing',    FALSE),
  ('Star Arts',              '923110000004', 'with_invoice',    'palletized',      FALSE);

-- Seed rates for Ashfaq Electro Printer
WITH c AS (SELECT id FROM customers WHERE name = 'Ashfaq Electro Printer')
INSERT INTO customer_rates (customer_id, category, gsm_key, rate_per_kg) VALUES
  ((SELECT id FROM c), 'board', '210',      275),
  ((SELECT id FROM c), 'board', 'above210', 272),
  ((SELECT id FROM c), 'paper', 'any',      310);
