# 本機 E2E：API 文件操作與認證標籤（#18）
在 `client/` 裝好專案依賴及 Playwright／Chromium，執行：
```sh
node --test qa/api-docs-method-labels-mock.e2e.mjs
```
可選環境變數：`QA_PORT`（預設 4414）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
390／980px 渲染實際文件頁，核對帳號找回、願望清單／項目、社交的說明、方法、認證和文件欄位；端點必須是靜態文字，不是會送請求的按鈕或連結。所有 API 呼叫、非 GET、外連、Cookie 與真實憑證都禁止。文案通過不代表實際 API 行為已驗收。
