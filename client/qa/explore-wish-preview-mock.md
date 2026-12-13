# Dispatch #18: Explore wishlist selection previews

In `client/` run `node --test qa/explore-wish-preview-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4301), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: a full destination is disabled during add preview; a remove preview selects only the saved list; a mock 503 disables adding until a read confirms there are no wishlists. The confirm buttons are never clicked, and cancellation never creates a pending operation. Only loopback GETs, synthetic accounts and synthetic data; no real authentication, external connection or write.
