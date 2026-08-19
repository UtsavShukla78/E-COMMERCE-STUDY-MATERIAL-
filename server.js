require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const Anthropic = require('@anthropic-ai/sdk');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const PRODUCTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'products.json'), 'utf8'));
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5-20250929';

let anthropic = null;
if (process.env.ANTHROPIC_API_KEY) {
  anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
} else {
  console.warn('\n[warn] ANTHROPIC_API_KEY is not set. The AI assistant and smart search will return a friendly error until you add one to .env.\n');
}

// ---- plain catalog endpoint (no AI needed) ----
app.get('/api/products', (req, res) => {
  res.json(PRODUCTS);
});

// ---- shared tool definition: the model calls this to hand back structured picks ----
const RECOMMEND_TOOL = {
  name: 'recommend_products',
  description: 'Return the product ids you are recommending, in priority order, with a one-sentence reason for the pick as a whole.',
  input_schema: {
    type: 'object',
    properties: {
      product_ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'Ids of recommended products, best match first. 1-4 ids. Must be ids that exist in the catalog provided.'
      },
      reason: {
        type: 'string',
        description: 'One short sentence explaining the overall pick, written to the shopper.'
      }
    },
    required: ['product_ids', 'reason']
  }
};

function catalogForPrompt() {
  return PRODUCTS.map(p =>
    `${p.id} | ${p.name} | $${p.price} | ${p.category} | tags: ${p.tags.join(', ')} | ${p.description}`
  ).join('\n');
}

function extractToolUse(message, toolName) {
  const block = message.content.find(b => b.type === 'tool_use' && b.name === toolName);
  return block ? block.input : null;
}

function textOf(message) {
  return message.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
}

// ---- AI shopping assistant: multi-turn chat that can recommend products ----
app.post('/api/chat', async (req, res) => {
  if (!anthropic) {
    return res.status(503).json({ error: 'ANTHROPIC_API_KEY is not configured on the server.' });
  }
  const { messages } = req.body; // [{role: 'user'|'assistant', content: string}, ...]
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  const system = `You are the shopping assistant for Inkwell & Co., a stationery and fountain pen shop.
You help customers find the right pen, ink, notebook, or gift from the catalog below. Be warm, concise,
and specific — ask one clarifying question if the request is too open-ended (e.g. no budget, no occasion),
otherwise make a pick. When you have enough to recommend something, call recommend_products with 1-4 real
catalog ids. Never invent products or ids that aren't in the catalog.

Catalog:
${catalogForPrompt()}`;

  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 600,
      system,
      tools: [RECOMMEND_TOOL],
      messages
    });

    const reply = textOf(response) || "Here's what I'd suggest:";
    const rec = extractToolUse(response, 'recommend_products');
    const products = rec
      ? rec.product_ids.map(id => PRODUCTS.find(p => p.id === id)).filter(Boolean)
      : [];

    res.json({ reply, reason: rec ? rec.reason : null, products });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'AI request failed. Check server logs / API key.' });
  }
});

// ---- AI smart search: one natural-language query -> ranked matches ----
app.post('/api/search', async (req, res) => {
  if (!anthropic) {
    return res.status(503).json({ error: 'ANTHROPIC_API_KEY is not configured on the server.' });
  }
  const { query } = req.body;
  if (!query || !query.trim()) return res.status(400).json({ error: 'query is required' });

  const system = `You are a product-search ranker for Inkwell & Co., a stationery shop. Given a shopper's
natural-language query, pick the best-matching products from the catalog below and call recommend_products
with up to 4 ids ordered best-first. If nothing genuinely fits, return an empty product_ids array.

Catalog:
${catalogForPrompt()}`;

  try {
    const response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 300,
      system,
      tools: [RECOMMEND_TOOL],
      tool_choice: { type: 'tool', name: 'recommend_products' },
      messages: [{ role: 'user', content: query }]
    });

    const rec = extractToolUse(response, 'recommend_products');
    const products = rec
      ? rec.product_ids.map(id => PRODUCTS.find(p => p.id === id)).filter(Boolean)
      : [];
    res.json({ products, reason: rec ? rec.reason : null });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'AI request failed. Check server logs / API key.' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Inkwell & Co. running at http://localhost:${PORT}`));
