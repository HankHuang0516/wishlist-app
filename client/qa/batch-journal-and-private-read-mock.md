# 批次刊登：既有紀錄與私人照片讀取

從 `client` 執行 `node --test qa/batch-journal-and-private-read-mock.e2e.mjs`。需本機 Vite、Playwright 與 Chromium；可指定 `QA_PORT`、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE` 和 `CHROMIUM_PATH`。

- 390px：僅在隔離測試瀏覽器放入舊版照片提醒。重開仍保留原提醒，不上傳或重送；提供我的商品連結。
- 980px：僅在隔離測試瀏覽器放入不可解析的紀錄。即使明確重讀仍鎖住選照片，不把紀錄抹掉。
- 390px：假 HTTP 200 格式不完整時不顯示空清單；重新開啟後取得有效的空清單，才開放選照片。

合成資料、本機假 GET；無外連、真資料、上傳、修改或刊登。
