# 帳號刪除頁：唯讀盤點狀態
從 `client/` 執行，需要現有 Vite 相依套件、Playwright 和 Chromium：
```sh
QA_PORT=4468 QA_EVIDENCE=.qa-artifacts/account-deletion-read-states \
  PLAYWRIGHT_MODULE=/absolute/path/to/playwright \
  node --test qa/account-deletion-read-states-mock.e2e.mjs
```
`CHROMIUM_PATH` 可指定既有 Chromium。僅本機合成回應；不登入正式帳號、不輸入密碼、不觸發刪除或任何寫入。
- 英文訪客可讀帳號、照片備份及商店訂閱的不同處理方式；驗證隱私、登入與重設連結目的，不跟連結。
- 第一次盤點讀不到不等於零；重讀有效的 23 欄都為 0 才顯示。
- 盤點中停用重讀及刪除、保留上次結果；回覆確認後才顯示新版 32 欄。
- 英文確認欄使用明確指示，沒填密碼或確認短語時，刪除保持停用。
