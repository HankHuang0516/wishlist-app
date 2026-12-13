# 我的願望：表單輸入上限與未儲存文字

從 client 執行（已安裝相依、Playwright 與 Chromium）：

```sh
node --test qa/wishes-input-boundaries-mock.e2e.mjs
```

可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 指定本機安裝，`QA_PORT` 選未使用的 loopback 埠（預設 4429），`QA_EVIDENCE` 指定證據資料夾。

- 390px：清單名稱 200、說明 1,000 字元。實際鍵盤輸入達上限時完整保留，繼續輸入不超過上限；放棄後回到已讀取資料。
- 980px：既有願望名稱 200、備註 1,000、幣別欄 3 字元。Escape 關閉後保留原名稱、備註和預算。
- 390px：清單和新增願望的文字欄保留首尾空白、表情符號；僅在未儲存表單內驗證，不推定後台會如何處理。重新開啟新增表單不保留未儲存文字。

只有合成清單與本機 GET，未按儲存、未上傳照片或連外。不代表後台接受任意輸入。
