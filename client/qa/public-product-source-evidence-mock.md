# 公開商品：來源日期、不確定資料與重載（#18 第 99 批）

在 `client` 安裝依賴與 Playwright Chromium：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4399 node --test qa/public-product-source-evidence-mock.e2e.mjs
```

可用 `CHROMIUM_PATH`、`QA_EVIDENCE` 指定瀏覽器與證據目錄。只使用 127.0.0.1 合成 GET，不開外部連結、不送出代問。

- 原貼文日期範圍與收錄日期分開呈現，不把收錄時間說成新上架。
- 未知價格、狀況與地點清楚標示；只讀代問連結和提醒。
- 429 或回應的商品與目前頁面不符，不誤顯示已停止公開；手動讀回正常回應才呈現資料。
