# Dispatch 18: public listing reload and share expiry guards

From `client/`, with lockfile dependencies and Playwright Chromium installed:

```sh
QA_PORT=4567 node --test qa/public-listing-retry-and-expiry-guard-mock.e2e.mjs
```

Optional: `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`, `QA_EVIDENCE`. This uses an isolated localhost Vite instance, synthetic listings and photos, and mocked GET replies only. Real credentials, outbound traffic and writes are blocked. Console 404 and 429 entries come from the fixtures.

- At 390 × 620 and 980 × 620, respectively, a 404 withdrawn listing and a 429 limited listing do not reload while the pointer is held. Release starts one read; clicking the previous button position while loading does not trigger another. A double-click after the repeated failure starts just one pending recovery read.
- At 980 × 620, a simulated clock passes expiry before a foreground check. Trying to open share text shows the expiry notice without opening the preview. An explicit reload follows the new 404 result and clears the old inline notice.
- At 390 × 620, English gallery controls match the image index. An invalid ID shows the English unavailable screen without requesting a listing.

Screenshots scrub displayed email. No share is sent. Pointer tests do not cover device-native gestures.
