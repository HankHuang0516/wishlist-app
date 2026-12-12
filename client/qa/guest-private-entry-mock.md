# Guest gates for private entry points (#18, batch 31)

Use the clean local client and separate Playwright installation in [README.md](README.md).
From `client/`:

```sh
PLAYWRIGHT_MODULE="$qa_deps/node_modules/playwright" \
QA_PORT=4194 QA_EVIDENCE=/tmp/wishlist-guest-gates-qa \
node --test qa/guest-private-entry-mock.e2e.mjs
```

The 390 px cases use a fresh signed-out browser for Wishes, Chat, Reports,
Purchase History, My Listings, and manual listing. They open the login link,
check the exact next parameter and blank login field, then use browser Back
to verify the original URL. This does not exercise sign-in or access by a
signed-in user. API calls, external requests and non-GET requests are blocked.
