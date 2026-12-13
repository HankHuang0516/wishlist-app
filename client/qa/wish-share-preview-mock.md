# Dispatch #18: Private wish sharing preview, without sharing

From `client/` with Vite and Playwright/Chromium installed:

```sh
node --test qa/wish-share-preview-mock.e2e.mjs
```

Optional: `QA_PORT` (default 4274), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

A synthetic wish's read-only preview contains name, owner-set budget and a local fake link, not notes or its AI price. A failed read hides the copy control and can be retried. Fake clipboard and Web Share implementations record inputs; the share-sheet stub cancels, and a clipboard failure exposes manual-copy instructions. Nothing is sent or written to the real clipboard, no share panel is opened, no public link is created, and all network requests are mocked loopback GETs.

Review follow-up: the fourth test checks the actual rendered share-menu label contrast (minimum 4.5:1 at ordinary text size) and saves the color measurement and screenshot. It intentionally reports the existing failure as a failing assertion, not a skipped case or a PASS. No application styles are changed.
