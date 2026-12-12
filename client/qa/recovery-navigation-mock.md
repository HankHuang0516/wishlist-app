# Guest recovery and not-found navigation (#18, batch 30)

Use the clean local client and separate Playwright installation in [README.md](README.md).
From `client/`:

```sh
PLAYWRIGHT_MODULE="$qa_deps/node_modules/playwright" \
QA_PORT=4193 QA_EVIDENCE=/tmp/wishlist-recovery-nav-qa \
node --test qa/recovery-navigation-mock.e2e.mjs
```

Four 390 px Chromium cases: direct 404 returns home without adding a history
entry, pending resend allows only one request, incomplete acknowledgement
does not auto-resend but can be retried deliberately, and recovery returns
to sign-in with blank input. The home summary and resend are browser-route
fixtures; resend accepts only the synthetic example.invalid email. No
request reaches a real server or sends a real email. Acknowledgement does not
prove delivery. All other API requests and external connections are blocked.
