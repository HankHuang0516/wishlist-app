# Guest entry, help navigation and changelog (#18, batch 3)

Use the clean local client and isolated Playwright install in [README.md](README.md).
From `client/` run:

```sh
PLAYWRIGHT_MODULE="$qa_deps/node_modules/playwright" \
QA_PORT=4184 QA_EVIDENCE=/tmp/wishlist-guest-entry-qa \
node --test qa/guest-entry-mock.e2e.mjs
```

A separate guarded warm-up loads the page modules before starting the
case clocks. Cases cover login-to-recovery navigation, links from
registration to terms or privacy and Back, login-to-registration, and
the footer changelog and return. No form is submitted, and API calls
and external requests are blocked. The evidence contains scroll before
and after Back, guarded request counters and screenshots. Use a local
QA checkout only, not a deployed site.
