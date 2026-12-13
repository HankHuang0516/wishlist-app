# #18 第 143 批：設定郵件診斷權限讀取

在 `client/` 安裝既有相依與 Playwright Chromium 後：
```sh
QA_PORT=4443 node --test qa/settings-email-diagnostics-read-mock.e2e.mjs
```
可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 指定本機版本；`QA_EVIDENCE` 指定截圖與 JSON 輸出。

- 390px：未開進階設定不讀診斷權限；假伺服器明確拒絕時不顯示測試郵件操作。
- 980px：模擬 503 時顯示尚未確認、沒有送出；手動重讀取得允許後，才顯示寄送入口及「接受不等於送達」說明。
- 390px：HTTP 200 但權限欄是 null，仍不是已允許。手動重讀後，明確拒絕才隱藏整個診斷區。
- 只有本機合成 GET；不按寄送、不碰整合指令、不讀金鑰、不連外、不寫入。
