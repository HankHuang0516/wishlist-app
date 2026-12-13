# 本機 E2E：探索商品卡、來源與訪客動態（#18）
在 `client/` 裝好原專案依賴、Playwright／Chromium，執行 `node --test qa/explore-result-cards-mock.e2e.mjs`。可設 `QA_PORT`（4426）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
本機假 GET 與圖片驗證價格待詢問與免費分開、明示全新與狀況未知分開、站內與公開來源件數、取消訪客推薦草稿不送查詢，返回最新上架才讀公開動態。無登入、寫入、聯絡或外連。不宣稱伺服器已驗來源篩選。
