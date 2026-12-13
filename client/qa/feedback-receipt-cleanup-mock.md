# Dispatch #18 batch 224: feedback receipt cleanup

From `client/` with dependencies, local Playwright and Chromium:

```sh
QA_EVIDENCE=/tmp/dispatch18-b224 node --test qa/feedback-receipt-cleanup-mock.e2e.mjs
```

Optional: `QA_PORT` (4524), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: inject a single failure in test-session storage cleanup after receipt.
  Keep the receipt visible, expose only cleanup retry, and verify that the
  retry does not request another receipt or send feedback.
- 980px: simulate a newer journal appearing before the read-back after cleanup.
  The old receipt is hidden; the newer original is preserved and queried
  only on explicit safe reload.
- 390px: hold the fake GET to verify the recovery status and disabled email
  control while the original operation is being loaded.

All HTTP is local synthetic GET. The test changes no application source,
sends no feedback or email, and removes email text before taking screenshots.
