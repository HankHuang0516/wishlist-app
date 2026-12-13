# 本機 E2E：賣場分頁與公開資訊（#18）
在 `client/` 裝好原專案依賴與 Playwright／Chromium，執行 `node --test qa/storefront-paging-metadata-mock.e2e.mjs`。可設 `QA_PORT`（4425）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
只用本機假 GET 與假照片。驗分頁讀取中保留原卡並避免重按、下一頁重疊商品不重複、錯游標保留先前頁、重讀第一頁，以及匿名顯示名稱、電子郵件驗證說明、台灣加入月份與交易提醒。未追蹤、封鎖、檢舉、開真商品或連外。
