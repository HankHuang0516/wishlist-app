# 本機 mock E2E：朋友搜尋與追蹤清單（#18）
在既有的 `client/` 依賴環境中執行（Playwright 和 Chromium 須已安裝）：

```sh
node --test qa/social-read-mock.e2e.mjs
```

可用 `QA_PORT` 改本機連接埠（預設 4213）、`QA_EVIDENCE` 指定證據目錄、`PLAYWRIGHT_MODULE`／`CHROMIUM_PATH` 指定已安裝的瀏覽器工具。先用獨立頁面暖機，再跑隔離案例。

以 390px 瀏覽器執行產品原頁面，攔截外部、cookie、非 GET 與未定義 API。測試只用合成帳號：搜尋輸入修剪、讀取中、單筆、清除、503 重讀和零結果；追蹤清單關係標籤、計數、重開空態、上限無法核對、503 重讀，以及訪客登入返回路徑。不做追蹤、退追蹤、推播或正式資料驗收。
