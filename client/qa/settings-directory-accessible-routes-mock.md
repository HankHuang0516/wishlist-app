# Dispatch #18 batch 203: Traditional Chinese settings directory

From `client/` with dependencies and Playwright available:

```sh
QA_EVIDENCE=/tmp/dispatch18-b203 node --test qa/settings-directory-accessible-routes-mock.e2e.mjs
```

Optional: `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH` and `QA_PORT` (default 4503).
The suite warms the real app route on loopback and substitutes only synthetic
read responses. Outside requests and non-GET requests fail the scenarios.

- 390px: checks accessible labels and destinations for all six settings shortcuts.
- 980px: verifies advanced links are inaccessible while collapsed, can be
  revealed and hidden with the keyboard, and point to the right destinations.
- 390px: verifies gift settings readback distinguishes a hidden name and
  birthday from a visible address, without changing any permissions.

All screenshot captures replace email link text in the test DOM and clear
email controls before checking for exposed addresses. No product files are
modified; no settings changes or purchases are made.
