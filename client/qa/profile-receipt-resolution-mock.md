# Dispatch #18 batch 221: profile receipt readback

Run from `client/` with project dependencies and locally installed Playwright
and Chromium:

```sh
QA_EVIDENCE=/tmp/dispatch18-b221 node --test qa/profile-receipt-resolution-mock.e2e.mjs
```

Optional: `QA_PORT` (4521), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: two synthetic missing receipts keep the original journal and lock
  the nickname field. Open and dismiss the safe-cancel preview without
  submitting it. An explicit read of the same receipt returns a conflict;
  the latest confirmed nickname is shown and the acknowledged marker clears.
- 980px: the original change applied at version 1, but version 4 superseded
  it. The field shows version 4 and the UI doesn't report a fresh save.
- 390px: an abandoned receipt clears the local marker without overriding
  the confirmed nickname.

The isolated local journal is seeded with synthetic data. All HTTP calls
are mocked loopback GETs; no operation is submitted, stopped, or replayed.
