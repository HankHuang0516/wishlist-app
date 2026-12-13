# #18 第 147 批：私人商品草稿的本機與後台版本比較
在 `client/` 裝好既有相依與 Playwright Chromium 後：
```sh
QA_PORT=4447 node --test qa/batch-local-conflict-mock.e2e.mjs
```
可指定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`、`QA_EVIDENCE`。使用拋棄式瀏覽器的合成草稿，假伺服器只允許本機 GET。

- 390px：後台版本變更，本機未送文字和價格仍在欄位；另外顯示後台版本與內容，儲存及刊登不放行。
- 980px：照片不再出現在可讀清單時留存本機文字供查看、複製，不讀取或重建原照片。
- 980px：同版本草稿在重開後恢復，沒有覆蓋另一張卡的價格，也沒自動刊登。
- 只讀取合成資料，不操作採用／捨棄版本、不重新上傳或刪除、不寫入伺服器、不連外。
