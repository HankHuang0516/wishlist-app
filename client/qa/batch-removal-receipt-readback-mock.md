# Dispatch #18 batch 212: batch photo removal receipt

From `client/` with dependencies and Playwright available:

```sh
QA_EVIDENCE=/tmp/dispatch18-b212 node --test qa/batch-removal-receipt-readback-mock.e2e.mjs
```

Optional: `QA_PORT` (4512 by default), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
A synthetic pending removal is seeded using the application's local journal
builder. The browser makes exact, ordered loopback mock GETs only.

- 390px: original receipt remains pending after two 404s; open and cancel the
  stop preview without sending a stop or retry.
- 980px: a confirmed removal from the private list does not claim that the
  underlying file cleanup is finished when the receipt says it is pending.
- 390px: a confirmed completed cleanup shows its distinct status; reopening
  after local journal cleanup does not reread or replay the original removal.

No actual removal, upload, cancellation, publishing, or external request.
