# Dispatch #18: Read-only listing report history

From client with Vite dependencies and Playwright/Chromium available, run
`node --test qa/listing-report-history-mock.e2e.mjs`. Optional environment: QA_PORT, QA_EVIDENCE, PLAYWRIGHT_MODULE, CHROMIUM_PATH.

Local Vite and isolated Chromium use fake session data and allowlisted GET fixtures only.
At 390px checks history details and three review statuses, delayed or failed reads versus successful empty results, and a page-two retry retaining the first 25 rows. This never files a report, opens a live record, or checks production access controls.
