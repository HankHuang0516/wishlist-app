# Dispatch #18: Explore category picker, read only

In `client/` run `node --test qa/explore-categories-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4280), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px: full-width English alias search, selecting and clearing a category, local recent category display, the mobile parent/child flow and no-match state, and desktop arrow-key focus. The picker preview/search does not fetch products; committing a choice uses mocked loopback GETs only. Recent categories live only in the isolated browser context. No backend writes or external connections.
