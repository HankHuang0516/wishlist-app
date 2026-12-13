# 本機 E2E：我的舊清單重讀與取消確認（#18）
在 `client/` 裝好原專案依賴、Playwright／Chromium，執行 `node --test qa/owner-wishlist-reload-confirm-mock.e2e.mjs`。可設 `QA_PORT`（4424）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
用本機假 GET 驗證載入、假 503、格式錯誤及成功空清單有不同狀態；刪除按鈕只開確認視窗，再以 Escape 關閉並檢查焦點。未確認刪除、未變更公開性、未寫入或連外。
