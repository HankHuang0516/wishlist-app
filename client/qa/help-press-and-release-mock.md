# Dispatch 18: support and legal controls on press/release

From `client/`, with the lockfile dependencies and Playwright Chromium installed:

```sh
QA_PORT=4560 node --test qa/help-press-and-release-mock.e2e.mjs
```

Optionally set `CHROMIUM_PATH`, `PLAYWRIGHT_MODULE`, or `QA_EVIDENCE`. The harness runs an isolated localhost Vite process and waits for its first complete support render. It rejects all outbound, API, non-GET and credentialed requests. No form is submitted and no App files are changed.

- 390 × 490: support links and feedback opener do nothing during a 550 ms mouse press, then activate on release. An ordinary click reaches each same destination after returning, without adding an extra history entry. Feedback stays one unsent form.
- 980 × 490: privacy's inline support/deletion links and Back work with both press/release and a normal click. Inline link hit tests use rendered fragments rather than the union of a wrapped link.
- 980 × 490: terms Back at the top returns to the original support URL and history entry after a press/release or a normal click on a fresh visit. After scrolling, record the observed hit target separately: the site header can cover the sticky Terms header. The scrolled hit target is not counted as PASS.

- 390 × 490 (Traditional Chinese): the privacy deletion link opens only the explanation page. Browser Back returns to the original policy.

Screenshots scrub mail links and check for visible email text before capture. These are desktop pointer interactions at the specified viewport sizes, not a native or touch long-press test.
