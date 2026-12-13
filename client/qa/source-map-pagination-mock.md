# 本機 mock E2E：來源線索分頁與讀取限速（#18）
在已有 Playwright／Chromium 與相依套件的 `client/`：
`node --test qa/source-map-pagination-mock.e2e.mjs`。
可指定 `QA_PORT`（預設 4220）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。

本機假 GET：鍵盤選頁外圖標，讀該筆詳情；手動分頁時停用自動捲動觸發，控制第 2 頁回應以核對 25→26 件以及等待狀態；注入 429 Retry-After，確認倒數未到不能重讀，到期也不自動發請求。只驗這三條唯讀路徑。地圖圖磚由攔截器回傳合成 SVG，不下載、不開外站、不聯絡賣家。非 GET、未知請求與真實憑證皆封鎖。
