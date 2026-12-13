# 設定目錄：個人資料、安全、通知和交易紀錄往返
在 `client/` 安裝專案依賴、Playwright 與 Chromium 後執行：
```sh
QA_PORT=4553 QA_EVIDENCE=.qa-artifacts/settings-directory-roundtrip \
  PLAYWRIGHT_MODULE=/path/to/playwright node --test qa/settings-directory-roundtrip-mock.e2e.mjs
```
可用 `CHROMIUM_PATH` 指定瀏覽器。用本機合成帳號和 GET，不更動設定、不付款、不連外。

- 390×540：實際開啟個人資料、帳號安全，再按上一頁回原目錄及查詢參數。
- 390×540：捲到通知入口、開通知頁讀回合成偏好，返回原目錄。
- 980×540：展開進階功能、捲到交易與送禮紀錄；兩個空回應分開顯示。用頁內返回鍵回權益頁，原查詢參數不丟失。
