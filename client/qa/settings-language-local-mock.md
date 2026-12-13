# 設定：本機顯示語言切換（#18 第 97 批）

在 `client` 安裝依賴和 Playwright Chromium 後執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4397 node --test qa/settings-language-local-mock.e2e.mjs
```

可用 `CHROMIUM_PATH`、`QA_EVIDENCE` 指定瀏覽器及證據目錄。只有獨立合成瀏覽器情境內的語言偏好會變更；不動使用者帳號，不使用真實帳密，頁面僅連本機假 GET。

- 連點英文只重載一次，語言切換後留在原設定分頁。
- 從英文切回繁中，返回目錄仍顯示繁中。
- 模擬瀏覽器無法保存語言偏好：原語言與畫面保留、提示可見，不重載。
