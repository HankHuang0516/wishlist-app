# 本機 E2E：API 文件內容與返回（#18）

在 `client/` 裝好原專案依賴與 Playwright／Chromium 後執行：

```sh
node --test qa/api-docs-navigation-mock.e2e.mjs
```

可設 `QA_PORT`（預設 4214）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。先以獨立頁面暖機。

驗證匿名文件在 320px 不水平溢出、返回按鈕尺寸、認證標籤、相對路徑和付款警示；實點從展示頁進文件再返回，保留原查詢參數；直開無頁內歷史時，返回展示頁且不增加歷史記錄。瀏覽器封鎖全部 API、外連、Cookie、憑證和非 GET。畫面上的端點和標頭只當文件文字，沒有呼叫或驗證後端。
