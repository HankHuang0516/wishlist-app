# Dispatch #18 batch 204: wish update readback

From `client/` with dependencies and Playwright installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b204 node --test qa/wishes-update-readback-mock.e2e.mjs
```

Optional: `QA_PORT` (default 4504), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

The test preloads a synthetic pending operation in an isolated browser using
the app's normal local journal module. It does not issue the original write.
A loopback Vite app is warmed before the cases; all API replies are fixture GETs.

- 390px: original list fields are separate from the current private list readback.
- 980px: original item name, notes, link, price and currency are separate from
  the current values. The saved link is displayed as data, not opened.
- 390px: repeated 404 on a pending delete does not confirm deletion or allow
  creating a replacement while the original operation is unresolved.

No server mutations, outside requests, or product file changes. The test does
not execute journal cleanup or a retry of the original write.
