# Dispatch #18: Explore category preview and recent choices

From `client/`, run `node --test qa/explore-category-recent-mock.e2e.mjs` with Vite and Playwright/Chromium. Optional: `QA_PORT` (4454), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 980px: a quick pointer exit cancels category preview. Long enough hover changes the preview only. The dialog fits a shorter window, wraps keyboard focus, and returns focus after Escape or outside click without reading products.
- 980px: recover from corrupt recent data; only keep four recent entries. Reselecting a recent entry moves it to the front without duplication, and reload reads the stored order.
- 390px: Back returns from child to parent without changing results. When only the recent-category browser storage write fails, the parent filter still commits and survives reload via the URL.

Only synthetic loopback GETs. No external connections or service writes; storage tests use disposable browser contexts.
