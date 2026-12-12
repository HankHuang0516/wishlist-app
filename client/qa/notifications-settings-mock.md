# Dispatch #18: Notification settings (read only)

From client with Vite dependencies and Playwright/Chromium available, run
`node --test qa/notifications-settings-mock.e2e.mjs`.
Optional: QA_PORT, QA_EVIDENCE, PLAYWRIGHT_MODULE and CHROMIUM_PATH.

Uses a local Vite instance at 127.0.0.1 and disposable Chromium contexts with a synthetic identity.
At 390px, verifies the backend's mock read values and visible help/limits. A preferences 503 leaves those options unknown without resetting marketing or giveaway sections; retry performs only the mocked preferences GET. No setting changes, browser notification permission, message sends, external requests, or production data.
