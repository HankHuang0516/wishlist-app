# 本機 E2E：批次逐件確認與贈物價格（#18）
在 `client/` 裝好專案依賴、Playwright 與 Chromium，執行 `node --test qa/batch-review-invalidation-mock.e2e.mjs`。可設 `QA_PORT`（4416）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
用獨立瀏覽器暫存中的正式草稿儲存介面寫入合成共同地點，不查地址、不使用真實座標或照片。實際批次頁驗證逐件確認數、共同設定變更清除舊勾選、贈物上鎖與改回商品後清價、缺交付方式時焦點、重載恢復選項但不保留確認。全程無非 GET、後台寫入、上傳、外連或刊登。
