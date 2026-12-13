# Dispatch #18: Saved source inquiry, read only

In `client/`, run `node --test qa/source-reply-room-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4285), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: a mock delivered inquiry shows the saved receipt, original seller reply and unread count; pending withdrawal retains history when the read-state GET returns 503 and cannot reopen; a cancelled inquiry lets the user open and discard an unsent draft, then restores the original question on reopening. The read marker and send buttons are never activated. No external requests, writes, actual seller contact, product files or production data.
