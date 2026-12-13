# #18 第 148 批：我的商品狀態分流

在已安裝相依套件與 Playwright Chromium 的 `client/`：
```sh
QA_PORT=4448 node --test qa/owner-status-partitions-mock.e2e.mjs
```
可設定 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`；用 `QA_EVIDENCE` 指定截圖與 JSON 位置。

- 390px：草稿和待確認同在草稿分頁，仍各用自己的狀態和動作。未填價格與 0 元免費不同。未公開不顯示分享或公開網址。
- 980px：已移除卡保留含版本的歷史網址和停止刊登說明，沒有編輯、恢復或移除按鈕可再次操作。
- 390px：目前分頁暫無載入的商品，但仍有下一頁，不顯示成最終空清單。第二頁載入其他狀態不改草稿件數。
- 只用本機合成 GET；不開歷史連結、不分享、不改狀態、不連外。
