# Dispatch 18: API documentation and changelog labels

From `client/`, with the lockfile dependencies and Playwright Chromium installed:

```sh
QA_PORT=4561 node --test qa/docs-reference-and-changelog-labels-mock.e2e.mjs
```

`PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`, and `QA_EVIDENCE` are optional. The harness starts localhost Vite with a deliberately invalid localhost API base path and never calls an API. It blocks external, credentialed, and non-GET requests.

- At 980 × 490, the Traditional Chinese wishlist, item and social sections tie methods, permission labels and examples to the correct documented endpoints. This checks the documentation, not actual endpoint permissions or behavior.
- At 390 × 490, the invalid base displays an unavailable notice without displaying the invalid URL. Pressing Back does not navigate until mouse release. Both that gesture and a plain click return to the original showcase URL.
- At 390 × 490, changelog text badges remain associated with the right release. Four sampled notes render their distinct icons for enhancement, new feature, fix and security. Three declared badge categories are tested; no unknown type or native App display is claimed.

Screenshots remove displayed email addresses before capture.
