# Explore web mock E2E (dispatch #18)

Run from the project root with Node.js 24 or compatible and Playwright 1.60.0.
The QA harness uses the real Vite client in a fresh headless Chromium context;
the local test intercepts public reads only. Service-worker installation and
analytics are disabled in that context. Browser route interception, a dead
proxy and host resolution rules block non-loopback traffic. The client remains
unmodified. Do not aim this harness at a deployed site.

```sh
cd client
npm ci
qa_deps="$(mktemp -d)"
npm install --prefix "$qa_deps" --no-save playwright@1.60.0
node "$qa_deps/node_modules/playwright/cli.js" install chromium
PLAYWRIGHT_MODULE="$qa_deps/node_modules/playwright" \
  QA_EVIDENCE=/tmp/wishlist-explore-qa node --test qa/explore-mock.e2e.mjs
```

Set `CHROMIUM_PATH` to a preinstalled Chromium executable if needed, or
`PLAYWRIGHT_MODULE` to an absolute path to an existing Playwright module.
If the default npm cache is read-only, pass `--cache /tmp/wishlist-qa-npm`.
Choose a free loopback port via `QA_PORT` (default: 4178). The run writes
screenshots, a per-case JSON record with mocked HTTP status/query and blocked
network requests, and the Vite log to the evidence directory. No product
credentials, real data or production endpoints are needed.

Cases cover guest search/clear; filter apply/clear (390 and 320 CSS px);
local product photo controls and return; loading/failure/recovery
(`GET /api/discovery` 503 `DISCOVERY_UNAVAILABLE`, from the pinned server
route); guest recommendations sign-in and browser Back; desktop search;
and 150% per-element CSS text size on the 390px resting Explore result
(measured heading and search input before and after, not native font size
or full-page zoom).

At baseline 21d122cc the 320px filter test reproduces a layout issue: after
choosing category, budget and county, the selected area control extends to
344px. See the case's `-applied.png` and `appliedLayout` record. This test
deliberately remains failing: dispatch #18 records application issues
without fixing them. The other test outcomes do not verify native devices,
real accounts, the live backend, service workers or analytics.

### Cold Vite startup

The runner opens the real Explore page in a separate, guarded warm-up
context first. It waits for a fixture product to render, not just the
Vite ready banner. Warm-up has its own budget and writes
`warmup.json`. The ordinary 9-second locator and 45-second per-case
budgets are unchanged, and cases use fresh contexts.

For a cold-start regression check, set `QA_WARMUP_DELAY_MS=35000` to
delay the warm-up's first local navigation by 35 seconds. Leave it
unset for ordinary runs.
