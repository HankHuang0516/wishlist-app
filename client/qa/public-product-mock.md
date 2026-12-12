# Dispatch #18 · Public product detail mock E2E

Run in a clean checkout with no local Vite environment files. Use Node 24
and Playwright 1.60.0. From `client/`, after `npm ci`:

```sh
npm install --no-save --package-lock=false playwright@1.60.0
npx playwright install chromium
node --test qa/public-product-mock.e2e.mjs
```

The runner warms the real Vite page before the individual test timeouts.
Each case opens a new anonymous Chromium context. All fixture data and
images are synthetic. The browser intercepts API requests, rejects
non-loopback destinations, non-GET and credentialed requests, and
replaces the analytics iframe with an inert document. Unexpected
requests and page errors fail the test.

Covered at 390px: public source photo navigation and selection,
external product without photos, 404 with Explore and browser Back,
503 followed by one successful reload, and an invalid link with no API
requests. This does not exercise checkout, real accounts, inquiry
submission, the formal backend, or native devices.

Default output is `.qa-artifacts/public-product/`: PNGs, JSON request
logs and a Vite log. Set `QA_EVIDENCE` (absolute path) to change the
destination, `QA_PORT` if 4183 is in use, or `CHROMIUM_PATH` to use
an already installed Chromium binary.
