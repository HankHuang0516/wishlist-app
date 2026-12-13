# #18 第 141 批：手動刊登的地點預檢
在 `client/` 安裝既有相依和 Playwright Chromium 後執行：
```sh
QA_PORT=4441 node --test qa/manual-location-preflight-mock.e2e.mjs
```
可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 指定本機瀏覽器，`QA_EVIDENCE` 指定輸出。

- 390px：手動輸入的路名只有一個字，Enter 和搜尋鍵皆顯示提示，不查地址。尚未選縣市，行政區停用。
- 980px：瀏覽器沒有定位功能時，仍可看見地址／手動選區說明和約略位置的隱私提示。
- 390px：定位替身回傳台灣以外的座標，畫面警告且不放置圖釘、不改縣市行政區。
- 用無圖磚的本機底圖和合成帳號；沒有裝置定位、地理 API、寫入、刊登或外連。
