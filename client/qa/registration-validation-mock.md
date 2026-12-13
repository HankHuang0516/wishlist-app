# Dispatch #18: registration form validation

From `client/`, run `node --test qa/registration-validation-mock.e2e.mjs` with Vite and Playwright/Chromium. Optional: `QA_PORT` (4453), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 390px: required name, whitespace-only name, native email type mismatch, and app validation for a domain with no dot.
- 980px: reject 73-character, digits-only and disallowed-character placeholders. A mismatch replaces the prior warning and both fields remain masked.
- 390px: phone and birthday are optional. Invalid phone and a birthday after the simulated Taiwan date cannot be submitted.

The nonfunctional email address and invalid password placeholders are only local form inputs. No API request, registration, real account, mail, or write. The email warning screenshot taken before scrolling is recorded separately from functional validation; the screenshot taken after manual scrolling is not evidence that the warning appeared on screen automatically.
