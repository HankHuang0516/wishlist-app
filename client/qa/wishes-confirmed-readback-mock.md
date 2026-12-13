# Dispatch #18 batch 222: confirmed wish and photo-removal readback

From `client/`, with project dependencies and Playwright/Chromium installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b222 node --test qa/wishes-confirmed-readback-mock.e2e.mjs
```

Optional: `QA_PORT` (4522), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: an existing creation receipt confirms only the original action.
  The selected list renders the current wish and budget from separate reads.
- 980px: a confirmed list receipt and a failed list refresh appear separately.
  The error does not count as an empty list. Reading the existing list works
  without recreating it.
- 390px and 980px: confirmed photo removal distinguishes a removed reference
  with file cleanup pending from confirmed file cleanup. Both clear only the
  original synthetic local markers.

All requests use local fixtures. No new list or wish is created, no photo is
uploaded or removed, no production data is read, and no request goes outside loopback.
