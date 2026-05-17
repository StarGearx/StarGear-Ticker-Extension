// background.js - Manifest V3 service worker
// Polls Bitcoin price from 5 public APIs in priority order with failover.
// Updates the toolbar badge text every 60 seconds.
// Persists last successful price to chrome.storage.local for the popup.

const POLL_ALARM_NAME = "sg-poll";
const POLL_INTERVAL_MINUTES = 1; // 60s, Chrome alarms minimum granularity
const REQUEST_TIMEOUT_MS = 10000;
const BADGE_COLOR = "#ff8c2a"; // StarGear ember orange
const BADGE_TEXT_COLOR = "#000000";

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

function formatBadge(usd) {
  // Chrome badge text limit is 4 chars. Use compact "77K" or "126K" format.
  if (usd >= 1000) {
    return Math.round(usd / 1000) + "K";
  }
  return String(Math.round(usd));
}

function formatFull(usd) {
  return "BTC " + Math.round(usd).toLocaleString("en-US");
}

async function tick() {
  try {
    const price = await fetchPrice();
    await chrome.storage.local.set({ latestPrice: price, lastError: null });
    await chrome.action.setBadgeText({ text: formatBadge(price.usd) });
    await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
    if (chrome.action.setBadgeTextColor) {
      try { await chrome.action.setBadgeTextColor({ color: BADGE_TEXT_COLOR }); } catch {}
    }
    await chrome.action.setTitle({
      title: formatFull(price.usd) + " via " + price.source
    });
  } catch (err) {
    const msg = err.message || String(err);
    await chrome.storage.local.set({ lastError: msg });
    await chrome.action.setBadgeText({ text: "!" });
    await chrome.action.setBadgeBackgroundColor({ color: "#cc3333" });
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
