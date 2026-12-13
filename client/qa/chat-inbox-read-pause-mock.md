# Dispatch #18 batch 220: chat inbox pause and cursor checks

From `client/`, with dependencies, Playwright and Chromium installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b220 node --test qa/chat-inbox-read-pause-mock.e2e.mjs
```

Optional: `QA_PORT` (4520), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: a synthetic 429 preserves the last inbox and pauses automatic reads.
  Advance the test clock past the default cooldown. An unsuccessful manual
  read keeps the pause; a successful manual read resumes online refresh.
- 980px: a synthetic 401 names the need to sign in to the original account,
  keeps the existing inbox and doesn't show an empty state.
- 390px: a repeated cursor does not send another request or remove history;
  refreshing the first page resets the cursor history.
- 980px: a URL with both room and source targets does not query either
  target. The return control clears the ambiguous URL.

Loopback GET fixtures only. No messages, read markers, account changes,
production traffic or product-code changes.
