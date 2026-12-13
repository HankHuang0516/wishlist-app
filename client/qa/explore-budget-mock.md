# Dispatch #18: Explore budget dialog with synthetic discovery

In `client/` run `node --test qa/explore-budget-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4278), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px: budget presets stay local until applying, clearing restores results, an inverted range stays unsubmitted, and exact decimal values arrive in the GET query. All records and images are synthetic and all requests are mocked on loopback. The server-side filtering implementation is not under test.
