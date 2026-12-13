# Dispatch 18: report history pointer input and gated requests

From `client/`, with lockfile dependencies and Playwright Chromium installed:

```sh
QA_PORT=4568 node --test qa/listing-report-history-pointer-and-pending-mock.e2e.mjs
```

Optional: `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`, `QA_EVIDENCE`. Only localhost Vite and mocked GETs are used. The signed-in case uses synthetic account state. No report or login form is submitted. Console 503 responses come from the mock.

- At 390 × 490, scrolling within the report window does not block the refresh control. Holding delays activation until release, and double-clicking with a held reply sends a single GET. Only a confirmed empty result replaces the existing reports with the empty explanation.
- At 980 × 490, pagination preserves the first 25 records through a held request and its reported failure. A second click while pending does not use the cursor again. Retrying after failure with the same cursor appends the final record.
- At 390 × 360, scrolling back from the footer reaches the guest sign-in link. No report dialog or history API request occurs, and the login URL preserves the report destination.

The test does not check native gestures or live account permissions. Screenshots redact displayed email.
