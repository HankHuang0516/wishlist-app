# 本機 mock E2E：設定目錄（#18）
在 `client/` 裝好專案相依套件與 Playwright／Chromium：
`node --test qa/settings-directory-read-mock.e2e.mjs`。
可指定 `QA_PORT`（預設 4219）、`QA_EVIDENCE`、`PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。

390／980px：合成帳號檢查語言分頁／返回、送禮寄送區的唯讀顯示及公開狀態、權益頁的本機假額度。匿名直訪保留登入返回目的地。只點頁內導覽；不切換語言、不切權限、不開進階功能、不付款或讀真實憑證。所有請求限本機假 GET。
