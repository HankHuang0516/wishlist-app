# Dispatch #18: legacy wish detail editing guards

From `client/`, run `node --test qa/legacy-wish-edit-guards-mock.e2e.mjs` with Vite and Playwright/Chromium. Optional: `QA_PORT` (4461), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 980px: edit local values without saving; Cancel and reopen restores the confirmed title, notes, price, and budget/currency fields.
- 390px: invalid decimal amount, negative budget, unknown currency and a non-URL reference fail locally. The forms retain the draft until Cancel.
- 390px: enlarge a generated local SVG with the keyboard, then close the image and return to the same wish. Budget, reference price and link remain intact.

Only loopback fake GETs and synthetic data. No link followed, delete, upload, successful save, or write.
