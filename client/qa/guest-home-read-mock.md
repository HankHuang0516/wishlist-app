# 本機 mock E2E：訪客首頁與公開來源計數（#18）
在已有 Playwright／Chromium 和原相依套件的 `client/` 執行：
`node --test qa/guest-home-read-mock.e2e.mjs`。
可設 `QA_PORT`（預設 4223）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。

匿名繁中／英文、390／980px。正數只用假來源摘要，顯示參考數和庫存待確認；零及 503 都不顯示來源統計。驗特色區捲動、首頁的本機展示與登入入口。不登入或開地圖、不連外、不讀正式來源、不做寫入。
