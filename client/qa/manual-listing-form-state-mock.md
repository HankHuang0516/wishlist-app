# 本機 E2E：手動表單步驟與欄位（#18）
在 `client/` 準備原專案依賴、Playwright、Chromium 後執行 `node --test qa/manual-listing-form-state-mock.e2e.mjs`。可設 `QA_PORT`（4419）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
實際表單檢查名稱及品牌長度、說明保留、預覽售價與交付選項，並用 Enter／Space 操作步驟。不按送出、不儲存、不上傳、不查地址或連外；只使用本機假 GET 與空白地圖。
