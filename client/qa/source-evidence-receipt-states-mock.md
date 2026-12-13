# 第 189 批：私人來源證據預覽與回執

從 `client/` 執行（需已安裝既有依賴與 Playwright Chromium）：

```sh
QA_PORT=4489 node --test qa/source-evidence-receipt-states-mock.e2e.mjs
```

可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 指定本機版本，以及 `QA_EVIDENCE` 指定輸出。

- 390px：假登入查詢回 401，沒有接著讀指定資料；材料和預覽鎖定，只提供正常安全登入與來源管理連結。
- 980px：合成批次材料缺座標證據，預覽明示保留缺口；編輯材料後先前預覽失效。
- 390px：同一操作假回執聲稱發布 1 件時，不承認為私人登錄結果；再次查核同一編號，確認回執明示發布 0 件且連回同一筆待審資料。

所有回覆來自本機假 GET，只驗 Web 狀態，不驗正式權限、上架、資料寫入、原圖、地理或圖文授權。沒有輸入帳密、按確認登錄或連外。
