# Dispatch #18 batch 226: source relay and rejected comment

From `client/` with dependencies, Playwright and Chromium:

```sh
QA_EVIDENCE=/tmp/dispatch18-b226 node --test qa/source-relay-channel-and-rejection-mock.e2e.mjs
```

Optional: `QA_PORT` (4526), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: a synthetic rejected Facebook comment retains its original
  question, shows that it was not delivered, and exposes a separate manual
  link to the source without following it.
- 980px and 390px: Carousell and Shopee describe their platform chat.
- 980px: a generic source describes contacting the seller on that source,
  not publication via Facebook. The purchase shortcut only sets local text.

Only loopback GET fixtures. No external link, posting, forwarding, order,
payment or real source access. Copy is checked, not real platform behavior.
