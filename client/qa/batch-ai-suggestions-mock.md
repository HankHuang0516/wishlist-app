# Dispatch #18: private batch draft suggestions

From `client/`, run `node --test qa/batch-ai-suggestions-mock.e2e.mjs` with Vite and Playwright/Chromium. Optional: `QA_PORT` (4457), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 980px: an AI suggestion may fill untouched fields but never overwrites the seller's title, price or condition; reference price and seller price are separate. The explanation opens and closes from the keyboard.
- 390px: missing price evidence stays unknown, leaves seller price empty and does not turn the item into a gift.
- 390px: an inconsistent range is ignored. A subsequent valid GET can provide a midpoint, with the explicit warning that it is not verified market pricing.

Local synthetic records, AI replies and pixel images only. No AI job started, no upload, save, publication, or external network request.
