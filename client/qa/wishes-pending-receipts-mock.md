# Dispatch #18 batch 205: original wish creation and photo removal receipts

From `client/` with dependencies and Playwright available:

```sh
QA_EVIDENCE=/tmp/dispatch18-b205 node --test qa/wishes-pending-receipts-mock.e2e.mjs
```

Optional: `QA_PORT` (default 4505), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
An isolated browser seeds synthetic pending markers using the app's local
journal. All API calls are mocked GETs on loopback, with exact order checked.

- 390px: 404 on the original creation receipt leaves creation blocked. A
  second 404 reads the same receipt and never retries the write.
- 980px: a confirmed deleted creation receipt lifts the local block without
  creating a replacement or opening a nonexistent list.
- 390px: 404 for both the original removal receipt and the upload lookup
  leaves removal pending. Reading again does not retry deletion or upload.

No real photos, external network, or product file changes. No server write,
resend, upload, or deletion is invoked.
