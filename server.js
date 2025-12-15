// server.js
// Price Proxy – Stocks, MF, Gold/Silver (Chennai), Benchmarks
// Deploy-ready for Render / Railway

const express = require('express');
const cors = require('cors');
const fetch = require('node-fetch');
const cheerio = require('cheerio');

const app = express();
app.use(cors());

// ================= CONFIG =================
const ALPHA_VANTAGE_KEY = 'WJZM5I1RPJL585BQ';

// ================= NO-CACHE MIDDLEWARE =================
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// ================= STOCK PRICE =================
app.get('/stock', async (req, res) => {
  try {
    const symbol = req.query.symbol;
    if (!symbol) return res.json({ price: null });

    const url = `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(
      symbol
    )}&apikey=${ALPHA_VANTAGE_KEY}`;

    const r = await fetch(url);
    const j = await r.json();
    const q = j?.['Global Quote'];

    if (!q || !q['05. price']) {
      return res.json({ price: null });
    }

    const price = Number(q['05. price']);
    const prev = Number(q['08. previous close']);

    res.json({
      price,
      change: price && prev ? +(price - prev).toFixed(2) : null,
      percent:
        price && prev ? +(((price - prev) / prev) * 100).toFixed(2) : null,
      fetchedAt: new Date().toISOString() // 🔍 helps debug freshness
    });
  } catch (err) {
    console.error('Stock fetch error:', err.message);
    res.json({ price: null });
  }
});

// ================= MF NAV =================
app.get('/mf', async (req, res) => {
  try {
    const code = req.query.code;
    if (!code) return res.json({ price: null });

    const r = await fetch(`https://api.mfapi.in/mf/${encodeURIComponent(code)}`);
    const j = await r.json();
    const nav = j?.data?.[0]?.nav;

    res.json({
      price: nav ? Number(nav) : null,
      fetchedAt: new Date().toISOString()
    });
  } catch {
    res.json({ price: null });
  }
});

// ================= CHENNAI GOLD / SILVER =================
async function getChennaiGoldSilver() {
  try {
    const r = await fetch('https://www.livechennai.com/gold_silverrate.asp');
    const html = await r.text();
    const $ = cheerio.load(html);

    const row = $('.today-gold-rate tbody tr').first();
    if (!row.length) return null;

    const extract = (txt) => {
      const m = txt.match(/([\d,]+(?:\.\d+)?)/);
      return m ? Number(m[1].replace(/,/g, '')) : null;
    };

    const gold22 = extract(row.find('td').eq(1).text());
    const silver = extract(row.find('td').eq(2).text());

    if (!gold22 || !silver) return null;
    return { gold22, silver };
  } catch {
    return null;
  }
}

app.get('/metal', async (req, res) => {
  const type = req.query.type;
  const data = await getChennaiGoldSilver();
  if (!data) return res.json({ price: null });

  if (type === 'gold') return res.json({ price: data.gold22 });
  if (type === 'silver') return res.json({ price: data.silver });

  res.json({ price: null });
});

// ================= BENCHMARKS =================
function toUnix(d) {
  return Math.floor(new Date(d).getTime() / 1000);
}

async function fetchYahoo(symbol, from, to) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?period1=${toUnix(from)}&period2=${toUnix(to)}&interval=1d`;

  const r = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0',
      'Accept': 'application/json'
    }
  });

  const text = await r.text();

  if (!r.ok || text.startsWith('Too Many Requests')) {
    console.error('Yahoo blocked');
    return [];
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }

  const c = data?.chart?.result?.[0];
  if (!c || !c.timestamp) return [];

  return c.timestamp
    .map((t, i) => ({
      date: new Date(t * 1000).toISOString().slice(0, 10),
      close: c.indicators.quote[0].close[i]
    }))
    .filter(p => p.close != null);
}

app.get('/benchmark/nifty-history', async (req, res) => {
  const prices = await fetchYahoo('^NSEI', req.query.from, req.query.to);
  res.json({ prices });
});

app.get('/benchmark/gold-history', async (req, res) => {
  const prices = await fetchYahoo('GOLDBEES.NS', req.query.from, req.query.to);
  res.json({ prices });
});

// ================= START =================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () =>
  console.log(`🚀 Price Proxy running on port ${PORT}`)
);
