# 英文朋友搜尋：訪客、聯絡資料與失敗空清單

從 `client` 執行 `node --test qa/social-english-search-states-mock.e2e.mjs`，需現有 Vite 相依套件及 Playwright、Chromium。可指定 `QA_PORT`、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE` 和 `CHROMIUM_PATH`。

- 390px 訪客看登入入口，不讀朋友名單。
- 980px 空白查詢不送出；去除首尾空白後只查一次。沒有公開聯絡資料的合成朋友只顯示隱私提示，兩個公開頁連結各指向正確路徑；清除不發請求。
- 390px 假 503 顯示結果未知。確認重讀收到有效空陣列後，才顯示沒有使用者。

純本機假 GET；不測正式服務的搜尋權限，不追蹤、聯絡或寫入。
