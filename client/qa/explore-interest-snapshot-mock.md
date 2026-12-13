# Dispatch #18: Explore like-state read snapshots

Run `node --test qa/explore-interest-snapshot-mock.e2e.mjs` from `client/` with Vite and Playwright/Chromium. Optional: `QA_PORT` (4451), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: hold the synthetic GET. While own state is unknown the like button is disabled, but count help opens and closes. A valid reply distinguishes selected and unselected items.
- 980px: a known count without own state is not toggleable; an ineligible item can still show its known like state; an omitted item displays unknown, not zero.
- 980px: a negative count or invalid own version is rejected. Valid data recovers, and completing an earlier read after the latest read cannot overwrite the latest state.

The only credential-like string is a local fixture marker; there is no real sign-in, outbound connection, or write. All mock API calls are GET; the only attempted interaction with the like button occurs while it is disabled.
