# Dispatch #18 batch 209: manual listing categories

From `client/` with dependencies and Playwright installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b209 node --test qa/manual-listing-category-options-mock.e2e.mjs
```

Optional: `QA_PORT` (4509 by default), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

Actual category selector options are selected by their Traditional Chinese
labels; the exact associated values and selection after changing steps are
checked. A separate case confirms that choosing “全新” and toggling in-person
delivery show the correct preview without resetting the selected category.

This checks option behavior, not pointer access or the sticky bar finding
logged by batch 208. A local blank style is used for the map, fake GETs only.
No saving, publishing, uploading, payments, or external requests.
