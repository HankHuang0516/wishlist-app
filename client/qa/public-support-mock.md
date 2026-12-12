# Public Support and Shared Wish smoke tests (#18, batch 2)

Run from a clean QA checkout with Node 24, no project environment files, and a
local Chromium. Follow the isolated Playwright install in [README.md](README.md).
Do not run against a deployed site.

```sh
cd client
npm ci --ignore-scripts
PLAYWRIGHT_MODULE=$qa_deps/node_modules/playwright \
QA_PORT=4179 QA_EVIDENCE=/tmp/wishlist-support-qa \
node --test qa/public-support-mock.e2e.mjs
```

Set `CHROMIUM_PATH` if using a preinstalled browser instead of Playwright's.
The browser uses the genuine Vite client and blocks external traffic,
credentialed API calls and writes. The public shared-wish and Explore
reads are intercepted locally using synthetic fixtures.

Scenarios: Terms and Privacy navigation and Back, guest account-deletion
information (never a delete request), opening and cancelling the Support
feedback draft without submission, and the guest shared-wish search handoff.
The test logs scroll before and after Back, request types, mock status and
screenshots. It does not open external links or verify Android, iOS or the
formal service.

The guarded warm-up visits the six public entry pages before timing
individual cases. It writes `warmup.json`; the standard locator and
case deadlines are unchanged. `QA_WARMUP_DELAY_MS=35000` can inject
a local startup delay for regression verification, but is not needed
for normal runs.
