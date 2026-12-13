# Dispatch #18 batch 223: listing receipt and current version

From `client/`, with dependencies and local Playwright/Chromium installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b223 node --test qa/owned-listing-receipt-comparison-mock.e2e.mjs
```

Optional: `QA_PORT` (4523), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: a confirmed receipt and an unavailable current read are distinct.
  An explicit read of the same receipt shows the later version without
  replacing the original submitted name, description, and price.
- 980px: a conflict shows original and current values side by side without
  starting a new edit.
- 980px: an abandoned receipt cannot be retried. Acknowledging it clears
  its synthetic browser marker only and leaves the latest listing visible.

All HTTP calls are local synthetic GETs. No edits, retry writes,
cancellations, production data, or outbound traffic.
