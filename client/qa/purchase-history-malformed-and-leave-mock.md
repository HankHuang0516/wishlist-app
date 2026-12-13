# 交易與送禮紀錄：部分格式錯誤及讀取中返回
在 `client` 安裝依賴與 Playwright Chromium，執行：
```sh
QA_PORT=4546 QA_EVIDENCE=.qa-artifacts/purchase-history-malformed-and-leave \
  PLAYWRIGHT_MODULE=/path/to/playwright \
  node --test qa/purchase-history-malformed-and-leave-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定 Chromium。全部使用本機合成 GET；不付款、不改認領、不連外。
- 980px：交易陣列含非物件或超出有效範圍的 ID，均不當成無交易。重讀後恢復金額和原始時間，另一區的認領保持可讀。
- 390px：清單標題含控制字元，或可為空的價格欄回傳數字，均不當成無認領。重讀後合法的 null 顯示未提供價格。
- 390px：直接開頁時，在交易讀取中返回設定，不新增返回記錄。重開後只顯示這次讀到的交易；前次延遲回應不會覆蓋它。
