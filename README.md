# StarGear Ticker (Browser Extension)

Bitcoin price ticker in the browser toolbar. Companion to the macOS app at https://github.com/StarGearx/StarGear-Ticker.

## What it shows in the toolbar

* A compact badge on the extension's toolbar icon, formatted like `77K`, `99K`, `126K` (the current BTC/USD price, rounded to the nearest thousand, capped at 4 characters because that is Chrome's badge limit).
* The badge uses StarGear ember orange (`#ff8c2a`) with black text. If all five APIs fail, the badge turns red and shows `!`.
* Click the icon to open a small popup with:
  * The full BTC/USD price (for example `BTC 99,712`)
  * The source provider that served the value (mempool.space, coinbase, kraken, blockchain.info, or coingecko)
  * The timestamp of the last successful update
  * A manual "Refresh now" button

## What it does NOT do

* No charts, no sparklines, no history graphs.
* No price alerts, no notifications, no sound.
* No currencies other than USD.
* No 24h change, no percentage moves, no high/low.
* No accounts, no API keys, no login.
* No tracking, no telemetry, no analytics, no third-party scripts.

## APIs called

The service worker tries these five endpoints in priority order and uses the first one that returns a valid USD spot price. Polling interval is 60 seconds (Chrome alarms minimum).

1. https://mempool.space/api/v1/prices
2. https://api.coinbase.com/v2/prices/BTC-USD/spot
3. https://api.kraken.com/0/public/Ticker?pair=XBTUSD
4. https://blockchain.info/ticker
5. https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd

No telemetry. No analytics. The only outbound requests this extension ever makes are to those five hosts, and only to read the public BTC/USD spot price.

## Install

Works in any Chromium-based browser: Helium, Chrome, Brave, Edge, Arc, Vivaldi.

1. Download this folder (either `git clone`, or download the ZIP from the Releases page and unzip it).
2. Open the extensions page in your browser:
   * Helium, Chrome, Brave, Vivaldi: `chrome://extensions`
   * Edge: `edge://extensions`
   * Arc: open Settings, then Extensions
3. Toggle **Developer mode** on (top-right corner in most browsers).
4. Click **Load unpacked**.
5. Select the unzipped `StarGear_Ticker_Extension` folder.
6. The StarGear icon appears in the toolbar. Pin it if your browser hides extensions by default.

## Build from source

None needed. The folder IS the unpacked extension. There is no bundler, no transpiler, no `npm install`. Plain ES modules, plain CSS, plain HTML, four PNG icons. If you can read the files, you can audit the entire extension in a few minutes.

## License

MIT. See `LICENSE`.

## Acknowledgements

Price data, with thanks, from:

* mempool.space
* Coinbase
* Kraken
* blockchain.info
* CoinGecko

And the companion macOS app, [StarGear Ticker](https://github.com/StarGearx/StarGear-Ticker).
