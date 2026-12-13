# Dispatch #18 batch 216: local marketing photo selection

From `client/` with dependencies and Playwright installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b216 node --test qa/marketing-local-selection-boundaries-mock.e2e.mjs
```

Optional: `QA_PORT` (4516 by default), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.
The preview uses synthetic jobs and one-pixel mock images.

- 390px: remove all selected photos and choose a new cover, using the review
  mode's selected/unselected labels; never press confirmation.
- 980px: keyboard navigation cannot move before the first or past the last
  photo; a valid move changes the cover and accessible order announcement.
- 390px: a historical revision preserves its original cover selection as
  read-only, without making the result editable.

Fake GETs only: no AI generation, confirmation, writes or external requests.
