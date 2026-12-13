# Dispatch #18: friend profile reads (local mock)

From client with Vite dependencies and Playwright/Chromium installed:
`node --test qa/friend-profile-mock.e2e.mjs`.
Optional: QA_PORT, QA_EVIDENCE, PLAYWRIGHT_MODULE and CHROMIUM_PATH.

390px Chromium covers explicit masked fields and synthetic visible fields, confirmed following-state display, 503 retry versus 404, and a guest's exact sign-in return with no target reads. Requests are mock GETs on loopback. No follow action, access-control bypass attempt, real accounts, real birthdays, or external images.
