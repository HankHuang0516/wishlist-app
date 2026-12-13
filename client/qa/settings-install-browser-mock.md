# Dispatch #18: Web app installation messages

In `client/` run `node --test qa/settings-install-browser-mock.e2e.mjs` with Vite and Playwright/Chromium installed. Optional: `QA_PORT` (4296), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

390px/980px, zh-TW: a synthetic browser install prompt stays disabled while pending and gives manual help after dismissal; accepting the prompt stays distinct from the simulated browser installation event; a mocked touch iPad with desktop UA gets Safari steps. Only local GET fixtures and synthetic browser events, no native installation, external page, real device, writes or shipment.
