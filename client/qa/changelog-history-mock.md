# Dispatch #18: responsive release history

From `client/` with Vite and Playwright/Chromium installed:

```sh
node --test qa/changelog-history-mock.e2e.mjs
```

Optional: `QA_PORT` (default 4267), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
Vite warms up on loopback. The browser blocks outbound traffic and rejects all API requests except Home's unauthenticated, mocked GET for the source count.

- 320px: three adjacent release cards retain version/date/type and exact copy, stay in order, and wrap the actual text line boxes within the viewport.
- 980px: the large release archive retains the 2.0.0 release and its five notes.
- 390px: using Back on a direct entry replaces it with Home; the footer can open the history again.

These checks cover the release-note presentation, not the behavior of the features described in the notes.
