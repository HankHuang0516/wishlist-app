# Dispatch #18: public product share and copy fallbacks

From `client/`, run `node --test qa/product-share-fallback-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4450), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: a synthetic share sheet keeps the trigger disabled while pending. Cancelling restores the button and shows neither a copy confirmation nor a failure.
- 980px: without a share sheet, simulated clipboard success receives the price, title and exact public URL for the external product.
- 390px: clipboard refusal shows the full local product URL and priced text in a read-only field, automatically selected on focus. Typing cannot change it.

Vite and the fake GETs are loopback-only. The synthetic share sheet and clipboard perform no system action. No account, outbound request, upload, or send.
