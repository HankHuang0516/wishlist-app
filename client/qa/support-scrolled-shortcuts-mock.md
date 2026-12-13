# 支援頁：短視窗的站內捷徑與未送回饋

在 `client` 安裝依賴及 Playwright Chromium，執行：
```sh
QA_PORT=4548 QA_EVIDENCE=.qa-artifacts/support-scrolled-shortcuts \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/support-scrolled-shortcuts-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。只讀取本機頁面；不呼叫 API、不連外、不寫入。
- 390×570 與 980×570：捲動到合作、重設密碼、帳號刪除、隱私入口後皆可點；點完立刻返回，保留支援頁查詢。前進會開對應說明，不會自動送出。
- 390×570：從文末捲回回饋按鈕，雙擊只開一個空白視窗、沒改網址或歷史；沒有寄出、回執或表單提交。Escape 關閉後焦點回到入口。
- 截圖前在畫面內清除 email 欄位並替換 mailto 文字；不靠遮罩定位。
