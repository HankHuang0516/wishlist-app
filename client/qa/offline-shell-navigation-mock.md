# Dispatch #18: offline banner and local navigation

From `client/`, run `node --test qa/offline-shell-navigation-mock.e2e.mjs` with Vite and Playwright/Chromium. Optional: `QA_PORT` (4459), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 980px: simulate an initially offline browser. Its banner persists when navigating to Privacy and back to the exact Terms URL; becoming online removes the banner without reloading.
- 390px: the main Help content remains available. Separately sample top/mid/bottom of the chat link in the bottom navigation. If the banner covers it, record a finding rather than PASS for navigation visibility. Compare the offline and online screenshots.
- 980px: repeated offline/online events do not duplicate the banner or lose current navigation state.

The test represents connectivity by browser events only. It does not verify actual offline caching or service behavior. No API request, external connection, credential or write.
