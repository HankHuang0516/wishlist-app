# Dispatch #18: Read-only high-value product evidence

In `client/` run `node --test qa/explore-cp-evidence-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4279), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px: open and close a synthetic MSRP evidence card, distinguish insufficient evidence from a recommendation, and inspect category counts through the read-only draft preview. The source URL is an inert example and is never opened. No outbound network, real price lookup, evaluation request, or data change.
