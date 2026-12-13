# Dispatch #18 batch 225: competing drafts after a listing conflict

From `client/` with dependencies and local Playwright/Chromium installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b225 node --test qa/owned-listing-competing-draft-mock.e2e.mjs
```

Optional: `QA_PORT` (4525), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: dismissing the comparison keeps both original synthetic records
  unchanged and does not open an editor.
- 980px: a draft change while the comparison is open requires a fresh
  comparison. Clicking the old replacement choice does not discard either
  newer draft or original operation.
- 980px: explicitly choosing replacement transfers the original edits into
  the local editor based on the latest version, with a new draft revision.
  The listing is not saved.

Only isolated browser storage and local synthetic GETs. No product-code
changes, outbound requests, or submission.
