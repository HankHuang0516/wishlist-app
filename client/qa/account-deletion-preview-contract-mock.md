# #18 第 139 批：帳號資料影響盤點格式
在 `client/` 安裝既有相依與 Playwright Chromium 後：
```sh
QA_PORT=4439 node --test qa/account-deletion-preview-contract-mock.e2e.mjs
```
可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 指定本機版本；用 `QA_EVIDENCE` 指定結果與 JPEG 截圖目錄。

- 980px：唯讀預覽舊版 23 項，每一項以合成數值檢查標籤與數字配對，沒有把缺少的進階欄位當成 0。
- 390px：進階欄位缺一個時，不顯示不完整盤點、不能刪除；手動重讀取得有效的 23 項盤點。
- 390px：負數與「帳號已刪除」回執格式都不能當預覽，即使假伺服器回 HTTP 200。
- 只允許本機假 GET，不輸入密碼、不提交刪除、不連正式環境。
