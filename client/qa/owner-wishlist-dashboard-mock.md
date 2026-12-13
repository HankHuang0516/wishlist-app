# 本機 E2E：我的舊清單上限與未送出表單（#18）
在 `client/` 裝好專案依賴與 Playwright／Chromium，執行 `node --test qa/owner-wishlist-dashboard-mock.e2e.mjs`。可設 `QA_PORT`（4423）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
實際頁面只使用合成登入狀態和假 GET，核對上限未知與重讀、尊榮上限不混作已用數、公開與私人控制分開、取消未送出的表單。沒有建立、儲存、切換後台公開狀態或連外。
