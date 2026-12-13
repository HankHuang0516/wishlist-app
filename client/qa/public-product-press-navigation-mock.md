# Dispatch 18: public product pointer and navigation boundaries

From `client/`, with the lockfile dependencies and Playwright Chromium installed:

```sh
QA_PORT=4562 node --test qa/public-product-press-navigation-mock.e2e.mjs
```

Optional: `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`, `QA_EVIDENCE`. The harness starts isolated localhost Vite, blocks all external, credentialed and non-GET requests, and uses only synthetic fixtures and local SVG photos.

- At 390 × 420 and 980 × 420, the respective withdrawn and temporary-error Reload controls do not read while held for 550 ms. Release starts one read, and a normal click on the subsequent error can recover. During the held 503 retry, clicking the old button position does not start a new read.
- At 390 × 420 and 980 × 420, scroll to the withdrawn or ready Explore link and verify pointer hit-testing. Holding does not navigate; releasing and normal clicking both enter Explore. An immediate browser Back restores the original product URL, query, and screen state. If browser Back interrupts the route transition, no extra product read is required.
- In English, a valid source renders its detail and Explore link; an invalid kind renders the translated fallback without reading any product.

These are desktop pointer interactions at the specified viewport sizes, not native gesture tests. Screenshots scrub email addresses before capture.
