# 公開清單：短視窗排序、清除搜尋及開清單
在 `client/` 安裝相依套件與 Playwright Chromium：
```sh
QA_PORT=4558 QA_EVIDENCE=.qa-artifacts/public-wishlist-local-controls \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/public-wishlist-local-controls-mock.e2e.mjs
```
可用 `CHROMIUM_PATH`。390×500，只用匿名本機 GET、合成清單，不連外、不改資料。
- 從頁尾捲回可排序，最舊及依名稱排列可區分；重選依名稱不重讀清單。
- 捲回清除搜尋鍵後，Web 滑鼠長按直到放開才清除。雙擊也只清空本機搜尋，不導頁、不重讀。
- 點一張卡的標題，和點另一張卡的說明區，分別讀到對應的清單；按上一頁回原公開清單網址。
