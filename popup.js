// popup.js - popup logic for the StarGear Ticker browser extension.
// Reads latest price from chrome.storage.local (populated by background.js)
// and renders it. Subscribes to storage changes so the UI updates live
// while the popup is open and a tick happens behind it.

const priceEl = document.getElementById("price");
const sourceEl = document.getElementById("source");
const updatedEl = document.getElementById("updated");
const errorEl = document.getElementById("error");
const refreshBtn = document.getElementById("refresh");

function formatPrice(usd) {
  if (!isFinite(usd) || usd <= 0) return "\u20BF ...";
  return "\u20BF " + Math.round(usd).toLocaleString("en-US");
}

function formatRelative(ts) {
  if (!ts) return ",";
  const seconds = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return seconds + " seconds ago";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes + " min ago";
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours + " hr ago";
  return new Date(ts).toLocaleString();
}

function render(state) {
  const price = state && state.latestPrice;
  const err = state && state.lastError;
  if (price && isFinite(price.usd)) {
    priceEl.textContent = formatPrice(price.usd);
    sourceEl.textContent = price.source || ",";
    updatedEl.textContent = formatRelative(price.timestamp);
  } else {
    priceEl.textContent = "\u20BF ...";
    sourceEl.textContent = ",";
    updatedEl.textContent = "fetching";
  }
  errorEl.textContent = err || "";
}

async function load() {
  const state = await chrome.storage.local.get(["latestPrice", "lastError"]);
  render(state);
}

// Tick the "updated" relative timestamp every second while popup is open.
let tickHandle = null;
function startRelativeTick() {
  if (tickHandle) return;
  tickHandle = setInterval(() => {
    chrome.storage.local.get(["latestPrice"]).then(s => {
      if (s && s.latestPrice && s.latestPrice.timestamp) {
        updatedEl.textContent = formatRelative(s.latestPrice.timestamp);
      }
    });
  }, 1000);
}

// React to background.js updates in real time.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  chrome.storage.local.get(["latestPrice", "lastError"]).then(render);
});

refreshBtn.addEventListener("click", () => {
  refreshBtn.disabled = true;
  refreshBtn.textContent = "Refreshing";
  chrome.runtime.sendMessage({ type: "REFRESH_NOW" }, (response) => {
    refreshBtn.disabled = false;
    refreshBtn.textContent = "Refresh";
    if (chrome.runtime.lastError) {
      errorEl.textContent = "Refresh failed: " + chrome.runtime.lastError.message;
    }
  });
});

load();
startRelativeTick();

window.addEventListener("unload", () => {
  if (tickHandle) clearInterval(tickHandle);
});
