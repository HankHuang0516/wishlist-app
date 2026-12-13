# 本機 E2E：手動刊登照片選用（#18）
在 `client/` 準備依賴、Playwright／Chromium 後執行 `node --test qa/manual-listing-photo-selection-mock.e2e.mjs`。可設 `QA_PORT`（預設 4418）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
用 loopback 模擬私人照片清單及合成 1×1 PNG，檢查八張上限、預覽張數、取消勾選不刪圖與縮圖 503。沒有選檔、讀原圖、上傳、寫入、外連或刊登。
