# 交易紀錄：狀態與送禮認領（#18 第 91 批）

在 `client` 安裝依賴及 Playwright Chromium 後執行：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4391 node --test qa/purchase-history-states-mock.e2e.mjs
```

可用 `CHROMIUM_PATH` 與 `QA_EVIDENCE` 指定瀏覽器及證據目錄。只用 127.0.0.1 與合成 GET，不付款、不訂閱、不送出、不開外部連結。

- 980px 表格：容量／追蹤擴充、其他類型及其金額和狀態依列呈現。
- 390px 卡片：保留取消及未識別的狀態，不把零金額當缺值。
- 送禮認領讀取 503 可單獨重讀，既有交易不受影響；缺名稱、清單與參考價格依欄位顯示提示。
