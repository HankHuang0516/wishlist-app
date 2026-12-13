# Dispatch #18: Explore sorting and view controls

In `client/` run `node --test qa/explore-sorting-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4291), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: price and newest sorts preserve search and category; all three reference-price sorts use the matching GET and display the appropriate explanation; regular retail evidence retains its distinct label and source. Switching grid/list preserves the rendered order and does not read the feed again. This verifies frontend requests/rendering against known fixture order, not backend sorting. No external links opened, writes, or production data.
