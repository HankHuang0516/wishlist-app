# Dispatch #18: Explore combined filters and visitor feed

In `client/` run `node --test qa/explore-filter-combinations-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4293), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: combined source, condition, category and area filters only apply on confirmation; Escape discards the draft, and clearing a confirmed empty filter result preserves the search; visitors see the recommendation sign-in explanation without a private feed call. Only anonymous loopback GETs with synthetic data. No sign-in, external connection, write, or production data.
