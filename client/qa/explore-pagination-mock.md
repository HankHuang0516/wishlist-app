# Dispatch #18: Explore product pagination

In `client/` run `node --test qa/explore-pagination-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4281), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

At 390px, 60 synthetic products then one more verify real scroll-triggered reads, loading state, 503 retention and explicit retry using the same cursor, and recovery from a simulated 409 changed snapshot by fetching a fresh first page. All data and images are local mock responses. No backend writes or external connections.
