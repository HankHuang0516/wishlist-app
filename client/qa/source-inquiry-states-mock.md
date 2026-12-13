# Dispatch #18: Source inquiry drafts and gift draw status

In `client/` run `node --test qa/source-inquiry-states-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4287), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: an inquiry waiting for a route opens a correction draft from the latest saved question and can discard it; an unavailable source keeps the history but cannot open the editor; the gift inquiry shows queued, won, not drawn, and queued after the draw as mocked status responses, one at a time. Refresh uses GET; there is no external connection, send, actual draw, or inquiry quota usage.
