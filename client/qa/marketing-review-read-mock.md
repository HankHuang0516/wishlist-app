# Dispatch #18: marketing image review and read recovery

From `client/`, run `node --test qa/marketing-review-read-mock.e2e.mjs` with Vite and Playwright/Chromium. Optional: `QA_PORT` (4462), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 980px: paused generation does not hide a previously delivered review. Select a local example, reorder it using the keyboard, and edit local copy, without confirming.
- 390px: completed history explicitly shows the original confirmed order and keeps selection, order and copy read-only. Collapse/reopen does not request the job again.
- 390px: a job with a duplicate image slot does not render the copy or candidate images, and cannot start a generation. Explicit read-only recovery displays the valid job.

Local synthetic jobs, accounts, pixels and GETs only. No image generation or approval, no service write, no external request, no product publication.
