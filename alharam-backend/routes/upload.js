'use strict';

const express = require('express');
const multer  = require('multer');
const fs      = require('fs');
const path    = require('path');
const router  = express.Router();
const { query } = require('../db');

const upload = multer({ dest: '/tmp/alharam-uploads/' });

/**
 * POST /api/upload/stock-screenshot
 * Accepts an image file, sends to Claude Vision, returns parsed stock rows.
 * Owner then confirms via POST /api/stock/confirm.
 */
router.post('/stock-screenshot', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ ok: false, error: 'No image uploaded' });

    const imageBuffer  = fs.readFileSync(req.file.path);
    const base64Image  = imageBuffer.toString('base64');
    const mimeType     = req.file.mimetype || 'image/jpeg';

    // Call Claude Vision
    const parsed = await parseStockWithVision(base64Image, mimeType);

    // Save upload record
    await query(
      `INSERT INTO stock_uploads (raw_parse, parsed_items) VALUES ($1, $2)`,
      [JSON.stringify({ raw: 'vision_response' }), JSON.stringify(parsed)]
    );

    // Clean up temp file
    fs.unlinkSync(req.file.path);

    res.json({ ok: true, data: parsed });
  } catch (err) {
    console.error('[upload] Vision parse error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Send the screenshot to Claude Vision and return structured reel data.
 */
async function parseStockWithVision(base64Image, mimeType) {
  const Anthropic = require('@anthropic-ai/sdk');
  const client    = new Anthropic.default({ apiKey: process.env.ANTHROPIC_API_KEY });

  const response = await client.messages.create({
    model:      'claude-opus-4-6',
    max_tokens: 2048,
    messages: [{
      role: 'user',
      content: [
        {
          type:   'image',
          source: { type: 'base64', media_type: mimeType, data: base64Image },
        },
        {
          type: 'text',
          text: `This is a stock report from Busy accounting software for a paper/board business.
Extract every row and return ONLY a JSON array. No explanation, no markdown.

Each object must have:
- brand: string (e.g. "Bouhi", "Nevia")
- widthInches: number (e.g. 52)
- gsm: number (e.g. 210)
- category: "board" or "paper" (board if it says bleach, FBB, duplex, card; paper otherwise)
- weightKg: number (total kg for this entry)
- rolls: number (number of rolls/reels for this entry)

If a row has multiple reels of different individual weights (same item, same width, same gsm),
return them as SEPARATE objects, each with rolls=1 and their individual weightKg.

Return only the JSON array.`,
        },
      ],
    }],
  });

  const text = response.content.find(b => b.type === 'text')?.text || '[]';
  const clean = text.replace(/```json|```/g, '').trim();
  return JSON.parse(clean);
}

module.exports = router;
