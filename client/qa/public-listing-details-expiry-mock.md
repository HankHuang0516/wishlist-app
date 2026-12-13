# 本機 E2E：舊商品頁的詳細資訊與到期（#18）
在 `client/` 準備 Playwright／Chromium 與專案依賴，執行 `node --test qa/public-listing-details-expiry-mock.e2e.mjs`。可設 `QA_PORT`（4420）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
只用本機合成 GET 測新品及保留標籤、交付、台灣日期、分享文字收合、回到前景時藏起已到期內容。只驗連結目的地、不開賣場或地圖；不呼叫系統分享、剪貼簿、寫入或外連。
