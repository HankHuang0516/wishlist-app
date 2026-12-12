# Transaction and gift-claim history (#18, batch 34)

Use the clean local client and separate Playwright install in [README.md](README.md).
From `client/`:

```sh
PLAYWRIGHT_MODULE="$qa_deps/node_modules/playwright" \
QA_PORT=4197 QA_EVIDENCE=/tmp/wishlist-history-qa \
node --test qa/purchase-history-mock.e2e.mjs
```

Four cases exercise 390 px cards and a 980 px table, preserving original
currency, distinguishing unavailable claims from purchases, independently
retrying only the failed section, and distinguishing permission failure from
an empty result. The in-browser signed-in state is synthetic; profile,
transactions and claim replies are fulfilled in the browser. No real account,
payment, purchase, external link, writes, or outside service are used.
