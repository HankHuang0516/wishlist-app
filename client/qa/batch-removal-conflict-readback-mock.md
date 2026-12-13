# Dispatch #18 batch 213: conflicting batch photo removal receipts

From `client/` with dependencies and Playwright installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b213 node --test qa/batch-removal-conflict-readback-mock.e2e.mjs
```

Optional: `QA_PORT` (4513 by default), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
The loopback suite seeds a synthetic original removal in the browser journal.

- 980px: a version conflict displays the newer server draft, disables new
  work, and rechecks only the same original operation.
- 390px: an unavailable photo is not treated as successful removal. The
  original journal can be closed locally without submitting a new removal.
- 390px: a receipt for an already stopped operation unlocks the form and
  does not reread or resend that operation on reload.

Fake GETs only; no actual removal, stopping, upload, or external request.
