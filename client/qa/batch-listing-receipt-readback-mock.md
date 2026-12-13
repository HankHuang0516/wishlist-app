# Dispatch #18 batch 211: original batch listing receipt

From `client/` with dependencies and Playwright installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b211 node --test qa/batch-listing-receipt-readback-mock.e2e.mjs
```

Optional: `QA_PORT` (4511 by default), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
Only synthetic data is used. A pending listing journal is seeded in an
isolated browser. Exact read sequences are matched against loopback fixtures.

- 390px: an original receipt returning 404 still blocks new work.
  Opening the safe-cancel preview and returning does not send a mutation.
- 980px: a confirmed listing receipt with no current listing does not create
  a replacement.
- 390px: a confirmed abandoned receipt clears the pending browser state.
  Reloading reads the private list without checking or replaying that operation.

No publication, cancellation, upload, or external requests are performed.
