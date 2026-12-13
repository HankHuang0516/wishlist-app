# Dispatch #18: public wishlist and wish details (read only)

From client with Vite and Playwright/Chromium installed:
`node --test qa/public-wishlist-detail-mock.e2e.mjs`.
Optional: QA_PORT, QA_EVIDENCE, PLAYWRIGHT_MODULE and CHROMIUM_PATH.

Uses the actual page in local Vite on loopback, fresh guest Chromium sessions and mocked GETs. At 390px checks guest registration, an item detail modal, reference price versus budget, and 404 versus a successful empty list. External links are inspected, never opened. No sharing, claims, private reads, or any writes.
