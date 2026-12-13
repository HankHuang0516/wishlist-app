# #18 第 138 批：帳號資料影響盤點（唯讀）
在 `client/` 裡執行，先按既有 QA 指南安裝 client 相依與 Playwright Chromium：
```sh
QA_PORT=4438 node --test qa/account-deletion-inventory-mock.e2e.mjs
```
如需指定 Playwright 或瀏覽器，可設 `PLAYWRIGHT_MODULE`、`CHROMIUM_PATH`。以 `QA_EVIDENCE` 指定截圖和 JSON 的輸出目錄；預設 `.qa-artifacts/account-deletion-inventory`。

- 390px 訪客只見說明和登入、密碼重設連結；不登入、不開重設頁，也沒有任何 API 請求。
- 980px 以合成資料核對 32 類唯讀盤點、日期與計數；區分封存聊天室、保留對方訊息和解除購買關聯。
- 390px 模擬重新盤點回 503，保留舊資料並停用刪除；再按一次才讀取新盤點。這個案例回歸驗證，不重複計入既有 PASS。
- 只允許本機假 GET；沒有輸入密碼、送出表單、按下刪除、授權外連或寫入帳號。
