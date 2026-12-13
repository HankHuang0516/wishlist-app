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

## 第 141 批補驗：浮動操作列／底欄遮擋

- 保留觸發操作後自然停留的位置，用文字每行範圍和選單多點的 `elementFromPoint` 確認是否完整露出，辨別浮動操作列、手機底欄或視窗裁切。不能以 `isVisible`、單次焦點或元素出現在 DOM 代替。
- 390px 查台灣外座標警告；980px 查定位不可用說明，以及縣市和行政區。原始畫面先截，再另外捲動截到文字本身；後者只供確認內容，不改判。390px 另截一般向下捲動 100px 的畫面。
- 遮擋時 JSON 記 `FINDING`（不計 PASS），仍保存截圖供審查。Node 測試執行完成不代表畫面通過；正式判讀看 `result.json` 的 `result` 與 `layoutChecks`。
