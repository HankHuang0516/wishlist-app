# API 展示：短視窗中的端點複製與返回
在 `client/` 安裝相依套件、Playwright 及 Chromium 後執行：
```sh
QA_PORT=4550 QA_EVIDENCE=.qa-artifacts/api-showcase-short-viewport \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/api-showcase-short-viewport-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。剪貼簿是頁面記憶體替身，只接收本機合成端點；完全不碰帳密、系統剪貼簿、API 或註冊送出。
- 390×600：自頁尾捲回端點，複製被拒仍可讀到原網址，顯示手動選取提示而非成功。
- 980×600：尚未回覆的複製按鈕停用，第二次點擊不新增寫入；只有成功回覆才通知已複製。
- 390×600：捲到註冊及 API 文件入口各自可點，立即返回保留展示頁網址及參數。前進後註冊欄位維持空白，文件不用呼叫 API。
