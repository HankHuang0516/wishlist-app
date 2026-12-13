# Dispatch 18: shared wish retries and link activation

From `client/`, with lockfile dependencies and Playwright Chromium installed:

```sh
QA_PORT=4569 node --test qa/shared-wish-press-and-pending-mock.e2e.mjs
```

Optional: `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`, `QA_EVIDENCE`. This uses a localhost Vite server, synthetic share tokens and anonymous mocked GETs only. Console 404 and 503 messages are from the fixtures. The harness blocks outbound traffic, credentials and writes.

- Withdrawn and temporarily unavailable shares do not reload on mouse-down. Release starts one read, a click at the old control location during loading does not add a request, and a double-click after failure starts one pending retry.
- Back during a held retry returns to the previous invalid link and the late successful answer is not shown.
- The invalid share Explore link and both valid-share actions activate on release or normal click. The search uses the wish name; registration opens an empty form. No form is submitted.

Browser pointer input only; native gestures and live service behavior are out of scope. Screenshots redact displayed email.
