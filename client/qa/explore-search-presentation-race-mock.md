# 探索搜尋：查詢競態與網格／列表呈現

在 client 裝好相依、本機 Playwright 與 Chromium 後執行：

```sh
node --test qa/explore-search-presentation-race-mock.e2e.mjs
```

可設 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_PORT`（預設 4436）及 `QA_EVIDENCE`。

- 390px：純空白與空字串都清除搜尋，保留分類；首尾空白修除，不遺失表情符號。
- 980px：搜尋讀取中改排序或清除搜尋，舊假回應後到也不替換最新列表。
- 980px：讀取中連按網格／列表控制不增加查詢；瀏覽器返回恢復前一版面但保留搜尋。

資料都由本機假 GET 供應，無寫入、外連或正式資料。

## macOS Chromium 148 複核

舊測試在 `display=list` 進入網址後立即讀 DOM，這時 `aria-pressed` 與 `as-list` 仍是格狀。修正測試等按鈕與列表容器完成更新，純空白搜尋也等回應與輸入欄更新。三項原核對保留，仍確認版面切換不增加 GET。沒有改產品。
