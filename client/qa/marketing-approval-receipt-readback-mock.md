# Dispatch #18 batch 218: marketing approval receipt readback

From `client/` with dependencies and Playwright installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b218 node --test qa/marketing-approval-receipt-readback-mock.e2e.mjs
```

Optional: `QA_PORT` (4518 by default), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
The original confirmation is a synthetic browser-local journal. All API
responses are loopback fixtures.

- 390px: two missing receipt reads preserve the original copy and ordered
  selections. The cancellation preview opens and dismisses without a write.
- 980px: an already cancelled confirmation does not claim to undo any other
  work; the separate read-and-close option is visible.
- 390px: the original applied version remains visible while the host product
  has not yet been reread. There is no resend or newly applied confirmation.

No upload, generation, approval, cancellation, or external request.
