# 我的願望：刪除與建立預覽（#18 第 95 批）

在 `client` 安裝依賴和 Playwright Chromium 後執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4395 node --test qa/wishes-confirm-preview-mock.e2e.mjs
```

可用 `CHROMIUM_PATH`、`QA_EVIDENCE` 指定瀏覽器與證據目錄。只使用 127.0.0.1 和合成 GET；不按永久刪除或儲存。

- 單一願望和整份清單的不可逆警告分開驗證，關閉後確認假資料未變。
- 新清單空白、私人為預設，檢查欄位上限；關閉不建立清單。
