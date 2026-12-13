# Dispatch #18: Explore response and URL guards

From `client/`, run `node --test qa/explore-response-guards-mock.e2e.mjs` with Vite and Playwright/Chromium. Optional: `QA_PORT` (4458), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: an incomplete result and a mismatched product key are rejected instead of shown as empty. Double activation of retry only reads once. County selection and Back preserve the search.
- 980px: map totals that conflict and duplicate points are rejected. When a valid reply arrives, the delayed map module shows loading before the verified mock counts.
- 390px: unknown display, mode, feed and an incompatible sort fall back to defaults. Grid/list navigation and Back preserve the query; sorting and Back restore the earlier view.

All reads use loopback synthetic responses, with no account, writes or outbound requests. The map is exercised with a local empty style and no live tiles.
