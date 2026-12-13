# 登入與註冊：Weesh 改版說明（#18 第 102 批）

在 `client` 準備依賴與 Playwright Chromium 後：

```sh
PLAYWRIGHT_MODULE=playwright QA_PORT=4402 node --test qa/guest-product-notice-mock.e2e.mjs
```

可設定 `QA_EVIDENCE` 和 `CHROMIUM_PATH`。僅測 127.0.0.1；不輸入資料、不登入、不建立帳號或接受條款。測試只對拋棄式瀏覽器狀態寫入合成說明版本。

- 說明預設收合，不影響表單，點開可看清楚帳號及資料不會自動匯入。
- 舊版或不同網站的紀錄不算確認；成功記住時，只存版本、修訂版與本機網址。
- 模擬瀏覽器寫入無法確認，顯示原因；「這次繼續」只跨本次登入／註冊導覽，重新載入後仍需確認。
