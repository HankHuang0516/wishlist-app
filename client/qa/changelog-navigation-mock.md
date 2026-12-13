# Dispatch #18: Changelog and back-navigation

From client with Vite and Playwright/Chromium installed:
`node --test qa/changelog-navigation-mock.e2e.mjs`.
Optional: QA_PORT, QA_EVIDENCE, PLAYWRIGHT_MODULE and CHROMIUM_PATH.

A loopback-only guest browser verifies pinned published-in-code release cards, version/date and release type, and a historical verification note. At 390 and 980px it opens the changelog from the terms and privacy footers, then checks Back returns to the same URL including its query. The historical text is checked as presentation, not as proof that each described feature works. No API or external connections.
