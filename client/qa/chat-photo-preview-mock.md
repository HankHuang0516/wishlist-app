# Dispatch #18: Chat photo readback and local preview

In `client/` run `node --test qa/chat-photo-preview-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4302), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: a generated WebP is enlarged from the existing chat read; a simulated 503 retains the rest of history; a generic unsupported text file is rejected and a generated photo can be previewed, captioned locally and removed. There is no click on the send control, no outbound connection, no real photograph or account, and no upload/write.
