# 英文設定權益、進階入口與未知額度

從 `client` 執行 `node --test qa/settings-english-benefits-states-mock.e2e.mjs`。需本機 Vite 相依套件、Playwright 與 Chromium，可指定 `QA_PORT`、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE` 和 `CHROMIUM_PATH`。

- 390px：單次贊助、訂閱和不過期行銷加值分開；網站不提供購買入口。
- 980px：已確認的尊榮保留；外部訂閱管理只查連結屬性，不開啟。展開進階功能核對站內分流；沒有查詢、建立或複製金鑰。
- 390px：假 503 時不以舊額度或零代替；成功讀回才顯示確切零。

只用本機合成資料和假 GET，不進行付款、寫入或外連。
