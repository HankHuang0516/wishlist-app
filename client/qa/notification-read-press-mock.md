# 派工 #18 第 269 批：通知設定入口與按鍵

在 `client` 安裝依賴後，以本機瀏覽器執行：
```sh
PLAYWRIGHT_MODULE=playwright CHROMIUM_PATH=/path/to/chromium QA_EVIDENCE=/tmp/qa269 node --test qa/notification-read-press-mock.e2e.mjs
```
只對 loopback Vite 使用合成帳號、通知及 IndexedDB 待處理項目；拒絕任何外連及非允許的本機請求。未提交操作。

Chromium 158：4 個測試通過、1 個已知問題重現。訪客雙擊登入入口產生兩筆歷史，返回一次仍在登入頁；設 `QA_REPRO_KNOWN_ISSUE=1` 可把已知問題切換為硬失敗。本批只加測試，不修改應用程式。
