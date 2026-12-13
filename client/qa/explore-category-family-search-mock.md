# 派工 #18 第 232 批：探索分類主類與子類搜尋

以 390、980px 的實際探索頁、合成分類目錄逐詞查 25 個本批新列。主類別名應顯示主類與相應子類；子類結果按畫面順序逐一核對。分類搜尋是文字包含比對，例如「電器」也會命中有「充電器」別名的配件，「手機」也命中有「手機殼」別名的配件。本測試記錄此行為，不表示任何商品型號已驗證。輸入不查商品、不改網址，按 Escape 後焦點回到分類按鈕。

在 `client/` 內執行：

```sh
QA_PORT=4532 QA_EVIDENCE=/tmp/dispatch18-b232 \
node --test qa/explore-category-family-search-mock.e2e.mjs
```

可用 `CHROMIUM_PATH` 指定本機 Chromium、`PLAYWRIGHT_MODULE` 指定已安裝的 Playwright。只有本機假 GET；拒絕連外和非 GET，截圖前清除 Email。沒有修改 App。
