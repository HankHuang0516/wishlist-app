# #18 第 142 批：探索分類搜尋別名
在 `client/` 安裝既有相依與 Playwright Chromium 後：
```sh
QA_PORT=4442 node --test qa/explore-category-aliases-mock.e2e.mjs
```
可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 指定本機 Chromium 安裝，`QA_EVIDENCE` 指定截圖與 JSON 輸出。

- 980px：廚房、清潔、空調、家具及收納用語指向各自的分類。
- 390px：汽座、童書、全形混合英文可以找分類；分屬無關分類的兩個詞不混在一起配對。
- 390px：用「智慧型手機」找到分類，提交後只帶分類 ID，不把別名當成商品關鍵字，重開可見本機最近分類。
- 本機假 GET；搜尋分類不用讀商品，只有套用分類才重新讀取。沒有連外或寫入服務。
