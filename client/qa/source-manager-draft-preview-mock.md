# 來源管理：私人草稿和公開快照
在 `client/` 裡用現有 Vite、Playwright 和 Chromium：
```sh
QA_PORT=4465 QA_EVIDENCE=.qa-artifacts/source-manager-draft-preview \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/source-manager-draft-preview-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定既有 Chromium。這組只使用本機假 GET，沒有真實帳密、圖片、外部來源或資料寫入。
- 390px：新草稿預設沒有核實的日期、位置或來源狀態；換縣市清空舊行政區，不代填座標。
- 980px：公開快照仍顯示原名稱、摘要和狀態，不包含表單尚未保存的編輯。
- 980px：查回同商品的兩份合成實證，分開顯示完整與有缺口；選擇後只帶入表單，不會將缺口改為通過，也未保存或公開。

已知繁中畫面混入簡體：來源列表快照提示（SourceManagerPage.tsx:40）、快照期限說明（:43）、實證登記說明（:44）。第四個案例獨立記錄三處及截圖，`result: FINDING` 不算 PASS。草稿測試只驗期限意思和快照資料分離，不把簡體文案當正確值；未修改產品。
