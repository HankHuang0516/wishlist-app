# 本機 E2E：願望照片與唯讀狀態（#18）
在 `client/` 裝好專案依賴、Playwright 與 Chromium，執行 `node --test qa/wishes-picture-and-read-state-mock.e2e.mjs`。可設 `QA_PORT`（4422）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。
用本機假 GET 及合成圖片驗證沒有圖片與讀圖失敗的差異、讀到新圖後恢復、備註換行與鍵盤收合、隱藏／完成後的不同按鈕和附近入口。沒有按修改、分享、刪除或開啟地圖；不帶圖片憑證、不連外或寫入。
