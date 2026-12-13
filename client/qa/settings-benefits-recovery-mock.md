# Dispatch #18: Account benefits readback

In `client/` run `node --test qa/settings-benefits-recovery-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4295), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: the read-only section labels the three distinct support options; an invalid marketing-allowance fixture prevents the UI from claiming Premium access until both reads recover; a 503 drops old displayed totals and confirmed zero appears only after valid reads. Store support links are checked but never opened. No payment, outbound calls, credential access, account change, or writes.
