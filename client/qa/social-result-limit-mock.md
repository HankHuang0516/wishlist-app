# 朋友搜尋及追蹤清單（#18 第 93 批）

在 `client` 安裝依賴和 Playwright Chromium 後執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4393 node --test qa/social-result-limit-mock.e2e.mjs
```

可用 `CHROMIUM_PATH` 與 `QA_EVIDENCE` 指定瀏覽器、證據資料夾。只用 127.0.0.1 與合成 GET，沒有真人資料，沒有執行追蹤或取消追蹤。

- 搜尋回傳前 20 筆時提供縮小範圍提醒；縮小搜尋後只呈現新結果。
- 超出合約的 21 筆回應視為讀取失敗，而不是沒有朋友；有效空回應才顯示空結果。
- 尊榮版追蹤上限顯示無限；取消追蹤只讀預覽並關閉，不送出。
