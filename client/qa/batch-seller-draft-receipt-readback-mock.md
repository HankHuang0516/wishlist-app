# Dispatch #18 batch 214: seller draft receipt comparison

From `client/` with dependencies and Playwright installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b214 node --test qa/batch-seller-draft-receipt-readback-mock.e2e.mjs
```

Optional: `QA_PORT` (4514 by default), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
A synthetic seller-draft journal is seeded locally. API requests are mock GETs
on loopback; the thumbnail is a synthetic one-pixel PNG.

- 390px: a missing original receipt retains the original fields; safe
  cancellation opens a preview and can return without sending anything.
- 980px: a conflict shows the newer server draft separately from the original
  fields. Selecting the server version only updates this browser form.
- 390px: when the original saved version is now older, choosing to keep local
  edits preserves the original text without saving.

No server writes, uploads, publication, cancellation, or external requests.
