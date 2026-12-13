# 交易紀錄：格式、認領連結與縮圖（#18 第 92 批）

在 `client` 安裝依賴及 Playwright Chromium 後執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4392 node --test qa/purchase-history-read-contract-mock.e2e.mjs
```

可用 `CHROMIUM_PATH` 與 `QA_EVIDENCE` 指定瀏覽器與證據目錄。只用 127.0.0.1 與合成 GET；圖片是本機的 4×4 SVG，商品連結只檢查屬性，不開啟。

- 390px：有連結及縮圖的認領卡正確顯示，優先顯示暱稱。
- 980px：不完整的連結顯示不可開啟，不影響帳號交易紀錄。
- 390px：兩邊 HTTP 200 但格式不合時不冒充空紀錄；重複交易 ID 與無效日期各自重讀。
