# Dispatch #18: Explore product address, read only

In `client/` run `node --test qa/explore-product-deeplink-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4290), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: an item already present in Explore opens without a redundant standalone read; a standalone listing returns a synthetic 503 and is recovered by an explicit retry; closing the failed deep link clears only `open` and retains search and category. Uses local photos and GET fixtures. Contact links are checked but never activated. No outbound connection, product change, write, or real listing.
