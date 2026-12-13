# 私人來源實證登錄：預覽與查核原回執
從 `client/` 執行（請先安裝 client 既有相依套件，Playwright 可另外安裝）：
```sh
QA_PORT=4463 QA_EVIDENCE=.qa-artifacts/source-evidence-preview-read \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/source-evidence-preview-read-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定既有 Chromium；不需要管理登入、帳密或任何正式資料。Vite 暖機及瀏覽器內的所有 GET 都限定在 loopback；管理 API 用固定回覆依序核對，任何額外 API／非 GET／外部網址都讓測試失敗。
- 390px：舊登入不升權，批次材料和預覽按鈕停用，不要求在此頁輸入管理密碼。
- 980px：讀取指定資料 404，顯示不能以別件代替，不顯示單件材料。
- 390px：使用程式內的合成 JSON 檔產生預覽，庫存仍 UNKNOWN，預覽未保存或發布；編輯成空清單後原預覽消失。
- 980px：原回執暫時讀不到時保留原操作，仍禁止重送；以相同操作讀回後顯示 HOLD 與本次發布 0 件，待審連結仍是同一筆。
只驗瀏覽器畫面與本機假 GET，不驗登入、正式授權、真正登錄或發布。
