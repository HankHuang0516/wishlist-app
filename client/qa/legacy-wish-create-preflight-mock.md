# 舊版願望清單：新增網址或文字、照片辨識的送出前檢查

從 client 執行（需先安裝專案相依、本機 Playwright 和 Chromium）：

```sh
node --test qa/legacy-wish-create-preflight-mock.e2e.mjs
```

可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_PORT`（4437）與 `QA_EVIDENCE` 指定本機環境。

- 390px：純空白與 201 字純文字都在表單被擋住，錯誤保留原輸入，沒有送出。
- 980px：等候照片辨識狀態時提交鍵停用；讀回狀態後，沒選照片仍停用。照片入口清楚標示相簿與相機，並說明圖片隱私。
- 980px：網址欄的 2,000 字元上限、參考價格與最高預算分欄；取消不產生願望。

合成帳號與合成 GET 限本機，未上傳檔案、使用相機、提交有效新增、執行辨識或連外。

## macOS Chromium 148：Escape 焦點發現（不計 PASS）

送出無效長文字時，Chromium 148 會在送出鍵暫時停用後把焦點移到 BODY。即使取消和關閉按鈕已恢復可用，第一次 Escape 仍不會關閉；量測後把焦點移回欄位，Escape 才會關閉。不預先替使用者補焦點。此情境在 148 標 FINDING，不給跨瀏覽器覆蓋 PASS；其他兩項照常驗證。產品未改。
