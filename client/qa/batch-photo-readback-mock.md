# Dispatch #18 batch 210: batch photo readback

From `client/` with dependencies and Playwright installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b210 node --test qa/batch-photo-readback-mock.e2e.mjs
```

Optional: `QA_PORT` (4510 by default), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
The suite opens the real batch form on loopback with a synthetic photo journal
and exact mock GET response sequences. It never reads a real photo.

- 390px: both original receipt reads return 404; cancel opens a preview
  and can return to readback, but no cancellation or upload is sent.
- 980px: a stored photo absent from the private list stays pending sync.
  Retrying local cleanup only rereads the private list.
- 390px: a photo already attached to a wish is not restored as a private draft.

No product change, upload, server mutation, or external request.
