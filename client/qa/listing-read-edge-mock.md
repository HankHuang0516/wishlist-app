# 我的商品：讀取邊界（#18 第 89 批）

在 `client` 安裝依賴及 Playwright Chromium 後執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4389 node --test qa/listing-read-edge-mock.e2e.mjs
```

可用 `CHROMIUM_PATH` 指定瀏覽器，`QA_EVIDENCE` 指定證據資料夾。只使用 127.0.0.1 的 Vite 與合成 GET，禁止外連。不執行任何商品變更。

- 第二頁重複游標及內容時保留原卡片，手動重新載入改讀第一頁。
- 已到期商品在正確分頁；空白售價及說明使用清楚的空值提示。
- 載入中與收到無效資料皆不等於空清單；有效空回應才顯示空清單。
