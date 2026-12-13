# Dispatch #18 batch 206: manual listing receipt recovery

From `client/` with dependencies and Playwright installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b206 node --test qa/manual-listing-receipt-recovery-mock.e2e.mjs
```

Optional: `QA_PORT` (default 4506), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
The isolated browser seeds a synthetic pending draft through the app's local
journal builder. Exact read sequences are checked against loopback fixtures.

- 390px: missing receipt leaves the original fields locked. Opening the
  safety cancellation preview never confirms cancellation or retries creation.
- 980px: a draft receipt is explicitly not public. Acknowledging it clears
  only the synthetic browser journal and opens an empty form.
- 390px: a confirmed creation receipt with no current listing does not
  recreate the removed listing.

No real photos, API writes, cancellation, publication, or external requests.
