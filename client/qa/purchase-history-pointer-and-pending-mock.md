# Dispatch 18: purchase history pointer and pending-read behavior

From `client/`, with lockfile dependencies and Playwright Chromium installed:

```sh
QA_PORT=4566 node --test qa/purchase-history-pointer-and-pending-mock.e2e.mjs
```

Optional: `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`, `QA_EVIDENCE`. This uses an isolated localhost Vite instance, synthetic account state and fake GETs. Other API calls, outbound traffic, or real credentials are forbidden. Any 503 console entries are expected from the mock.

- At 390 × 420, scroll to the claim retry. Holding the pointer does not read; release begins one read. Clicking its old position during that read does not add another request. Account transactions remain visible, and a later ordinary retry can load claims.
- At 980 × 420, the Settings history link works on release and ordinary click. The History Back control is physically reachable after scrolling, even during an in-flight read. It returns to the original Settings query, and the next visit never shows the old delayed amount.
- At 390 × 420, guest navigation opens an empty login form with the intended return path and never requests private history.

Snapshots scrub displayed email, and no login, purchase, claim, or account action is submitted.
