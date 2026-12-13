# 本機 E2E：繁中及英文公開隱私與條款（#18）
在 `client/` 裝好原專案依賴、Playwright／Chromium，執行 `node --test qa/legal-localized-disclosures-mock.e2e.mjs`。可設 `QA_PORT`（4421）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
驗實際文件的公開說明及本機支援路徑，不是政策或後台驗收。結果另外記錄兩版「新贈物自動代問」是否使用額度的文案片段；差異只記不修、不算 PASS。只用本機公開頁，沒有 API、外連、通訊或資料寫入。
