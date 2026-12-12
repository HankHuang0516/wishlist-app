# Dispatch #18 · Partnership inquiry Web mock

Use a clean checkout without local Vite environment files. With Node 24,
from `client/`:

```sh
npm ci
npm install --no-save --package-lock=false playwright@1.60.0
npx playwright install chromium
node --test qa/partner-inquiry-mock.e2e.mjs
```

This warms the real Vite pages before running independent 390px Chromium
contexts. It covers the partnership process anchor, both inquiry-page
links and browser Back, the consent gate, one synthetic success
receipt, and reopening an unconfirmed purchase-free inquiry by GET
without resubmitting it. The test also checks that a zero item count is
retained.

Only the exact synthetic fixture may reach the Playwright responder;
no POST is forwarded to Vite or any server. All external requests,
credentials and unexpected local API calls fail the test. No live
submission, mail or provider is tested. Screenshots mask public
contact links.

Artifacts default to `.qa-artifacts/partner-inquiry/`. Set
`QA_EVIDENCE` to an absolute output directory, `QA_PORT` to replace
4186, or `CHROMIUM_PATH` for an existing Chromium binary.
