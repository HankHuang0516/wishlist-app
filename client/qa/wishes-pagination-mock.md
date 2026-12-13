# Dispatch #18: Read-only wish pagination and capacity

From `client/` with Vite and Playwright/Chromium installed:

```sh
node --test qa/wishes-pagination-mock.e2e.mjs
```

Optional: `QA_PORT` (default 4273), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

Synthetic 25+1 lists, 50+1 wishes, and repeatable 503 responses followed by successful reloads. Tests check that search includes only loaded lists, capacity includes unloaded wishes, old data remains available after a failed reload, and an empty state appears only after a successful empty response. Local mocked GET requests only; no edits, uploads, writes, or external connections.
