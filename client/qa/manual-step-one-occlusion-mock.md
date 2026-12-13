# Dispatch #18 batch 208: step-one sticky action bar

From `client/` with dependencies and Playwright installed:

```sh
QA_EVIDENCE=/tmp/dispatch18-b208 node --test qa/manual-step-one-occlusion-mock.e2e.mjs
```

Optional: `QA_PORT` (4508 by default), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

The 980×820 browser opens step one from a synthetic saved-draft receipt at the
same position as #508. The test saves the original viewport before scrolling
any field into view. A 3×3 grid (including the center) samples the label and
input rectangles separately using `elementFromPoint`. Each point distinguishes
the sticky action bar, the field, another element, or outside the viewport.
Centered screenshots and measurements show whether scrolling exposes the fields.

Observed in Chromium 158 at scrollY=0: action bar y=660–740; all 9 control
points for title and brand, and 2 of 9 category **label** points hit the action
bar. The category control itself was not obscured. After centering, none of
the sampled points hit the bar. Locked/unlocked form state is separate from
this geometry diagnostic: no action button is clicked.

The assertion run succeeds when it collects evidence; this is a finding only,
not a PASS row. No product change, write, external network, or upload.
