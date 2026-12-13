# 英文我的願望：訪客返回、清單排序與私人卡片

從 `client` 執行 `node --test qa/wishes-english-sort-and-card-mock.e2e.mjs`。需本機 Vite 相依套件、Playwright 與 Chromium，可指定 `QA_PORT`、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE` 和 `CHROMIUM_PATH`。

- 390px：訪客登入可返回一個有效清單；兩個清單參數有歧義則回清單首頁，不讀私人資料。
- 980px：最新、最早及依名稱排序只作用於已讀清單。搜尋不分大小寫，保留每份公開／私人標示、件數及上限。
- 390px：私人願望備註可展開，參考連結只核對屬性；隱藏且已完成的卡不提供查附近入口。返回清單不重新讀取。

只用本機假 GET 和合成資料。沒有連外、修改或刪除。
