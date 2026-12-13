# 本機 E2E：訪客客服與帳號說明（#18）
在 `client/` 裝好專案相依套件與 Playwright／Chromium：
`node --test qa/help-directory-mock.e2e.mjs`。
可設 `QA_PORT`（預設 4221）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。

320／390px 匿名瀏覽：常用協助進到密碼重設、商家合作及刪除帳號說明；從刪除說明能查隱私政策及去登入，未登入沒有刪除表單。只核對畫面說明，不驗資料的實際清除。沒有登入、輸入資料、送出表單、寄信或刪除；封鎖 API、非 GET、外連與憑證。
