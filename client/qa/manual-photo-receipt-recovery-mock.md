# Dispatch #18 batch 207: original manual photo receipt

From `client/` with dependencies and Playwright available:

```sh
QA_EVIDENCE=/tmp/dispatch18-b207 node --test qa/manual-photo-receipt-recovery-mock.e2e.mjs
```

Optional: `QA_PORT` (4507 by default), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
The test seeds a synthetic manual photo journal in an isolated browser.
The exact API sequences are local mock GETs. No real images are used.

- 390px: a missing original receipt keeps the form locked. Reading again
  uses the same operation ID without invoking upload or cancellation.
- 980px: the receipt for an already attached photo does not add it again.
  After acknowledging it, the confirmation preview has zero selected photos.
- 390px: an already abandoned receipt can be acknowledged locally and the
  form unlocks without a fresh upload.
