# 本機 E2E：中英文使用條款與返回（#18）

在 `client/` 安裝相依套件與 Playwright／Chromium：
`node --test qa/terms-read-mock.e2e.mjs`。
可設 `QA_PORT`（預設 4222）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。

匿名 320／390／980px：驗繁中章節、相關說明、320px 不溢出和返回可點；英文版鎖定對應條文與日期；從支援頁進條款再透過返回保留原查詢。只驗文件如何顯示，不驗實際付款、檢舉、地圖定位或代問功能。所有 API、非 GET、外連與憑證均封鎖。
