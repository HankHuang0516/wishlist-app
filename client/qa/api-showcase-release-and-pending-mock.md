# Dispatch 18: API showcase clipboard and navigation

From `client/`, with the lockfile dependencies and Playwright Chromium installed:

```sh
QA_PORT=4563 node --test qa/api-showcase-release-and-pending-mock.e2e.mjs
```

The harness uses the specified localhost port and its successor for the normal and deliberately invalid API configurations. Optional: `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`, `QA_EVIDENCE`. It blocks external, credentialed and non-GET requests and never calls an API. The browser clipboard is a fake and neither registration nor other account data is submitted.

- At 390 × 490, the endpoint is copyable on mouse release and ordinary click, not during a hold. The permission text distinguishes a link from credentials and private access.
- At 390 × 490 and 980 × 490, registration and documentation still open during a pending clipboard operation. Neither the destination nor a later return to the showcase displays a stale copied result. Both a hold/release and a regular click navigate to the proper destination. The scrolled docs Back button restores the original showcase URL.
- A deliberately invalid localhost configuration shows the unavailable label, hides the invalid address, and disables Copy.

These are desktop pointer interactions at the specified viewport sizes. Screenshots scrub displayed email before capture.
