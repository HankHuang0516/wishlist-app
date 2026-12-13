# Dispatch #18 batch 228: listing report receipt and review history

From `client/` with dependencies and local Playwright/Chromium:

```sh
QA_EVIDENCE=/tmp/dispatch18-b228 node --test qa/listing-report-acknowledgement-boundary-mock.e2e.mjs
```

Optional: `QA_PORT` (4528), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: an abandoned original operation clears only its browser marker;
  no report case is created.
- 980px: a confirmed receipt whose case is older than the visible review
  history cannot roll back the newer result or create a duplicate row.
- 390px: if local cleanup fails after confirmation, the UI distinguishes
  the confirmed result from the remaining local marker. Checking the same
  receipt again can clear that marker without resending a report.

Local synthetic GET fixtures only. No report or abandonment is submitted
and no real records, account credentials, or external sites are used.

Observation only: if local cleanup fails after confirmation, the pending
box still says the report result is unconfirmed. This conflicts with the
confirmed-receipt banner above it. Recorded separately, not counted as PASS.
