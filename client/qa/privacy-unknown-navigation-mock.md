# 本機 E2E：隱私政策導覽與未知網址（#18）
在 `client/` 裝好專案相依套件、Playwright 和 Chromium 後執行：
`node --test qa/privacy-unknown-navigation-mock.e2e.mjs`。
可設 `QA_PORT`（預設 4217）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。

匿名模式驗 320px 隱私說明、390px 到支援／帳號刪除說明再返回，以及 320／980px 未知網址的 404 畫面與返回按鈕命中。404 只驗前端路由畫面，不宣稱 HTTP 回傳 404；正文明顯仍是英文，未把該項當中文翻譯驗收。隱私頁只驗文件如何顯示，不驗證實際資料處理。封鎖 API、憑證、寫入與外連，沒有提交表單、刪除帳號或啟動支援通訊。
