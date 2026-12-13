# 本機 mock E2E：帳號資料影響盤點（#18）
在 `client/` 安裝專案相依套件、Playwright 和 Chromium 後執行：
`node --test qa/deletion-impact-read-mock.e2e.mjs`。
可設 `QA_PORT`（預設 4225）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。

390／980px 合成帳號只讀假盤點 GET。核對 23 類明細、首次 503、重讀時保留上次數字但明示未確認，以及成功更正數字。只檢查刪除按鈕停用；從不填密碼、不準備／送出刪除、不觸碰真資料或憑證。非 GET 與外連一律封鎖。
