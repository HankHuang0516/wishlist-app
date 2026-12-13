# Dispatch #18: Giveaway notices, read and local drafts

In `client/` run `node --test qa/gift-notices-draft-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4289), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: saved kinds and delivery methods; all 11 kind controls; unavailable email for an unverified address; discarding a local kind and auto-ask draft on close and restoring focus; a mocked 503 and automatic retry that restores saved settings. Only synthetic GETs. The save/stop controls are never activated and no request leaves loopback. No production account, actual setting change, email, push, inquiry, or listing.
