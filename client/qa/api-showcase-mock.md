# Guest API showcase and docs (#18, batch 29)

Use the clean local client and separate Playwright installation in [README.md](README.md).
From `client/`:

```sh
PLAYWRIGHT_MODULE="$qa_deps/node_modules/playwright" \
QA_PORT=4192 QA_EVIDENCE=/tmp/wishlist-api-showcase-qa \
node --test qa/api-showcase-mock.e2e.mjs
```

Tests use the real Vite pages at 390 px, with a separate cold-start warm-up.
The clipboard is an in-memory browser substitute: no system clipboard or
credential is read or used. The only copied value is the loopback API URL.
All API requests and external connections are blocked. No form is submitted.

The four cases cover copying once on two immediate presses while the first
write is pending, the clipboard refusal message, docs navigation and return
with authentication labels distinguished, and registration navigation with
blank fields. This checks the docs UI only, not the documented API endpoints.
