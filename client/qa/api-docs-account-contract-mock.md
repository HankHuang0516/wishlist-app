# API 文件：帳號、整合、AI 的英文說明
從已安裝 Vite 與 Playwright 相依套件的 `client/` 執行：
```sh
QA_PORT=4469 QA_EVIDENCE=.qa-artifacts/api-docs-account-contract \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/api-docs-account-contract-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。只核對文件頁，不呼叫任何文件列出的端點，不建立或使用金鑰，不連外。
- 980px：個人檔案的讀取與更新分開；交易歷史不是認領或送達證明。
- 390px：權限說明和憑證示意是靜態文字；依方法區分只讀、輪替與缺少時才建立。沒有操作入口。
- 980px：相對路徑不必再加 /api；圖片資料與網址為不同範例且均不能直接送出，沒有實際圖片或付款。

390px 英文已知發現（ApiDocsPage.tsx:71）：用文字 Range 的行位置量測端點路徑，並記錄與認證標籤的欄寬。每行只容 2～4 字、達四行以上時標為 `FINDING`。第五個證據檔之外另有兩張路徑與標籤同框的截圖；功能測試與此版面發現分開，不計該列為 PASS。
