# Dispatch #18: Read-only meetup and unsent edit

In `client/` run `node --test qa/chat-meetup-preview-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4303), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: the original edit stays visible but locked after a newer version arrives; cancelled meetup keeps prior consent distinct and shows privacy notes; a simulated read failure is not treated as an empty result. All places, accounts and appointments are synthetic. No send, confirmation, cancellation, contact, external connection or production data.
