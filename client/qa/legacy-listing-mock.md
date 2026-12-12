# Legacy public listing detail (#18, batch 32)

Use the clean local client and isolated Playwright install in [README.md](README.md).
From `client/`:

```sh
PLAYWRIGHT_MODULE="$qa_deps/node_modules/playwright" \
QA_PORT=4195 QA_EVIDENCE=/tmp/wishlist-legacy-listing-qa \
node --test qa/legacy-listing-mock.e2e.mjs
```

Five 390 px Chromium cases exercise the real `/listings/:id` page:
bounded photo controls and AI illustration label; read-only manual share
text after a fake clipboard refusal; loading and 429 followed by explicit
reload; 404 and return home; invalid route ID without an API read.
The initial Vite render is warmed separately. Images and API replies are
browser-local substitutes. No outside URL, clipboard, sharing service,
credential, non-GET request or real listing is used.
