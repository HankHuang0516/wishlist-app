# Dispatch 18: partnership and guest privacy navigation

From `client/`, with lockfile dependencies and Playwright Chromium installed:

```sh
QA_PORT=4565 node --test qa/partner-and-privacy-guest-press-mock.e2e.mjs
```

The harness runs localhost Vite only and blocks external, API, credentialed and non-GET requests. Optional: `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`, `QA_EVIDENCE`.

- At 390 × 490, the partnership anchor jumps to the same-page Cooperation section only on release. Both inquiry links use the same unsubmitted form and browser Back restores the original URL and query.
- At 390 × 490, guest account-deletion guidance leads to privacy, sign-in with the correct return path, or an empty password-recovery form. Nothing is submitted or deleted.
- At 980 × 490, the Traditional Chinese privacy links lead to the appropriate deletion-guidance and support pages.

These are browser pointer holds and ordinary clicks, not device-native gestures. Snapshots scrub displayed email; no contact link is followed.
