# Dispatch #18: feedback dialog without sending

From `client/` with Vite and Playwright/Chromium installed:

```sh
node --test qa/feedback-dialog-read-mock.e2e.mjs
```

Optional: `QA_PORT` (default 4268), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

320px Traditional Chinese: footer entry, form labels, screen fit, and focus restoration after closing and Escape. 390px English: header entry, in-dialog tab loop, and empty-reply-email gating. 390px Traditional Chinese: inject one local IndexedDB open failure, verify the form stays locked, and exercise the explicit storage reread. No submission, account, real address, actual backend, or external traffic. The harness treats **any** API request as unexpected.
