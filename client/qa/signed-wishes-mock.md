# Dispatch #18: Signed-in wishes (read only)

From client with Vite dependencies and Playwright/Chromium installed:
`node --test qa/signed-wishes-mock.e2e.mjs`.
Optional: QA_PORT, QA_EVIDENCE, PLAYWRIGHT_MODULE and CHROMIUM_PATH.

Local Vite serves the actual page, with synthetic identity and mocked GET routes only. At 390px the suite checks local list search/sort, opening a private synthetic list, notes, AI estimate versus user budget, and history-preserving return to lists. Initial 503 must not look like an empty account; reload with a successful empty response does. No creating/editing/sharing actions, photos, production data, or outside connections.
