# Dispatch #18: report history version and cursor handling

From `client/`, run `node --test qa/listing-report-version-mock.e2e.mjs` with Vite and Playwright/Chromium. Optional: `QA_PORT` (4460), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 980px: a page that overlaps existing rows preserves the higher version in either direction and appends only new records. Double activation and a parallel refresh attempt send only one GET.
- 390px: a server-supplied cursor repeating one already read is blocked before another request. The existing history remains visible. An explicit refresh resets pagination and the cursor can again be used.
- 390px: the visitor sees a sign-in link with a return target but no private dialog, report controls or history read.

Only loopback synthetic GETs, no sign-in, sending, data deletion, or write.
