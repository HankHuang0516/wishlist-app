# Dispatch #18: Chat report form without submission

In `client/` run `node --test qa/chat-report-draft-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4304), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: the peer message opens a form with five reasons and the privacy notice; closing the form restores focus and discards unsent text; archived history has no report entry. Uses only local GET fixtures and synthetic chat. No press on Submit, report call, external connections, writes, or production data.
