# 本機 E2E：批次私人草稿分頁與選照片上限（#18）
在 `client/` 裝好專案依賴、Playwright 與 Chromium後執行 `node --test qa/batch-draft-pages-mock.e2e.mjs`。可設 `QA_PORT`（4417）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
用合成 GET 檢查 11→12 件時停止新增照片、舊草稿超過上限仍逐頁讀回，以及第二頁暫時失敗時不把第一頁當完整結果，重新載入才恢復。未開檔案選擇器、不刪照片；沒有外連、上傳、刊登或後台寫入。
