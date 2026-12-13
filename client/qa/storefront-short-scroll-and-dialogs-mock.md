# 賣場：短視窗、分頁期間切換及對話框

在 `client/` 安裝依賴與 Playwright Chromium 後執行：
```sh
QA_PORT=4549 QA_EVIDENCE=.qa-artifacts/storefront-short-scroll-and-dialogs \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/storefront-short-scroll-and-dialogs-mock.e2e.mjs
```
可使用 `CHROMIUM_PATH` 指定 Chromium。所有回應為本機替身，不寄出檢舉，不變更封鎖或帳號。

- 390×600：從商品底部載入下一頁、捲回「關於」，讀取中雙擊頁籤不多送請求；切回後兩頁卡片正常顯示。
- 390×600：捲到「關於」底部，分別雙擊檢舉及封鎖，各只開一個對話框；Escape 關閉，不觸發送出。
- 980×600：從底部回到重新讀取鍵，單點時保留舊商品直到新回應。
- 雙擊重新讀取為獨立觀察。兩個 GET 都發出時記成重複讀取，不算 PASS；不改 App。
