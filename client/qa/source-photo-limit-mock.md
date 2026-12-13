# Dispatch #18: source photo import cap and count verification

From `client/`, run `node --test qa/source-photo-limit-mock.e2e.mjs` with Vite and Playwright/Chromium. Optional: `QA_PORT` (4452), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 980px: 40 source photos vs 32 imported, with a keyboard-accessible ordered strip. Repeated previous/next uses the imported range, never a 33rd image.
- 390px: stale completeness remains explicit both during a held image read and after it succeeds. Loading is neither success nor failure.
- 390px: impossible cap and mismatched imported count each show unconfirmed, with no gallery/photo read. An explicit read with valid data recovers.

Photos and tiles are synthetic, fulfilled in the browser before network access; API is fake loopback GET. No source originals, outbound requests, sign-in, or writes.
