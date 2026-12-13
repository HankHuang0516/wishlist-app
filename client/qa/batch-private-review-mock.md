# 本機 E2E：批次私人草稿逐件核對（#18）
從 `client/` 執行 `node --test qa/batch-private-review-mock.e2e.mjs`；需既有專案依賴、Playwright 與 Chromium。可設 `QA_PORT`（4415）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
畫面取自實際批次頁，資料來自合成 GET：私人縮圖、AI 區間與賣家售價、展開 AI 依據、缺名稱及缺地點時的焦點和錯誤關聯、共同交付選項。未選檔、不上傳、不點刊登或儲存。合成縮圖與空白本機地圖，不讀原圖、不呼叫外部查詢；所有非 GET 與外連都會使測試失敗。
