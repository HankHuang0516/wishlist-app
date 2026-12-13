# Dispatch #18: purchase history and claim read isolation

In `client/`, run `node --test qa/purchase-history-independent-mock.e2e.mjs` with Vite and Playwright/Chromium. Optional: `QA_PORT` (4455), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 980px: held account-history GET shows loading while claim history remains readable. On receipt, the table has the four header labels and the original machine-readable date.
- 390px: a synthetic 401 offers sign-in with the expected return target. Double activation of retry sends one GET; the already successful account panel stays unchanged.
- 390px: an unavailable claim with additional hidden fields does not render or read its image. On explicit retry, a properly redacted row shows only the unavailable explanation and date, alongside a separate visible claim.

All identities and responses are synthetic. The browser contacts only loopback; no sign-in, payment, subscription, claim change, or delivery.
