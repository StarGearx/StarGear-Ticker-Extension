// background.js - Manifest V3 service worker
// Polls Bitcoin price from 5 public APIs in priority order with failover.
// Renders the full price into the toolbar icon via OffscreenCanvas + setIcon.
// Persists last successful price to chrome.storage.local for the popup.

const POLL_ALARM_NAME = "sg-poll";
const POLL_INTERVAL_MINUTES = 1; // 60s, Chrome alarms minimum granularity
const REQUEST_TIMEOUT_MS = 10000;
const ICON_BG = "#ff8c2a"; // StarGear ember orange pill background
const ICON_FG = "#000000"; // black text on orange
const ICON_W = 76;
const ICON_H = 32;

// Priority order. Privacy-respecting first, broadest fallback last.
const providers = [
  { name: "mempool.space",   fetch: fetchMempoolSpace },
  { name: "coinbase",        fetch: fetchCoinbase },
  { name: "kraken",          fetch: fetchKraken },
  { name: "blockchain.info", fetch: fetchBlockchainInfo },
  { name: "coingecko",       fetch: fetchCoinGecko }
];

// --- Provider implementations -----------------------------------------------

async function fetchWithTimeout(url, ms = REQUEST_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(id);
  }
}

async function fetchMempoolSpace() {
  const d = await fetchWithTimeout("https://mempool.space/api/v1/prices");
  const usd = Number(d.USD);
  if (!isFinite(usd) || usd <= 0) throw new Error("mempool.space: bad USD");
  return usd;
}

async function fetchCoinbase() {
  const d = await fetchWithTimeout("https://api.coinbase.com/v2/prices/BTC-USD/spot");
  if (d?.data?.currency !== "USD") throw new Error("coinbase: unexpected currency");
  const usd = parseFloat(d?.data?.amount);
  if (!isFinite(usd) || usd <= 0) throw new Error("coinbase: bad amount");
  return usd;
}

async function fetchKraken() {
  const d = await fetchWithTimeout("https://api.kraken.com/0/public/Ticker?pair=XBTUSD");
  if (Array.isArray(d?.error) && d.error.length > 0) {
    throw new Error("kraken API error: " + d.error.join(", "));
  }
  const result = d?.result;
  if (!result || typeof result !== "object") throw new Error("kraken: no result");
  const firstKey = Object.keys(result).sort()[0];
  if (!firstKey) throw new Error("kraken: empty result map");
  const c = result[firstKey]?.c;
  const usd = parseFloat(Array.isArray(c) ? c[0] : c);
  if (!isFinite(usd) || usd <= 0) throw new Error("kraken: bad price");
  return usd;
}

async function fetchBlockchainInfo() {
  // Note: Swift port hits api.blockchain.info; the extension manifest grants
  // host_permissions for blockchain.info/* so we use that origin here. The
  // bare blockchain.info/ticker endpoint serves the same payload.
  const d = await fetchWithTimeout("https://blockchain.info/ticker");
  const usd = Number(d?.USD?.last);
  if (!isFinite(usd) || usd <= 0) throw new Error("blockchain.info: bad USD.last");
  return usd;
}

async function fetchCoinGecko() {
  const d = await fetchWithTimeout("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd");
  const usd = Number(d?.bitcoin?.usd);
  if (!isFinite(usd) || usd <= 0) throw new Error("coingecko: bad bitcoin.usd");
  return usd;
}

// --- Orchestrator -----------------------------------------------------------

async function fetchPrice() {
  const errors = [];
  for (const p of providers) {
    try {
      const usd = await p.fetch();
      return { usd, source: p.name, timestamp: Date.now() };
    } catch (err) {
      errors.push(`${p.name}: ${err.message}`);
    }
  }
  throw new Error("All providers failed. " + errors.join(" | "));
}

function formatFull(usd) {
  return "BTC " + Math.round(usd).toLocaleString("en-US");
}

