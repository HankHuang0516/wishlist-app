# 派工 #18 第 231 批：探索分類搜尋別名

在本機 390px、980px 的實際探索頁，使用合成目錄與商品，逐一檢查 47 個不同分類別名。每一詞都要恰好回傳一個指定的子分類；另檢查過程不重讀商品、不改網址，Escape 關閉選單後焦點回到原按鈕。分類標籤是測試目錄，不代表正式站目錄。未測商品是否符合關鍵字，也未查正式資料。

在 `client/` 內執行：

```sh
QA_PORT=4531 QA_EVIDENCE=/tmp/dispatch18-b231 \
node --test qa/explore-category-alias-extensions-mock.e2e.mjs
```

可用 `CHROMIUM_PATH` 指定本機 Chromium、`PLAYWRIGHT_MODULE` 指定已安裝的 Playwright；未指定即用 Playwright 預設瀏覽器。本機假 GET、拒絕外部連線和非 GET；截圖前清除 Email。產品程式不變。
