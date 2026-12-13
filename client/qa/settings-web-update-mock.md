# Dispatch #18: Website update readback

In `client/` run `node --test qa/settings-web-update-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4298), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: checking and matching current version; mismatched shell then a ready update and a cancelled confirmation; final recheck returns a mock 503 and prevents reload. Both version metadata and shell are loopback fixtures, not real deploys or service-worker behavior. No credentials on the version reads, external contacts, writes, or actual reload.
