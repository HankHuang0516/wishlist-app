# Dispatch #18: My Listings, read only

Run from client after installing its pinned dependencies and Playwright/Chromium:
`node --test qa/my-listings-mock.e2e.mjs` (optional QA_PORT, QA_EVIDENCE, PLAYWRIGHT_MODULE and CHROMIUM_PATH).

The harness starts a local Vite instance, warms up the original route, and uses a synthetic session and fixtures. External requests and any non-GET requests are blocked. At 390px it checks listing details, expired cursor keeping existing rows, additional results and the Sold tab, and recovery from an initial 503 to a successful empty reply. It does not exercise account authorization, writes, publishing, or production.
