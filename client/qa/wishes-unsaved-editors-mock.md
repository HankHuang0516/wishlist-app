# Dispatch #18: Wish editors, no saved changes

From `client/` with Vite and Playwright/Chromium installed:

```sh
node --test qa/wishes-unsaved-editors-mock.e2e.mjs
```

Optional: `QA_PORT` (default 4272), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

Using a synthetic account and a loopback-only mock, test private-list defaults, reopening after cancel, existing-wish budget versus reference price, and photo-mode labels while typing an inert example URL. No form is submitted, no file is picked, no camera is opened, and no image URL is fetched. Only local mocked GET requests are allowed.
