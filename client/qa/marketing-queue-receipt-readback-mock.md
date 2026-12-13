# Dispatch #18 batch 217: marketing queue receipt readback

From `client/` with dependencies and Playwright installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b217 node --test qa/marketing-queue-receipt-readback-mock.e2e.mjs
```

Optional: `QA_PORT` (4517 by default), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
A synthetic original queue is seeded into an isolated browser's local
journal. Receipt reads and all other requests use loopback fixtures.

- 390px: missing generation receipt retains the original version. The
  cancel preview is opened and dismissed without sending cancellation.
- 980px: missing revision receipt shows the original two slots and prompt.
- 390px: a confirmed original queue whose job is now absent is not recreated.

No enqueue, generation, approval, upload, cancellation, or external request.
