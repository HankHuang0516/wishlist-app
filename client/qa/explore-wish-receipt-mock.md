# 第 195 批：探索頁願望操作回執

在 `client/` 裝好 Vite、Playwright 和 Chromium：
```sh
QA_PORT=4495 node --test qa/explore-wish-receipt-mock.e2e.mjs
```
可設定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE`。

- 390px：已有的合成加入操作，回執 404 不自動送；重查同一操作的假回執才顯示已加入。
- 980px：合成移除回執讀回後，收藏按鈕取消選取，連回原清單。
- 390px：原加入已處理、願望後來已移除時，不重新建立、不顯示加入成功。

只讀本機合成回執和清單；不按重試原操作，不做任何加入、移除或外連。測試中的瀏覽器暫存是隔離的假操作。
