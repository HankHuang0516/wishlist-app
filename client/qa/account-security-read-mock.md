# Dispatch #18: Account security screens, read only

From `client/` with Vite and Playwright/Chromium installed:

```sh
node --test qa/account-security-read-mock.e2e.mjs
```

Optional: `QA_PORT` (default 4276), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

Synthetic 390px and 980px sessions verify keyboard navigation and focus restoration, password field metadata and empty-form gating, the scope of session revocation, and a separate danger-zone entry. The browser never enters credentials, submits either form, signs out, follows the deletion link, or changes security settings. Only mocked loopback GETs.
