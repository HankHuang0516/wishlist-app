# 本機 E2E：合作頁章節與意向導覽（#18）

在 `client/` 已安裝專案相依套件與 Playwright／Chromium 的環境使用：
`node --test qa/partners-navigation-mock.e2e.mjs`。
可設 `QA_PORT`（預設 4216）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。

匿名 390／980px：驗合作原則及試點資料、章節捲動、上下兩個意向入口，瀏覽器返回保留查詢參數。攔截所有 API、寫入、憑證和外連，不填寫或提交表單、不開外站或郵件。
