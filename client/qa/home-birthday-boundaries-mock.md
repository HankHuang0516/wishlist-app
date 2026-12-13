# #18 第 144 批：首頁好友生日邊界

在 `client/` 安裝既有相依與 Playwright Chromium 後：
```sh
QA_PORT=4444 node --test qa/home-birthday-boundaries-mock.e2e.mjs
```
可用 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH` 指定本機瀏覽器，`QA_EVIDENCE` 指定截圖與 JSON 輸出。

- 390px：合成閏日生日在非閏年按目前規則顯示 3/1；用洛杉磯時區驗證日期不會退到前一天。
- 390px：錯誤日期與重複人物 ID 各自回 HTTP 200，頁面仍明示無法核對，不當成沒有提醒，也不渲染部分資料；手動重讀有效資料後才出現提醒。
- 980px：六列提醒可鍵盤捲至最後一列，背景不跟著捲。每個人的公開資料、公開願望使用不同連結；不點開、不送禮。
- 生日和帳號全部合成，只用本機假 GET，無連外或寫入。
