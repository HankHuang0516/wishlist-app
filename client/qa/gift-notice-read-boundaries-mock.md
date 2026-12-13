# Dispatch #18 batch 229: giveaway notice read boundaries

From `client/` with dependencies and Playwright/Chromium installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b229 node --test qa/gift-notice-read-boundaries-mock.e2e.mjs
```

Optional: `QA_PORT` (4529), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: synthetic 401 terminates automatic reads in the summary and dialog,
  without showing empty preferences or save controls.
- 980px: a malformed response and a temporary 503 retry on the test clock
  with increasing delays. The valid response then displays unique kinds
  in catalogue order.
- 390px: double activation opens one dialog; closing during the retry delay
  cancels that retry and refreshes the summary once.
- 980px: two local toggles restore the existing selection and button state.

Only local synthetic GETs; no preference saved or stopped, and no email,
push notification, inquiry, or outbound request.
