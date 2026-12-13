# Dispatch #18: Profile privacy settings, read only

From `client/` with Vite and Playwright/Chromium installed:

```sh
node --test qa/profile-visibility-read-mock.e2e.mjs
```

Optional: `QA_PORT` (default 4277), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

Synthetic 390px/980px profile: read nickname and hidden-avatar state, expand and collapse contacts from the keyboard, verify read-only phone and email, and distinguish independent visibility flags for real name, birthday, and shipping address. No toggles are changed, no picker opens, and no form is submitted. Only mocked loopback GETs. The synthetic settings are not a claim about any real user's visibility or the public API.
