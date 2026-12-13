# Dispatch #18 batch 215: batch draft 404 response text

From `client/` with Playwright dependencies:

```sh
QA_EVIDENCE=/tmp/dispatch18-b215 node --test qa/batch-seller-draft-404-mock.e2e.mjs
```

Optional: `QA_PORT` (4515 by default), `PLAYWRIGHT_MODULE`, `CHROMIUM_PATH`.

From `server/`, with existing dependencies and generated Prisma client:

```sh
node_modules/.bin/jest --config jest.config.js --runInBand --runTestsByPath src/__tests__/dispatch18SellerDraft404Contract.test.ts
```

The actual server route, with synthetic identity and mocked persistence,
returns 404 JSON with `error: 私人草稿原操作仍需查核` and
`errorCode: SELLER_DRAFT_RECEIPT_NOT_FOUND`. That route, controller and client
error fallback were checked against the repository's current main source.

The browser compares that response with the empty 404 JSON deliberately used
by batch 214. Only the empty body shows `操作失敗（404）`. Both reads retain
the original draft and refuse a resend. Neither test uses a deployed service,
a real account, or production data. The actual authenticated production
response remains unverified; this comparison adds no coverage PASS rows.
