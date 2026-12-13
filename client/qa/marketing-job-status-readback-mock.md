# Dispatch #18 batch 219: marketing job readback

From `client/`, with dependencies, Playwright and Chromium installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b219 node --test qa/marketing-job-status-readback-mock.e2e.mjs
```

Optional: `QA_PORT` (4519), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: the original queue receipt restores the existing completed job in
  read-only form. Collapsing and reopening does not reload or recreate it.
- 980px: an existing abandoned receipt does not cause a new job.
- 390px: a synthetic 503 leaves the last queue position visible. Polling
  resumes, displays processing, then shows the terminal no-charge copy with
  the resubmit control disabled when generation is paused.
- 980px: a successful HTTP response for a different synthetic item does not
  populate the current item's editor; the UI reports the read as unverified.

Only loopback GET fixtures. No generation, confirmation, cancellation,
uploads, outbound requests, or production quota check. The no-charge text
is checked as UI copy, not as proof of real quota accounting.

Observation, not a PASS criterion: the old poll-error warning can remain
visible below a confirmed terminal status even after two successful status
reads (`MarketingAssistantWeb.tsx:83–85`). The JSON and final screenshot
record this separately. No product code changed.
