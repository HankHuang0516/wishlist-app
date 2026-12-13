# Dispatch #18: Storefront safety UI, no account changes

From `client/` with Vite and Playwright/Chromium installed, run:

```sh
node --test qa/storefront-safety-mock.e2e.mjs
```

Optional: `QA_PORT` (default 4275), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

Three local mock scenarios cover a blocked viewer's unavailable follow control and public product details, seller report and block prompt dismissal without submitting, and the absence of self-interaction controls in the viewer's own storefront. Synthetic accounts only. No real reports, follows, blocks, changes, or external traffic.
