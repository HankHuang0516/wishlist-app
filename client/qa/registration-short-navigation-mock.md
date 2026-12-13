# 註冊短視窗：法律連結、登入往返與密碼顯示
在 `client/` 安裝專案依賴、Playwright 和 Chromium 後執行：
```sh
QA_PORT=4554 QA_EVIDENCE=.qa-artifacts/registration-short-navigation \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/registration-short-navigation-mock.e2e.mjs
```
可用 `CHROMIUM_PATH`。只開本機頁面，不輸入帳密、不註冊、不送出或連外。
- 390×530：捲到表單下方，隱私及條款各走到對應頁；返回仍是原註冊網址，欄位空白。
- 980×530：捲到「已經有帳號」的登入入口，打開空表單，返回保留註冊查詢參數。
- 390×530：捲回密碼顯示鍵後，以 Web 滑鼠長按、短按、雙擊操作；不影響確認密碼欄，不送出。
- 截圖時清除 Email。密碼規則中單獨的半形 @ 只在截圖 DOM 換為全形符號，沒有改產品檔案。