function formatIconText(usd) {
  // Full integer digits, no comma, prefixed with the Bitcoin glyph.
  return "\u20BF" + Math.round(usd);
}

// Paint a wide ember-orange pill containing the full price into the toolbar
// icon. Service workers have no DOM so we use OffscreenCanvas. Chrome scales
// the resulting ImageData to fit the toolbar slot while preserving aspect.
async function paintPriceIcon(usd) {
  const canvas = new OffscreenCanvas(ICON_W, ICON_H);
  const ctx = canvas.getContext("2d");

  // Pill background.
  const r = 8;
  ctx.fillStyle = ICON_BG;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(ICON_W - r, 0);
  ctx.quadraticCurveTo(ICON_W, 0, ICON_W, r);
  ctx.lineTo(ICON_W, ICON_H - r);
  ctx.quadraticCurveTo(ICON_W, ICON_H, ICON_W - r, ICON_H);
  ctx.lineTo(r, ICON_H);
  ctx.quadraticCurveTo(0, ICON_H, 0, ICON_H - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.fill();

  // Auto fit text width: shrink font size until it fits with 6px horizontal padding.
  const text = formatIconText(usd);
  let fontSize = 22;
  ctx.fillStyle = ICON_FG;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  do {
    ctx.font = `bold ${fontSize}px -apple-system, "SF Pro Display", "Helvetica Neue", sans-serif`;
    if (ctx.measureText(text).width <= ICON_W - 12) break;
    fontSize -= 1;
  } while (fontSize > 9);
  ctx.fillText(text, ICON_W / 2, ICON_H / 2 + 1);

  const imageData = ctx.getImageData(0, 0, ICON_W, ICON_H);
  await chrome.action.setIcon({ imageData });
  // Clear any previously set badge text from v0.1.0.
  await chrome.action.setBadgeText({ text: "" });
}

async function paintErrorIcon() {
  const canvas = new OffscreenCanvas(ICON_W, ICON_H);
  const ctx = canvas.getContext("2d");
  const r = 8;
  ctx.fillStyle = "#cc3333";
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(ICON_W - r, 0);
  ctx.quadraticCurveTo(ICON_W, 0, ICON_W, r);
  ctx.lineTo(ICON_W, ICON_H - r);
  ctx.quadraticCurveTo(ICON_W, ICON_H, ICON_W - r, ICON_H);
  ctx.lineTo(r, ICON_H);
  ctx.quadraticCurveTo(0, ICON_H, 0, ICON_H - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 18px -apple-system, system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText("ERR", ICON_W / 2, ICON_H / 2 + 1);
  const imageData = ctx.getImageData(0, 0, ICON_W, ICON_H);
  await chrome.action.setIcon({ imageData });
  await chrome.action.setBadgeText({ text: "" });
}

async function tick() {
  try {
    const price = await fetchPrice();
    await chrome.storage.local.set({ latestPrice: price, lastError: null });
    await paintPriceIcon(price.usd);
    await chrome.action.setTitle({
      title: formatFull(price.usd) + " via " + price.source
    });
  } catch (err) {
    const msg = err.message || String(err);
    await chrome.storage.local.set({ lastError: msg });
    await paintErrorIcon();
    await chrome.action.setTitle({ title: "StarGear Ticker - error: " + msg });
  }
}

// --- Lifecycle --------------------------------------------------------------

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(POLL_ALARM_NAME, { periodInMinutes: POLL_INTERVAL_MINUTES });
  tick(); // immediate first fetch on install
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(POLL_ALARM_NAME, { periodInMinutes: POLL_INTERVAL_MINUTES });
  tick();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === POLL_ALARM_NAME) tick();
});

// Allow popup to request an immediate refresh.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "REFRESH_NOW") {
    tick().then(() => sendResponse({ ok: true })).catch(e => sendResponse({ ok: false, error: e.message }));
    return true; // async response
  }
});
