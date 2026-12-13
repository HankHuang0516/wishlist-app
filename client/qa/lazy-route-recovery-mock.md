# Dispatch #18: locally delayed or unavailable page resources

From `client/`, run `node --test qa/lazy-route-recovery-mock.e2e.mjs` with Vite and Playwright/Chromium. Optional: `QA_PORT` (4456), `QA_EVIDENCE`, `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

- 980px: delayed privacy module shows loading while the site navigation remains available. Revisiting after a successful load does not request the module again.
- 390px: mock one local privacy source-module 503; the alert receives focus and shows the choices. Reloading the same URL including its query can recover once the resource is available.
- 980px: navigate to Terms while Privacy is delayed. The late Privacy response cannot replace Terms and is usable on the next visit.

The only injected error is a loopback development resource. No API request, credential use, submission or outbound network. This does not simulate a real production outage.
