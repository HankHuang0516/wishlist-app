# Storefront reading and recovery (#18, batch 33)

Use the clean local client and separate Playwright installation in [README.md](README.md).
From `client/`:

```sh
PLAYWRIGHT_MODULE="$qa_deps/node_modules/playwright" \
QA_PORT=4196 QA_EVIDENCE=/tmp/wishlist-storefront-qa \
node --test qa/storefront-mock.e2e.mjs
```

Five Chromium cases at 390 px: product/About tab switching, page-two failure
retaining the first page before an explicit retry, initial failure versus
a successfully loaded empty list, guest sign-in entry, and invalid ID without
a storefront read. Signed-in UI uses a clearly fake value in a fresh local
browser context. The browser fulfills all API and image requests locally;
no real sign-in, follow, block, report, contact, sale, or external request occurs.
