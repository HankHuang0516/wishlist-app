# Dispatch #18: guest public wishlist dashboard

From client with the Vite dependencies and Playwright/Chromium installed, run
`node --test qa/public-wishlist-dashboard-mock.e2e.mjs`.
Optional: QA_PORT, QA_EVIDENCE, PLAYWRIGHT_MODULE and CHROMIUM_PATH.

Renders the actual page in loopback Vite/Chromium with an anonymous browser. It checks the synthetic public list cards and their detail links, local sorting and search, and distinguishes 503 from a confirmed empty reply. Public GETs only; no owner-only or write actions, external networking, real accounts or data.
