# Dispatch #18 batch 227: read back an original chat report

From `client/` with dependencies and Playwright/Chromium installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b227 node --test qa/chat-report-receipt-readback-mock.e2e.mjs
```

Optional: `QA_PORT` (4527), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: a missing receipt preserves the original read-only reason and
  details. Explicitly reading the same receipt shows the receipt number and
  pending human review, without claiming content was removed.
- 980px: a transient read error retains the same original record across
  closing and reopening. The only report requests are GETs to its receipt.
- 980px: a synthetic noncanonical journal locks the form without requesting
  the receipt or clearing the journal.

No report, message, read-marker mutation, production data or outbound network.
