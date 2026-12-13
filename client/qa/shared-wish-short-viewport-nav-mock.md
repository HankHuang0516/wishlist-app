# 分享願望：短視窗導覽與重讀
從 `client` 執行：
```sh
QA_PORT=4551 QA_EVIDENCE=.qa-artifacts/shared-wish-short-viewport-nav \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/shared-wish-short-viewport-nav-mock.e2e.mjs
```
需已安裝相依套件和 Playwright Chromium，也可指定 `CHROMIUM_PATH`。只讀本機合成回應，無外連或寫入。

- 390×300 英文無效分享：進探索再返回，保留原網址，不讀無效分享。
- 390×300 長名稱：搜尋以原名頭 80 字查詢，沒有遺失符號；到註冊不填不送，返回都還是原分享及查詢參數。
- 980×300：捲到 404 的重讀鍵，載入中原按鈕不在畫面；再點原位置不會多查，回應後顯示合成願望。
